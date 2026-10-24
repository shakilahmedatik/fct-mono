import { db, schema } from "@repo/db";
import { eq } from "drizzle-orm";
import { workerLogger } from "../lib/logger";
import { DeepgramProvider } from "./providers/deepgram";
import { ElevenLabsProvider } from "./providers/elevenlabs";
import { uploadAudioBuffer } from "./storage/s3";
import type { AudioProvider, AudioSynthesisResult } from "./types";
import { assertPlausibleSpeech, estimateScriptDurationSec } from "./validate";

/**
 * The failover cascade.
 *
 * Every provider is a *paid* narration service that returns real speech, and
 * every one of them is skipped when it is not configured. There is deliberately
 * no always-available local fallback: a provider that cannot be verified is not
 * allowed to stand in for one that can, because the difference between "no
 * audio" and "an audio file that is not speech" is the difference between an
 * honest text digest and a briefing that lies about its own length.
 */
const providers: AudioProvider[] = [new ElevenLabsProvider(), new DeepgramProvider()];

/**
 * Synthesize, store and persist the audio brief for one digest.
 *
 * The returned `durationSec` is the measured duration estimate for the whole
 * script. A result that does not contain plausible narration is rejected here —
 * before anything is written to the database — so `audio_brief.status = 'ready'`
 * can only ever mean "this digest has real audio".
 */
export async function synthesizeAudioWithFailover(
  script: string,
  digestId: string,
): Promise<{
  audioUrl: string;
  provider: string;
  durationSec: number;
}> {
  if (!script || script.trim().length === 0) {
    throw new Error("Cannot synthesize empty audio script.");
  }

  let synthesisResult: AudioSynthesisResult | null = null;
  const attempts: Array<{ provider: string; error: string }> = [];

  for (const provider of providers) {
    if (!provider.isConfigured()) {
      continue;
    }

    try {
      workerLogger.info({ provider: provider.name, digestId }, "Attempting audio synthesis...");
      const result = await provider.synthesize(script, digestId);
      assertPlausibleSpeech(result, script);
      synthesisResult = result;
      workerLogger.info({ provider: provider.name, digestId }, "Audio synthesis succeeded.");
      break;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      workerLogger.warn(
        { provider: provider.name, digestId, err: msg },
        "Provider synthesis failed, attempting next in cascade...",
      );
      attempts.push({ provider: provider.name, error: msg });
    }
  }

  if (!synthesisResult) {
    throw new Error(
      `No audio provider produced a usable narration for digest ${digestId}. ` +
        (attempts.length > 0
          ? `Attempts: ${attempts.map((a) => `${a.provider}: ${a.error}`).join("; ")}. `
          : "No provider is configured — set ELEVENLABS_API_KEY or DEEPGRAM_API_KEY. ") +
        "The digest is delivered as text only.",
    );
  }

  // Upload synthesized audio buffer to RustFS / S3 storage
  const storageResult = await uploadAudioBuffer(
    digestId,
    synthesisResult.buffer,
    synthesisResult.format,
  );

  // The persisted duration is the estimate for the whole script, and it is
  // validated against the audio that was actually produced above.
  const durationSec = estimateScriptDurationSec(script);

  // Upsert or update audioBrief in PostgreSQL
  const existingBrief = await db.query.audioBriefs.findFirst({
    where: eq(schema.audioBriefs.digestId, digestId),
  });

  if (existingBrief) {
    await db
      .update(schema.audioBriefs)
      .set({
        status: "ready",
        audioUrl: storageResult.audioUrl,
        durationSec,
        provider: synthesisResult.provider,
        updatedAt: new Date(),
      })
      .where(eq(schema.audioBriefs.digestId, digestId));
  } else {
    await db.insert(schema.audioBriefs).values({
      id: crypto.randomUUID(),
      digestId,
      status: "ready",
      script,
      audioUrl: storageResult.audioUrl,
      durationSec,
      provider: synthesisResult.provider,
      // The delivery channel is decided when the briefing is delivered.
      deliveryChannel: null,
      deliveryStatus: "pending",
    });
  }

  // A digest whose audio only exists in the local storage tier is degraded:
  // the URL may not be reachable for the recipient. The flag makes that
  // detectable afterwards.
  if (storageResult.storageTier !== "s3") {
    await db
      .update(schema.digests)
      .set({ degraded: true, updatedAt: new Date() })
      .where(eq(schema.digests.id, digestId));

    workerLogger.warn(
      { digestId, tier: storageResult.storageTier, audioUrl: storageResult.audioUrl },
      "Audio was not stored in the object storage — the digest is marked as degraded",
    );
  }

  workerLogger.info(
    {
      digestId,
      provider: synthesisResult.provider,
      audioUrl: storageResult.audioUrl,
      durationSec,
      tier: storageResult.storageTier,
    },
    "Audio brief synthesized and stored successfully.",
  );

  return {
    audioUrl: storageResult.audioUrl,
    provider: synthesisResult.provider,
    durationSec,
  };
}
