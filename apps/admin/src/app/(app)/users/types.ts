import type { Role } from "@repo/shared-types/permissions";

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  role: string;
  plan: string;
  banned: boolean;
  banReason?: string | null;
  telegramChatId?: string | null;
  telegramUsername?: string | null;
  preferredDeliveryChannel?: string | null;
  channelEnabled?: boolean;
  emailDigest?: boolean;
  createdAt: string;
}

export const PAGE_SIZE = 25;

/**
 * The role values the admin API accepts for its `role` filter.
 * `trial` is not a role the API knows about, so it is applied client-side.
 */
export const API_ROLE_VALUES: Record<string, Role | undefined> = {
  all: undefined,
  admin: "admin",
  support: "support",
  subscriber: "user",
  trial: undefined,
};
