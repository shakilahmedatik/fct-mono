import { isBillingEnabled } from "@repo/shared-types/entitlements";
import { redirect } from "next/navigation";
import PricingClient from "./pricing-client";

export default function PricingPage() {
  if (!isBillingEnabled()) {
    redirect("/");
  }

  return <PricingClient />;
}
