import { isBillingEnabled } from "@repo/shared-types/entitlements";
import { redirect } from "next/navigation";
import BillingClient from "./billing-client";

export default function BillingPage() {
  if (!isBillingEnabled()) {
    redirect("/dashboard");
  }

  return <BillingClient />;
}
