export interface AdminAudioBrief {
  id: string;
  status: "ready" | "processing" | "pending" | "failed" | string;
  script?: string | null;
  audioUrl?: string | null;
  durationSec?: number | null;
  provider?: string | null;
  deliveryChannel?: string | null;
}

export interface DeliveryChannelSummary {
  channel: string;
  sent: number;
  failed: number;
  skipped: number;
}

export interface DigestDeliverySummary {
  channels: DeliveryChannelSummary[];
  totalSent: number;
  totalFailed: number;
  totalSkipped: number;
}

export interface AdminDigestRow {
  id: string;
  title: string | null;
  status: "delivered" | "generated" | "pending" | "failed" | string;
  digestDate: string;
  isMaster: boolean;
  cohortKey?: string | null;
  user?: {
    name: string;
    email: string;
  } | null;
  audioBrief?: AdminAudioBrief | null;
  deliverySummary?: DigestDeliverySummary;
}

export interface AdminDeliveryLogRow {
  id: string;
  digestId: string;
  digestTitle: string;
  digestDate: string;
  recipientType: "user" | "subscriber" | string;
  recipientName: string;
  recipientEmail: string | null;
  recipientTarget: string;
  telegramUsername: string | null;
  telegramChatId: string | null;
  channel: "telegram" | "email" | string;
  status: "sent" | "failed" | "skipped" | string;
  messageId: string | null;
  errorMessage: string | null;
  deliveredAt: string | null;
  createdAt: string;
}

export const PAGE_SIZE = 25;
