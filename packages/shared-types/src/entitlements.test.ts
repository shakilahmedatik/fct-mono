import { describe, expect, it } from "bun:test";
import { canTriggerManualDigest, hasProEntitlement, isBillingEnabled } from "./entitlements";

describe("Entitlements & Deferred Billing Flag", () => {
  it("defaults BILLING_ENABLED to false when unset", () => {
    expect(isBillingEnabled({})).toBe(false);
    expect(isBillingEnabled({ BILLING_ENABLED: "false" })).toBe(false);
    expect(isBillingEnabled({ BILLING_ENABLED: "true" })).toBe(true);
    expect(isBillingEnabled({ NEXT_PUBLIC_BILLING_ENABLED: "true" })).toBe(true);
  });

  it("grants Pro entitlement to any active user during Early Access (billing disabled)", () => {
    expect(
      hasProEntitlement(
        { plan: "FREE", subscriptionStatus: "trialing" },
        { billingEnabled: false },
      ),
    ).toBe(true);
    expect(
      hasProEntitlement(
        { plan: "FREE", subscriptionStatus: "canceled" },
        { billingEnabled: false },
      ),
    ).toBe(true);
    expect(hasProEntitlement(null, { billingEnabled: false })).toBe(true);
  });

  it("enforces PRO + active/trialing subscription when billing is enabled", () => {
    expect(
      hasProEntitlement({ plan: "PRO", subscriptionStatus: "active" }, { billingEnabled: true }),
    ).toBe(true);
    expect(
      hasProEntitlement({ plan: "PRO", subscriptionStatus: "trialing" }, { billingEnabled: true }),
    ).toBe(true);
    expect(
      hasProEntitlement({ plan: "PRO", subscriptionStatus: "canceled" }, { billingEnabled: true }),
    ).toBe(false);
    expect(
      hasProEntitlement({ plan: "FREE", subscriptionStatus: "active" }, { billingEnabled: true }),
    ).toBe(false);
    expect(hasProEntitlement(null, { billingEnabled: true })).toBe(false);
  });

  it("controls manual digest trigger capability based on billing flag", () => {
    expect(canTriggerManualDigest("FREE", { billingEnabled: false })).toBe(true);
    expect(canTriggerManualDigest("FREE", { billingEnabled: true })).toBe(false);
    expect(canTriggerManualDigest("PRO", { billingEnabled: true })).toBe(true);
  });
});
