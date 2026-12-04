import type { AudioFormat, AudioSynthesisResult } from "./types";

/**
 * Words per minute used for every duration estimate in the audio pipeline.
 * The TTS providers are asked for ~150 wpm narration, so the same number is
 * used to turn a script into the expected length of the produced audio.
 */
export const WORDS_PER_MINUTE = 150;

/**
 * Audio shorter than this is never a valid narration, whatever the script says.
 */
export const MIN_PLAUSIBLE_DURATION_SEC = 3;

/**
 * The produced audio must contain at least this fraction of the words-based
 * estimate. A provider that truncates (the previous "Kokoro" provider capped
 * the buffer at 30 seconds while reporting the full 180 second estimate as its
 * duration) is caught here. The tolerance is deliberately generous: a fast
 * narration voice legitimately comes in under the 150 wpm estimate.
 */
export const MIN_DURATION_RATIO = 0.25;

/** Bitrates used to turn a byte count into a duration for compressed formats. */
const MP3_BITS_PER_SECOND = 128_000;

/**
 * Peak amplitude (0..1) below which a PCM buffer is treated as silence.
 * Speech that is present is far above this; a flat buffer — the tone
 * generator, a truncated header, a failed decode — is far below it.
 */
const MIN_PEAK_AMPLITUDE = 0.01;

/** WAV header fields, see the RIFF/WAVE layout. */
const WAV_HEADER_BYTES = 44;

export class AudioValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AudioValidationError";
  }
}

/**
 * Estimate how long the narration of a script should take.
 */
export function estimateScriptDurationSec(script: string): number {
  const words = script.split(/\s+/).filter(Boolean).length;
  return Math.max(MIN_PLAUSIBLE_DURATION_SEC, Math.ceil((words / WORDS_PER_MINUTE) * 60));
}

/**
 * The duration encoded in the header of a RIFF/WAVE buffer.
 *
 * Returns `null` when the buffer is not a WAV file whose header parses — the
 * caller then falls back to a bitrate estimate, or rejects the buffer.
 */
export function readWavDurationSec(buffer: Buffer): number | null {
  if (buffer.length < WAV_HEADER_BYTES) return null;
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    return null;
  }

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const channels = view.getUint16(22, true);
  const sampleRate = view.getUint32(24, true);
  const bitsPerSample = view.getUint16(34, true);
  const dataChunkSize = view.getUint32(40, true);

  if (!channels || !sampleRate || !bitsPerSample) return null;

  const bytesPerSecond = sampleRate * channels * (bitsPerSample / 8);
  if (bytesPerSecond <= 0) return null;

  return dataChunkSize / bytesPerSecond;
}

/**
 * The duration of an encoded audio buffer.
 *
 * WAV carries its duration in the header. MP3 does not, so the length is
 * derived from the byte count and a nominal bitrate — good enough for a
 * plausibility check, which is all this is used for.
 */
export function estimateBufferDurationSec(buffer: Buffer, format: AudioFormat): number | null {
  if (buffer.length === 0) return null;

  if (format === "wav") {
    const fromHeader = readWavDurationSec(buffer);
    if (fromHeader !== null) return fromHeader;
  }

  return buffer.length / ((MP3_BITS_PER_SECOND / 8) * (format === "wav" ? 2 : 1));
}

/**
 * Peak absolute sample value of a PCM buffer. Returns `null` for formats that
 * are not raw PCM, where decoding is not possible without a codec.
 */
function readPcmPeakAmplitude(buffer: Buffer, format: AudioFormat): number | null {
  if (format !== "wav") return null;
  if (readWavDurationSec(buffer) === null) return null;

  const view = new DataView(buffer.buffer, buffer.byteOffset, buffer.byteLength);
  const bitsPerSample = view.getUint16(34, true);
  const samples = buffer.subarray(WAV_HEADER_BYTES);
  let peak = 0;

  if (bitsPerSample === 32) {
    for (let offset = 0; offset + 3 < samples.length; offset += 4) {
      const value = samples.readFloatLE(offset);
      const magnitude = Number.isFinite(value) ? Math.abs(value) : 0;
      if (magnitude > peak) peak = magnitude;
      if (peak > MIN_PEAK_AMPLITUDE * 4) break;
    }
    return peak;
  }

  for (let offset = 0; offset + 1 < samples.length; offset += 2) {
    const value = samples.readInt16LE(offset) / 32768;
    const magnitude = Math.abs(value);
    if (magnitude > peak) peak = magnitude;
    // Stop early: a buffer that is already well above the silence threshold
    // does not need to be scanned to the end.
    if (peak > MIN_PEAK_AMPLITUDE * 4) break;
  }

  return peak;
}

/**
 * Reject a synthesis result that is not plausible narration.
 *
 * This is the guard that a provider cannot talk its way past: a brief is only
 * persisted as `ready` when the buffer actually contains audio of a plausible
 * length for the script that was sent to the provider. Anything else throws,
 * the failover cascade moves on to the next provider, and — when the cascade is
 * exhausted — the synthesis fails loudly so the digest falls back to text
 * instead of publishing a "3 minute briefing" that is not speech.
 */
export function assertPlausibleSpeech(
  result: Pick<AudioSynthesisResult, "buffer" | "format" | "durationSec">,
  script: string,
): void {
  const { buffer, format } = result;

  if (!buffer || buffer.length === 0) {
    throw new AudioValidationError(
      `The provider returned an empty ${format} buffer — there is no audio to store.`,
    );
  }

  const expectedSec = estimateScriptDurationSec(script);
  const measuredSec = estimateBufferDurationSec(buffer, format);

  if (measuredSec === null || !Number.isFinite(measuredSec)) {
    throw new AudioValidationError(
      `The duration of the returned ${format} buffer could not be determined (${buffer.length} bytes).`,
    );
  }

  if (measuredSec < MIN_PLAUSIBLE_DURATION_SEC) {
    throw new AudioValidationError(
      `The returned ${format} buffer is only ${measuredSec.toFixed(1)}s long; a narration of ` +
        `${expectedSec}s cannot be shorter than ${MIN_PLAUSIBLE_DURATION_SEC}s.`,
    );
  }

  if (measuredSec < expectedSec * MIN_DURATION_RATIO) {
    throw new AudioValidationError(
      `The returned ${format} buffer is ${measuredSec.toFixed(1)}s long but the script needs ` +
        `about ${expectedSec}s (${Math.round((measuredSec / expectedSec) * 100)}% of it) — the ` +
        "provider truncated the narration.",
    );
  }

  const peak = readPcmPeakAmplitude(buffer, format);
  if (peak !== null && peak < MIN_PEAK_AMPLITUDE) {
    throw new AudioValidationError(
      `The returned ${format} buffer is silent (peak amplitude ${peak.toFixed(4)}).`,
    );
  }
}
