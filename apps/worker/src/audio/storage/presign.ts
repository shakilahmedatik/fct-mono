import { createHash, createHmac } from "node:crypto";

/**
 * AWS Signature Version 4 query-string signing for S3-compatible object
 * storage (RustFS / MinIO / AWS S3).
 *
 * Why this is hand-rolled: the audio objects live in a PRIVATE bucket and are
 * handed to recipients as links, so they have to be presigned. The AWS SDK ships
 * a presigner (`@aws-sdk/s3-request-presigner`) but it is not a dependency of
 * this package, and adding one would mean changing the lockfile — so the
 * documented SigV4 algorithm is implemented directly instead. It is ~60 lines
 * of HMAC-SHA256 and is covered by `presign.test.ts` plus an end-to-end check
 * against a real RustFS server.
 *
 * Security note: the *signer* credential is the server-side
 * `STORAGE_ACCESS_KEY_ID`/`STORAGE_SECRET_ACCESS_KEY`. It never leaves the
 * worker — only the derived, time-limited signature is embedded in the link.
 */

/** RFC 3986 unreserved characters; everything else is percent-encoded. */
function uriEncode(value: string): string {
  return encodeURIComponent(value).replace(
    /[!'()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
}

/**
 * Encode an object key as an S3 canonical URI: each path segment is encoded
 * on its own so the separators survive.
 */
function encodeKeyPath(key: string): string {
  return key
    .split("/")
    .map((segment) => uriEncode(segment))
    .join("/");
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function hmacSha256Hex(key: Buffer | string, value: string): string {
  return createHmac("sha256", key).update(value, "utf8").digest("hex");
}

/**
 * The SigV4 signing key: HMAC chain over the date, the region, the service
 * literal and the "aws4_request" terminator.
 */
function deriveSigningKey(
  secretAccessKey: string,
  dateStamp: string,
  region: string,
  service: string,
): Buffer {
  const kDate = createHmac("sha256", `AWS4${secretAccessKey}`).update(dateStamp).digest();
  const kRegion = createHmac("sha256", kDate).update(region).digest();
  const kService = createHmac("sha256", kRegion).update(service).digest();
  return createHmac("sha256", kService).update("aws4_request").digest();
}

/** `20130524T000000Z` */
function toAmzDate(now: Date): string {
  return now
    .toISOString()
    .replace(/[:-]/g, "")
    .replace(/\.\d{3}Z$/, "Z");
}

/** `20130524` */
function toDateStamp(amzDate: string): string {
  return amzDate.slice(0, 8);
}

export const PRESIGN_ALGORITHM = "AWS4-HMAC-SHA256";
export const PRESIGN_SERVICE = "s3";
/** S3 refuses a presigned URL that is valid for longer than a week. */
export const PRESIGN_MAX_TTL_SEC = 604_800;
/** Payload placeholder for a bodyless, query-signed request. */
const UNSIGNED_PAYLOAD = "UNSIGNED-PAYLOAD";

export interface PresignGetInput {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  key: string;
  expiresInSec: number;
  now: Date;
}

/**
 * Build a time-limited `GET` URL for one object in a private bucket.
 *
 * Only the `host` header is signed — the link is opened by an email client or a
 * Telegram server, neither of which can be asked to send additional signed
 * headers.
 */
export function presignGetUrl(input: PresignGetInput): string {
  const { endpoint, region, accessKeyId, secretAccessKey, bucket, key, now } = input;
  const expiresInSec = Math.min(Math.max(Math.floor(input.expiresInSec), 1), PRESIGN_MAX_TTL_SEC);

  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error(`STORAGE_ENDPOINT is not a valid URL: ${endpoint}`);
  }
  if (!accessKeyId || !secretAccessKey) {
    throw new Error(
      "Cannot presign an object URL without storage credentials (STORAGE_ACCESS_KEY_ID / STORAGE_SECRET_ACCESS_KEY).",
    );
  }

  // Path-style addressing: `<endpoint-host>/<bucket>/<key>`, matching the
  // `forcePathStyle: true` client the uploads use.
  const canonicalUri = `${uriEncode(bucket)}/${encodeKeyPath(key)}`;
  const host = url.host;
  const amzDate = toAmzDate(now);
  const dateStamp = toDateStamp(amzDate);
  const scope = `${dateStamp}/${region}/${PRESIGN_SERVICE}/aws4_request`;

  // Every query parameter that takes part in the signature, sorted by name.
  const signedQuery: Array<[string, string]> = [
    ["X-Amz-Algorithm", PRESIGN_ALGORITHM],
    ["X-Amz-Credential", `${accessKeyId}/${scope}`],
    ["X-Amz-Date", amzDate],
    ["X-Amz-Expires", String(expiresInSec)],
    ["X-Amz-SignedHeaders", "host"],
  ];

  const canonicalQueryString = signedQuery
    .map(([name, value]) => [uriEncode(name), uriEncode(value)] as const)
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([name, value]) => `${name}=${value}`)
    .join("&");

  // The canonical request of an S3 presigned request ends with the literal
  // payload placeholder: a query-signed GET has no body, and S3 expects that
  // final line to be present rather than the payload hash to be omitted
  // (verified against botocore's own `s3 presign` output — without it the
  // signature does not match and the store answers SignatureDoesNotMatch).
  const canonicalRequest = [
    "GET",
    `/${canonicalUri}`,
    canonicalQueryString,
    `host:${host}\n`,
    "host",
    UNSIGNED_PAYLOAD,
  ].join("\n");

  const stringToSign = [PRESIGN_ALGORITHM, amzDate, scope, sha256Hex(canonicalRequest)].join("\n");

  const signingKey = deriveSigningKey(secretAccessKey, dateStamp, region, PRESIGN_SERVICE);
  const signature = hmacSha256Hex(signingKey, stringToSign);

  const origin = endpoint.replace(/\/+$/, "");
  return `${origin}/${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
}
