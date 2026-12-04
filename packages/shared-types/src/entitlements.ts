/**
 * Central entitlement boundary.
 *
 * Payments are deferred during Early Access (`BILLING_ENABLED` defaults to
 * `false`). All plan-gated capability checks go through this module so
 * monetization can be turned back on in one place without rewriting product
 * logic.
 */

export interface EntitlementSubject {
  plan?: string | null;
  subscriptionStatus?: string | null;
}

export interface BillingFlagOptions {
  billingEnabled?: boolean;
}

export function isBillingEnabled(
  env: Record<string, string | undefined> = typeof process !== "undefined" ? process.env : {},
): boolean {
  return env.BILLING_ENABLED === "true" || env.NEXT_PUBLIC_BILLING_ENABLED === "true";
}

/**
 * Whether a user holds an active paid/pro entitlement.
 *
 * When billing is disabled (Early Access), every authenticated user is entitled.
 * When billing is enabled, only accounts with `plan === "PRO"` and an active
 * or trialing subscription qualify.
 */
export function hasProEntitlement(
  subject: EntitlementSubject | null | undefined,
  options?: BillingFlagOptions,
): boolean {
  const billingEnabled = options?.billingEnabled ?? isBillingEnabled();
  if (!billingEnabled) return true;
  if (subject?.plan !== "PRO") return false;
  return subject.subscriptionStatus === "active" || subject.subscriptionStatus === "trialing";
}

/**
 * Whether a user's plan allows on-demand digest actions when billing is active.
 */
export function canTriggerManualDigest(
  plan: string | null | undefined,
  options?: BillingFlagOptions,
): boolean {
  const billingEnabled = options?.billingEnabled ?? isBillingEnabled();
  if (!billingEnabled) return true;
  return plan === "PRO";
}
