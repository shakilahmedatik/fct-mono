"use client";

import { authClient } from "@repo/api-client";
import { Button } from "@repo/ui";
import { LogOut } from "lucide-react";
import * as React from "react";

/** Ends the Better Auth session and returns to the sign-in page. */
export function SignOutButton({ label = "Sign out" }: { label?: string }) {
  const [pending, setPending] = React.useState(false);

  return (
    <Button
      type="button"
      variant="ghost"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await authClient.signOut();
        } finally {
          // Full navigation so no cached protected RSC payload survives.
          window.location.assign("/login");
        }
      }}
    >
      <LogOut aria-hidden="true" className="mr-2 h-4 w-4" />
      {label}
    </Button>
  );
}
