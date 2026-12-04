"use client";

import { authClient } from "@repo/api-client";
import {
  Alert,
  AlertDescription,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
  Input,
  Label,
  ThemeToggle,
} from "@repo/ui";
import { ArrowLeft, Coffee, MailCheck } from "lucide-react";
import Link from "next/link";
import * as React from "react";
import { webUrl } from "../../../lib/config";

export default function ForgotPasswordPage() {
  const [email, setEmail] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(false);
  const [submitted, setSubmitted] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg(null);

    try {
      const redirectTo = `${window.location.origin}/reset-password`;
      const res = await authClient.requestPasswordReset({
        email: email.trim(),
        redirectTo,
      });

      if (res.error) {
        setErrorMsg(res.error.message || "Could not send password reset instructions.");
        setIsLoading(false);
        return;
      }

      setSubmitted(true);
    } catch {
      setErrorMsg("An unexpected connection error occurred.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center p-4 sm:p-6 bg-background text-foreground relative selection:bg-accent/20 selection:text-accent">
      <div className="absolute top-4 sm:top-8 left-4 sm:left-8">
        <a
          href={webUrl("/")}
          className="inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to First Cup</span>
        </a>
      </div>
      <div className="absolute top-4 sm:top-8 right-4 sm:right-8">
        <ThemeToggle variant="dropdown" />
      </div>

      <Card className="w-full max-w-md border-border shadow-xl backdrop-blur-md bg-card">
        <CardHeader className="text-center pb-4">
          <div className="flex justify-center mb-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent border border-accent/20 shadow-xs">
              {submitted ? <MailCheck className="h-6 w-6" /> : <Coffee className="h-6 w-6" />}
            </div>
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight">
            {submitted ? "Check Your Inbox" : "Reset Your Password"}
          </CardTitle>
          <CardDescription className="text-xs text-muted-foreground mt-1.5">
            {submitted
              ? "If an account exists for that email address, we've sent a password reset link."
              : "Enter the email address associated with your First Cup account."}
          </CardDescription>
        </CardHeader>

        <CardContent>
          {submitted ? (
            <Alert variant="success" className="py-3 text-xs">
              <AlertDescription>
                Follow the link in the email sent to <strong>{email}</strong> to choose a new
                password. The link expires in 1 hour.
              </AlertDescription>
            </Alert>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              {errorMsg && (
                <Alert variant="destructive" className="py-2.5 text-xs">
                  <AlertDescription>{errorMsg}</AlertDescription>
                </Alert>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="reset-email" required>
                  Email Address
                </Label>
                <Input
                  id="reset-email"
                  name="email"
                  type="email"
                  placeholder="alex@techcompany.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoComplete="email"
                  required
                />
              </div>

              <Button
                variant="primary"
                type="submit"
                isLoading={isLoading}
                className="w-full font-semibold shadow-sm mt-2 cursor-pointer"
              >
                Send Reset Link
              </Button>
            </form>
          )}
        </CardContent>

        <CardFooter className="flex flex-col gap-3 pt-2">
          <Link
            href="/login"
            className="text-xs text-accent hover:underline font-medium cursor-pointer transition-colors"
          >
            Back to Sign In
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
}
