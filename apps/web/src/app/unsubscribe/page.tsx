"use client";

import { createApiClient } from "@repo/api-client";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  buttonVariants,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@repo/ui";
import { CheckCircle2, Loader2, MailX } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as React from "react";
import { appUrl } from "../../lib/config";

function UnsubscribeContent() {
  const searchParams = useSearchParams();
  const token = searchParams.get("token")?.trim() ?? "";
  const [status, setStatus] = React.useState<"idle" | "loading" | "success" | "error" | "missing">(
    token ? "loading" : "missing",
  );
  const [errorMessage, setErrorMessage] = React.useState("");

  React.useEffect(() => {
    if (!token) {
      setStatus("missing");
      return;
    }

    let cancelled = false;

    async function runUnsubscribe() {
      setStatus("loading");
      try {
        const client = createApiClient();
        const res = await client.newsletter.unsubscribe.$post({
          json: { token },
        });
        if (cancelled) return;
        if (!res.ok) {
          const data = (await res.json().catch(() => null)) as { error?: string } | null;
          setErrorMessage(data?.error ?? `Unsubscribe failed (HTTP ${res.status}).`);
          setStatus("error");
          return;
        }
        setStatus("success");
      } catch {
        if (!cancelled) {
          setErrorMessage("Could not reach the server to complete your unsubscribe request.");
          setStatus("error");
        }
      }
    }

    void runUnsubscribe();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="container mx-auto max-w-lg px-4 py-16">
      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="text-center space-y-2">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-accent/15 text-accent border border-accent/20">
            {status === "loading" ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : status === "success" ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
            ) : (
              <MailX className="h-5 w-5" />
            )}
          </div>
          <CardTitle className="text-xl font-bold">Email Subscription</CardTitle>
          <CardDescription>
            Manage your First Cup Tech daily briefing email delivery.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {status === "loading" && (
            <p className="text-sm text-center text-muted-foreground">
              Processing your unsubscribe request...
            </p>
          )}

          {status === "success" && (
            <Alert variant="success" role="status">
              <CheckCircle2 className="h-4 w-4" />
              <AlertTitle>You are unsubscribed</AlertTitle>
              <AlertDescription className="text-xs mt-1">
                You will no longer receive daily First Cup Tech digest emails at this address. If
                you have an account and want to re-enable email or keep using Telegram delivery, you
                can manage channels anytime from Preferences.
              </AlertDescription>
            </Alert>
          )}

          {status === "missing" && (
            <Alert variant="warning">
              <AlertTitle>No unsubscribe token found</AlertTitle>
              <AlertDescription className="text-xs mt-1">
                Open the unsubscribe link directly from your email, or manage your email delivery
                settings in the Subscriber Console.
              </AlertDescription>
            </Alert>
          )}

          {status === "error" && (
            <Alert variant="destructive" role="alert">
              <AlertTitle>Unsubscribe failed</AlertTitle>
              <AlertDescription className="text-xs mt-1">{errorMessage}</AlertDescription>
            </Alert>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <a
              href={appUrl("/preferences")}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              Open Preferences
            </a>
            <Link href="/" className={buttonVariants({ variant: "primary", size: "sm" })}>
              Back to First Cup Tech
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

export default function UnsubscribePage() {
  return (
    <React.Suspense
      fallback={
        <div className="container mx-auto max-w-lg px-4 py-16 text-center text-sm text-muted-foreground">
          Loading unsubscribe page...
        </div>
      }
    >
      <UnsubscribeContent />
    </React.Suspense>
  );
}
