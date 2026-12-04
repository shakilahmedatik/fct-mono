import fs from "node:fs";
import path from "node:path";
import {
  CreateBucketCommand,
  HeadBucketCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { workerLogger } from "../../lib/logger";
import type { AudioFormat, AudioStorageResult } from "../types";
import { PRESIGN_MAX_TTL_SEC, presignGetUrl } from "./presign";

let cachedS3Client: S3Client | null = null;
let bucketVerified = false;

/**
 * Credentials that are baked into the local development stack. They are fine
 * for `docker/dev/docker-compose.yml` and a hard-coded backdoor everywhere else,
 * so production refuses to fall back to them.
 */
const DEVELOPMENT_ONLY_ACCESS_KEY_ID = "rustfsadmin";
const DEVELOPMENT_ONLY_SECRET_ACCESS_KEY = "rustfspassword";

/**
 * Largest audio object that is uploaded. A narration of a few minutes is well
 * under a megabyte; the cap exists so a runaway provider cannot allocate and
 * push an unbounded buffer into the object store.
 */
const MAX_AUDIO_BYTES = 25 * 1024 * 1024;

/** Upload attempts before the storage tier is considered unavailable. */
const UPLOAD_ATTEMPTS = 3;
const UPLOAD_RETRY_BASE_DELAY_MS = 500;

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

function isDevelopmentDefault(value: string, expected: string): boolean {
  return value.trim() === expected;
}

export function getS3Config() {
  const endpoint =
    process.env.STORAGE_ENDPOINT || process.env.S3_ENDPOINT || "http://localhost:9000";
  const accessKeyId =
    process.env.STORAGE_ACCESS_KEY_ID ||
    process.env.S3_ACCESS_KEY_ID ||
    DEVELOPMENT_ONLY_ACCESS_KEY_ID;
  const secretAccessKey =
    process.env.STORAGE_SECRET_ACCESS_KEY ||
    process.env.S3_SECRET_ACCESS_KEY ||
    DEVELOPMENT_ONLY_SECRET_ACCESS_KEY;
  const bucket = process.env.STORAGE_BUCKET || process.env.S3_BUCKET_NAME || "first-cup-tech-audio";
  const region = process.env.STORAGE_REGION || "us-east-1";
  const publicBaseUrl =
    process.env.STORAGE_PUBLIC_BASE_URL || `${endpoint.replace(/\/$/, "")}/${bucket}`;

  // Fail closed in production. Falling back to `rustfsadmin`/`rustfspassword`
  // over plaintext HTTP means the worker silently talks to an object store with
  // a publicly documented password — and, because those are also the
  // credentials the presigned links are signed with, every audio link of the
  // installation could be forged. A missing credential is a configuration error
  // that has to surface at startup, not at the first upload of the morning.
  if (isProduction()) {
    const problems: string[] = [];

    if (!process.env.STORAGE_ENDPOINT && !process.env.S3_ENDPOINT) {
      problems.push("STORAGE_ENDPOINT is not set");
    }
    if (
      isDevelopmentDefault(accessKeyId, DEVELOPMENT_ONLY_ACCESS_KEY_ID) ||
      isDevelopmentDefault(secretAccessKey, DEVELOPMENT_ONLY_SECRET_ACCESS_KEY)
    ) {
      problems.push(
        "STORAGE_ACCESS_KEY_ID / STORAGE_SECRET_ACCESS_KEY are missing or still the development defaults",
      );
    }
    if (!process.env.STORAGE_BUCKET && !process.env.S3_BUCKET_NAME) {
      problems.push("STORAGE_BUCKET is not set");
    }

    if (problems.length > 0) {
      throw new Error(
        `Refusing to use the object storage with default credentials in production: ${problems.join("; ")}.`,
      );
    }

    if (endpoint.startsWith("http://") && !isPrivateHost(new URL(endpoint).hostname)) {
      workerLogger.warn(
        { endpoint },
        "The object storage endpoint is plaintext HTTP to a non-private host — object keys and presigned links travel unencrypted",
      );
    }
    if (process.env.STORAGE_PUBLIC_BASE_URL) {
      workerLogger.warn(
        { publicBaseUrl },
        "STORAGE_PUBLIC_BASE_URL is set: audio objects are delivered over an unauthenticated public path instead of presigned links",
      );
    }
  }

  return {
    endpoint,
    accessKeyId,
    secretAccessKey,
    bucket,
    region,
    publicBaseUrl,
  };
}

function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "::1" ||
    host === "host.docker.internal" ||
    host.endsWith(".local") ||
    host.startsWith("10.") ||
    host.startsWith("192.168.")
  );
}

/**
 * Lifetime of the presigned links stored with a digest.
 *
 * A link has to outlive the morning it was published in, so the default is a
 * week; the digest itself is a daily artefact, so a longer link is not
 * meaningful. `STORAGE_PUBLIC_BASE_URL` remains the escape hatch for a
 * deployment that fronts the bucket with its own authenticated CDN.
 */
function getSignedUrlTtlSec(): number {
  const raw = Number(process.env.STORAGE_SIGNED_URL_TTL_SEC);
  if (!Number.isFinite(raw) || raw <= 0) return PRESIGN_MAX_TTL_SEC;
  return Math.min(Math.max(Math.floor(raw), 60), PRESIGN_MAX_TTL_SEC);
}

export function getS3Client(): S3Client {
  if (cachedS3Client) return cachedS3Client;

  const config = getS3Config();
  cachedS3Client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: true,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  return cachedS3Client;
}

export async function ensureBucketExists(client: S3Client, bucket: string): Promise<void> {
  if (bucketVerified) return;

  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    bucketVerified = true;
  } catch (_err: unknown) {
    // If bucket doesn't exist, try to create it
    try {
      workerLogger.info({ bucket }, "Bucket not found. Creating bucket on RustFS / S3...");
      await client.send(new CreateBucketCommand({ Bucket: bucket }));
      bucketVerified = true;
      workerLogger.info({ bucket }, "Bucket created successfully.");
    } catch (createErr: unknown) {
      workerLogger.warn(
        { err: createErr instanceof Error ? createErr.message : String(createErr) },
        "Could not verify or create bucket; attempting upload regardless.",
      );
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Upload the object with a bounded retry.
 *
 * A single S3 `PutObject` can fail on a connection the storage daemon recycled
 * or a request that raced a restart; retrying a handful of times costs nothing
 * and removes a whole class of "the briefing has no audio" mornings. A
 * configuration error is NOT retried: every attempt would fail identically.
 */
async function putObjectWithRetry(
  client: S3Client,
  params: { Bucket: string; Key: string; Body: Buffer; ContentType: string },
): Promise<void> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= UPLOAD_ATTEMPTS; attempt++) {
    try {
      await client.send(new PutObjectCommand(params));
      return;
    } catch (err: unknown) {
      lastError = err;
      workerLogger.warn(
        {
          key: params.Key,
          attempt,
          of: UPLOAD_ATTEMPTS,
          err: err instanceof Error ? err.message : String(err),
        },
        "Audio upload to the object store failed",
      );
      if (attempt < UPLOAD_ATTEMPTS) {
        await sleep(UPLOAD_RETRY_BASE_DELAY_MS * attempt);
      }
    }
  }

  throw lastError;
}

export async function uploadAudioBuffer(
  digestId: string,
  buffer: Buffer,
  format: AudioFormat = "mp3",
): Promise<AudioStorageResult> {
  const config = getS3Config();
  const key = `audio/${digestId}.${format}`;
  const contentType = format === "mp3" ? "audio/mpeg" : "audio/wav";

  // A narration is a few hundred kilobytes. Anything past the cap is a bug
  // upstream, and buffering it into the object store only turns a bug into an
  // outage — so it is refused here rather than uploaded.
  if (!buffer || buffer.length === 0) {
    throw new Error(`Refusing to store an empty audio object for digest ${digestId}.`);
  }
  if (buffer.length > MAX_AUDIO_BYTES) {
    throw new Error(
      `The audio object for digest ${digestId} is ${buffer.length} bytes, which exceeds the ` +
        `${MAX_AUDIO_BYTES} byte upload limit.`,
    );
  }

  // Tier 1: Upload to RustFS / S3 Object Storage
  try {
    const client = getS3Client();
    await ensureBucketExists(client, config.bucket);

    await putObjectWithRetry(client, {
      Bucket: config.bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
    });

    // The bucket is private: an unsigned `…/audio/{digestId}.mp3` URL 403s for
    // the recipient, and making the bucket public instead would publish every
    // user's briefing forever at a guessable key. Presigning is the safer of
    // the two options — the object stays unreadable without a valid, expiring
    // signature, so a leaked link expires instead of being permanent.
    const audioUrl = process.env.STORAGE_PUBLIC_BASE_URL
      ? `${config.publicBaseUrl.replace(/\/$/, "")}/${key}`
      : presignGetUrl({
          endpoint: config.endpoint,
          region: config.region,
          accessKeyId: config.accessKeyId,
          secretAccessKey: config.secretAccessKey,
          bucket: config.bucket,
          key,
          expiresInSec: getSignedUrlTtlSec(),
          now: new Date(),
        });

    workerLogger.info(
      {
        audioUrl: audioUrl.split("?")[0],
        size: buffer.length,
        key,
        presigned: !process.env.STORAGE_PUBLIC_BASE_URL,
      },
      "Audio uploaded to RustFS / S3 successfully.",
    );

    return {
      audioUrl,
      storageTier: "s3",
      key,
    };
  } catch (s3Error: unknown) {
    const s3Message = s3Error instanceof Error ? s3Error.message : String(s3Error);
    workerLogger.error(
      { err: s3Message, key },
      `Audio storage failed after ${UPLOAD_ATTEMPTS} upload attempts.`,
    );

    // Tier 2: Local Filesystem Storage Fallback.
    //
    // The fallback is opt-in: without an explicit `LOCAL_AUDIO_BASE_URL` the
    // job fails instead of publishing a URL that points at the recipient's
    // own machine (http://localhost:3000/...) or at a sample recording that
    // has nothing to do with the briefing of this user.
    const localBaseUrl = process.env.LOCAL_AUDIO_BASE_URL?.trim();
    if (!localBaseUrl) {
      throw new Error(
        `Audio storage failed and no local fallback is configured (set LOCAL_AUDIO_BASE_URL to enable the local storage tier): ${s3Message}`,
      );
    }

    try {
      const localDir = path.resolve(process.cwd(), "public/audio");
      if (!fs.existsSync(localDir)) {
        fs.mkdirSync(localDir, { recursive: true });
      }
      const localFilePath = path.join(localDir, `${digestId}.${format}`);
      fs.writeFileSync(localFilePath, buffer);

      const localUrl = `${localBaseUrl.replace(/\/$/, "")}/${key}`;
      workerLogger.warn(
        { localUrl },
        "Audio stored on the local filesystem — the result is degraded",
      );

      return {
        audioUrl: localUrl,
        storageTier: "local",
        key,
      };
    } catch (localErr: unknown) {
      throw new Error(
        `Audio storage failed: S3 error: ${s3Message}; local storage error: ${
          localErr instanceof Error ? localErr.message : String(localErr)
        }`,
      );
    }
  }
}
