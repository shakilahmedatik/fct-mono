import { generateAudio, getAudioSettings } from "@repo/pipeline";
import { workerLogger } from "../../lib/logger";
import type { AudioProvider, AudioSynthesisResult } from "../types";

export class KokoroProvider implements AudioProvider {
  readonly name = "kokoro" as const;

  isConfigured(): boolean {
    return process.env.KOKORO_ENABLED !== "false";
  }

  async synthesize(script: string, _digestId: string): Promise<AudioSynthesisResult> {
    const settings = await getAudioSettings();
    const voiceId = settings.kokoroVoiceId || process.env.KOKORO_VOICE_ID || "af_bella";

    workerLogger.info({ voiceId, scriptLength: script.length }, "Synthesizing audio via Kokoro...");

    const result = await generateAudio({
      provider: "kokoro",
      script,
      voiceId,
      format: "wav",
    });

    workerLogger.info(
      { size: result.sizeBytes, durationSec: result.durationSec },
      "Kokoro local audio synthesis complete.",
    );

    return {
      provider: "kokoro",
      format: result.format === "mp3" ? "mp3" : "wav",
      buffer: result.audioBuffer,
      durationSec: result.durationSec,
    };
  }
}
