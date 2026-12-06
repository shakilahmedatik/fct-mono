export type DeliveryChannel = "telegram" | "email" | "whatsapp";

export type DeliveryErrorCode =
  | "BOT_BLOCKED"
  | "CHAT_NOT_FOUND"
  | "INVALID_CHAT_ID"
  | "PARSE_ERROR"
  | "RATE_LIMITED"
  | "SERVER_ERROR"
  | "NETWORK_ERROR"
  | "DOMAIN_NOT_VERIFIED"
  | "RECIPIENT_SUPPRESSED"
  | "INVALID_RECIPIENT"
  | "UNKNOWN";

export interface DeliveryItemHighlight {
  title: string;
  url: string;
  source: string;
  summary?: string | null;
  whyItMatters?: string | null;
}

export interface AudioBriefDeliveryPayload {
  recipientId: string;
  recipientName?: string;
  audioUrl?: string | null;
  durationSec?: number;
  title: string;
  caption?: string;
  items: DeliveryItemHighlight[];
  digestId?: string;
  userId?: string;
  /** Public web article URL for this edition. */
  blogUrl?: string | null;
  /** Console dashboard URL where the user can inspect full sources. */
  dashboardUrl?: string | null;
  /** Per-recipient unsubscribe link (newsletter subscribers only). */
  unsubscribeUrl?: string | null;
}

export interface TextBriefDeliveryPayload {
  recipientId: string;
  recipientName?: string;
  title: string;
  caption?: string;
  items: DeliveryItemHighlight[];
  digestId?: string;
  userId?: string;
  /** Public web article URL for this edition. */
  blogUrl?: string | null;
  /** Console dashboard URL where the user can inspect full sources. */
  dashboardUrl?: string | null;
  /** Per-recipient one-click unsubscribe link. */
  unsubscribeUrl?: string | null;
}

export interface DeliveryResult {
  success: boolean;
  messageId?: string;
  channel: DeliveryChannel;
  deliveredAs?: "audio" | "text_only";
  statusCode?: number;
  errorCode?: DeliveryErrorCode | string;
  errorMessage?: string;
  isPermanentFailure?: boolean;
}

/**
 * Why a delivery job completed without sending anything.
 *
 * Every one of these is a *state of the recipient*, not a fault of the send:
 * re-running the job would produce exactly the same outcome. Anything else —
 * a 5xx, a 429, a timeout, a DNS failure — is transient and has to be
 * thrown so BullMQ retries instead of completing a job that delivered nothing.
 */
export type DeliverySkipReason =
  | "user_not_found"
  | "digest_not_found"
  | "already_delivered"
  | "no_chat_id"
  | "no_email"
  | "permanent_failure";

export interface DeliverySkippedResult {
  delivered: false;
  reason: DeliverySkipReason;
  /** Present for `permanent_failure`: the error that was classified permanent. */
  error?: string;
  errorCode?: DeliveryErrorCode | string;
}

export interface DeliverySuccessResult {
  delivered: true;
  messageId?: string;
}

export interface DeliveryChannelAdapter {
  readonly channel: DeliveryChannel;
  readonly isConfigured: boolean;
  sendAudio(payload: AudioBriefDeliveryPayload): Promise<DeliveryResult>;
  sendText(payload: TextBriefDeliveryPayload): Promise<DeliveryResult>;
}
