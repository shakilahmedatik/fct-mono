import { workerLogger } from "../lib/logger";
import type { DeliveryChannel, DeliveryErrorCode } from "./types";

/**
 * The parts of the audio brief that the delivery guards need.
 */
export interface DeliveryBriefState {
  status: string | null;
  audioUrl: string | null;
  deliveryStatus: string | null;
  deliveryChannel: string | null;
}

/**
 * Raised when the delivery adapter reported a failure that is expected to
 * succeed on a later attempt.
 *
 * BullMQ only retries a job whose processor *throws*; a normal return marks the
 * job COMPLETED and burns the remaining `attempts`. A transient Telegram 5xx or
 * a Resend timeout is therefore thrown — the briefing is retried with the
 * configured backoff instead of being dropped with a "completed" job.
 *
 * Permanent failures (a blocked bot, a suppressed address, a recipient without
 * a verified chat id) must NOT use this class: they are returned as a skipped
 * result, because retrying them cannot change the outcome.
 */
export class TransientDeliveryError extends Error {
  readonly channel: DeliveryChannel;
  readonly digestId: string;
  readonly userId: string;
  readonly errorCode?: DeliveryErrorCode | string;
  readonly statusCode?: number;

  constructor(params: {
    channel: DeliveryChannel;
    digestId: string;
    userId: string;
    message: string;
    errorCode?: DeliveryErrorCode | string;
    statusCode?: number;
  }) {
    super(params.message);
    this.name = "TransientDeliveryError";
    this.channel = params.channel;
    this.digestId = params.digestId;
    this.userId = params.userId;
    this.errorCode = params.errorCode;
    this.statusCode = params.statusCode;
  }
}

/**
 * Pre-send idempotency guard.
 *
 * The `audio_brief` row carries a single delivery status, and a digest is
 * delivered to exactly one channel (the preferred channel of the user), so the
 * row is a reliable "already sent" marker for that (digest, channel) pair.
 *
 * TODO(db): a dedicated `delivery_attempts` table with a unique index on
 * (digest_id, user_id, channel) would allow a per-user, per-channel outcome
 * (the master digest is delivered to many users but has only one audio brief
 * row). The database schema is owned by another team.
 */
export function isAlreadyDelivered(
  brief: DeliveryBriefState | null | undefined,
  channel: DeliveryChannel,
): boolean {
  if (!brief) return false;
  return brief.deliveryStatus === "sent" && brief.deliveryChannel === channel;
}

/**
 * Raised while the audio of a digest is still being generated.
 *
 * The delivery job is retried by BullMQ (the job options carry a backoff), so
 * the briefing is sent as soon as the audio is available.
 */
export class AudioNotReadyError extends Error {
  constructor(digestId: string, status: string | null) {
    super(
      `The audio brief of digest ${digestId} is not ready yet (status=${status ?? "missing"}). The delivery is retried.`,
    );
    this.name = "AudioNotReadyError";
  }
}

/**
 * Make sure the audio exists before the briefing is sent.
 *
 * A failed synthesis does not block the delivery: the briefing is then sent
 * without the audio attachment. The briefing is only held back while the audio
 * job is still running — and on the LAST delivery attempt there is nothing left
 * to wait for, so the text digest is sent instead of letting the briefing be
 * dropped.
 */
export function ensureAudioReady(
  brief: DeliveryBriefState | null | undefined,
  options: { audioEnabled: boolean; digestId: string; isFinalAttempt?: boolean },
): void {
  if (!options.audioEnabled) return;
  if (!brief) return;
  if (brief.status === "ready" || brief.status === "failed") return;

  if (options.isFinalAttempt) {
    workerLogger.warn(
      { digestId: options.digestId, audioStatus: brief.status },
      "The audio brief is still not ready on the final delivery attempt — delivering the digest as text instead of dropping it",
    );
    return;
  }

  throw new AudioNotReadyError(options.digestId, brief.status);
}
