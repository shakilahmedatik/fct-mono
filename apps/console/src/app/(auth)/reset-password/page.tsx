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
import { ArrowLeft, KeyRound } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { webUrl } from "../../../lib/config";

export default function ResetPasswordPage() {
  const router = useRouter();
  const [token, setToken] = React.useState<string | null>(null);
  const [tokenError, setTokenError] = React.useState<string | null>(null);
  const [newPassword, setNewPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const err = params.get("error");
    const t = params.get("token");
    if (err) {
      setTokenError("This password reset link is invalid or has expired.");
    } else if (!t) {
      setTokenError("Missing password reset token. Please request a new reset link.");
    } else {
      setToken(t);
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    setErrorMsg(null);

    if (newPassword.length < 8) {
      setErrorMsg("Password must be at least 8 characters.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg("Passwords do not match.");
      return;
    }

    setIsLoading(true);
    try {
      const res = await authClient.resetPassword({
        newPassword,
        token,
      });

      if (res.error) {
        setErrorMsg(res.error.message || "Could not reset password. The link may have expired.");
        setIsLoading(false);
        return;
      }

      setDone(true);
      setTimeout(() => {
        router.push("/login?reason=password-reset");
      }, 1500);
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
              <KeyRound className="h-6 w-6" />
            </div>
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight">Choose a New Password</CardTitle>
          <CardDescription className="text-xs text-muted-foreground mt-1.5">
            All other active sessions will be signed out when your password changes.
          </CardDescription>
        </CardHeader>

        <CardContent>
          {tokenError ? (
            <Alert variant="destructive" className="py-3 text-xs">
              <AlertDescription>{tokenError}</AlertDescription>
            </Alert>
          ) : done ? (
            <Alert variant="success" className="py-3 text-xs">
              <AlertDescription>
                Your password has been updated. Redirecting you to sign in…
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
                <Label htmlFor="new-password" required>
                  New Password
                </Label>
                <Input
                  id="new-password"
                  name="newPassword"
                  type="password"
                  placeholder="••••••••"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="confirm-password" required>
                  Confirm New Password
                </Label>
                <Input
                  id="confirm-password"
                  name="confirmPassword"
                  type="password"
                  placeholder="••••••••"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  minLength={8}
                  required
                />
              </div>

              <Button
                variant="primary"
                type="submit"
                isLoading={isLoading}
                className="w-full font-semibold shadow-sm mt-2 cursor-pointer"
              >
                Update Password
              </Button>
            </form>
          )}
        </CardContent>

        <CardFooter className="flex flex-col gap-3 pt-2">
          <Link
            href="/forgot-password"
            className="text-xs text-accent hover:underline font-medium cursor-pointer transition-colors"
          >
            Request a new reset link
          </Link>
        </CardFooter>
      </Card>
    </div>
  );
}
