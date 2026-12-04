/**
 * Profile fields the API refuses to accept on `PATCH /user/profile`.
 *
 * `telegramChatId` is the delivery destination for a user's private digests.
 * Letting a profile edit set it is account takeover for anyone who can guess a
 * chat id: the digest job would send that user's content to a chat the caller
 * controls. The column is also not unique, so two accounts could claim the same
 * chat.
 *
 * The only supported way to set it is the signed `/start <token>` binding flow
 * handled in `modules/delivery/service.ts`.
 *
 * This list is enforced here, inside apps/api, on purpose: the shared
 * `updateProfileSchema` lives in another package and is not trusted as the
 * authorisation boundary.
 */
export const SERVER_ONLY_PROFILE_FIELDS = ["telegramChatId"] as const;

export const SERVER_ONLY_FIELD_ERROR =
  "telegramChatId cannot be set through the profile API. Use POST /user/telegram-link and open the returned deep link so your Telegram account can be verified.";

/**
 * Which server-only fields a parsed request body carries.
 *
 * Accepts both the validated payload and the raw parsed body, so the rejection
 * holds regardless of what the shared schema happens to allow today.
 */
export function findServerOnlyProfileFields(...bodies: unknown[]): string[] {
  const found: string[] = [];

  for (const body of bodies) {
    if (typeof body !== "object" || body === null) continue;
    for (const field of SERVER_ONLY_PROFILE_FIELDS) {
      if (field in body && !found.includes(field)) found.push(field);
    }
  }

  return found;
}
