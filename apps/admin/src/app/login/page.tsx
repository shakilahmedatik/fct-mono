"use client";

import { authClient } from "@repo/api-client";
import { fetchSessionUser } from "@repo/api-client/session-user";
import { isBackOfficeRole } from "@repo/shared-types/permissions";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  ThemeToggle,
} from "@repo/ui";
import { ArrowLeft, LogIn, Shield, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import { DEV_ADMIN_EMAIL, DEV_ADMIN_PASSWORD, webUrl } from "../../lib/config";

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [twoFactorPending, setTwoFactorPending] = React.useState(false);
  const [useBackupCode, setUseBackupCode] = React.useState(false);
  const [totpCode, setTotpCode] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(false);
  const [isQuickLoggingIn, setIsQuickLoggingIn] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  /**
   * Read the redirect target from the URL directly.
   *
   * `useSearchParams()` would force a Suspense boundary on this statically
   * prerendered route. Only same-origin, single-slash paths are honoured so a
   * crafted `?callbackUrl=https://evil.example` cannot turn the sign-in form
   * into an open redirect.
   */
  const safeCallbackUrl = React.useCallback((): string => {
    const raw = new URLSearchParams(window.location.search).get("callbackUrl");
    if (!raw) return "/dashboard";
    if (!raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
    return raw;
  }, []);

  // Someone who already has a valid admin session has no business on this page.
  React.useEffect(() => {
    let cancelled = false;

    fetchSessionUser().then((user) => {
      if (cancelled || !user) return;
      if (!isBackOfficeRole(user.role)) return; // signed in, but no back-office role
      router.replace(safeCallbackUrl());
    });

    return () => {
      cancelled = true;
    };
  }, [router, safeCallbackUrl]);

  const verifyBackOfficeAndNavigate = async () => {
    const user = await fetchSessionUser();
    if (!isBackOfficeRole(user?.role)) {
      setErrorMsg("Access restricted: Back-office role required.");
      await authClient.signOut().catch(() => {});
      setIsLoading(false);
      return;
    }
    router.push(safeCallbackUrl());
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg(null);

    try {
      if (twoFactorPending) {
        const cleanCode = totpCode.trim();
        const res = useBackupCode
          ? await authClient.twoFactor.verifyBackupCode({ code: cleanCode })
          : await authClient.twoFactor.verifyTotp({ code: cleanCode, trustDevice: true });

        if (res.error) {
          setErrorMsg(res.error.message || "Invalid verification code.");
          setIsLoading(false);
          return;
        }

        await verifyBackOfficeAndNavigate();
        return;
      }

      // `authClient` talks to the API's Better Auth handler at `/api/auth`.
      const res = await authClient.signIn.email({ email, password });
      if (res.error) {
        setErrorMsg(res.error.message || res.error.statusText || "Invalid credentials.");
        setIsLoading(false);
        return;
      }

      if ((res.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
        setTwoFactorPending(true);
        setIsLoading(false);
        return;
      }

      await verifyBackOfficeAndNavigate();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "An unexpected connection error occurred.");
      setIsLoading(false);
    }
  };

  const handleQuickLogin = async () => {
    setIsLoading(true);
    setIsQuickLoggingIn(true);
    setErrorMsg(null);
    setTwoFactorPending(false);
    setEmail(DEV_ADMIN_EMAIL);
    setPassword(DEV_ADMIN_PASSWORD);

    try {
      const res = await authClient.signIn.email({
        email: DEV_ADMIN_EMAIL,
        password: DEV_ADMIN_PASSWORD,
      });

      if (res.error) {
        setErrorMsg(
          res.error.message ||
            res.error.statusText ||
            "Dev quick login failed. Ensure the database has been seeded.",
        );
        setIsLoading(false);
        setIsQuickLoggingIn(false);
        return;
      }

      if ((res.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
        setTwoFactorPending(true);
        setIsLoading(false);
        setIsQuickLoggingIn(false);
        return;
      }

      await verifyBackOfficeAndNavigate();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "An unexpected connection error occurred during quick login.",
      );
      setIsLoading(false);
      setIsQuickLoggingIn(false);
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
              <Shield className="h-6 w-6" />
            </div>
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight">
            {twoFactorPending ? "Two-Factor Verification" : "Sign In to Admin"}
          </CardTitle>
          <CardDescription className="text-xs mt-1.5">
            {twoFactorPending
              ? useBackupCode
                ? "Enter one of your single-use recovery backup codes."
                : "Enter the 6-digit code from your authenticator app."
              : "Platform operations are restricted to authenticated administrators."}
          </CardDescription>
        </CardHeader>

        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {errorMsg && (
              <Alert variant="destructive" className="py-2.5 text-xs" role="alert">
                <AlertDescription>{errorMsg}</AlertDescription>
              </Alert>
            )}

            {process.env.NODE_ENV !== "production" && !twoFactorPending && (
              <div className="rounded-lg border border-dashed border-emerald-500/40 bg-emerald-500/10 p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                    <Zap className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                    Dev Quick Login
                  </span>
                  <Badge
                    variant="outline"
                    className="text-[10px] uppercase font-mono tracking-wider border-emerald-500/30 text-emerald-700 dark:text-emerald-400"
                  >
                    Dev Only
                  </Badge>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Authenticate instantly using seeded admin credentials (
                  <span className="font-mono text-foreground font-medium">{DEV_ADMIN_EMAIL}</span>).
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full text-xs font-medium border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 dark:text-emerald-200 cursor-pointer"
                  onClick={handleQuickLogin}
                  disabled={isLoading}
                  isLoading={isQuickLoggingIn}
                >
                  <Zap className="h-3.5 w-3.5 mr-1.5 text-emerald-600 dark:text-emerald-400" />
                  Quick Login as Admin
                </Button>
              </div>
            )}

            {twoFactorPending ? (
              <div className="space-y-2">
                <Label htmlFor="admin-totp" required>
                  {useBackupCode ? "Backup Code" : "Authenticator Code"}
                </Label>
                <Input
                  id="admin-totp"
                  name="code"
                  type="text"
                  inputMode={useBackupCode ? "text" : "numeric"}
                  placeholder={useBackupCode ? "xxxx-xxxx" : "123456"}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  autoComplete="one-time-code"
                  required
                />
                <div className="flex items-center justify-between pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setUseBackupCode(!useBackupCode);
                      setTotpCode("");
                      setErrorMsg(null);
                    }}
                    className="text-xs text-accent hover:underline cursor-pointer"
                  >
                    {useBackupCode ? "Use authenticator code" : "Use backup code"}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setTwoFactorPending(false);
                      setTotpCode("");
                      setErrorMsg(null);
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground cursor-pointer"
                  >
                    Back
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="admin-email" required>
                    Email
                  </Label>
                  <Input
                    id="admin-email"
                    name="email"
                    type="email"
                    placeholder="admin@firstcup.tech"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    required
                    suppressHydrationWarning
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="admin-password" required>
                    Password
                  </Label>
                  <Input
                    id="admin-password"
                    name="password"
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    required
                    suppressHydrationWarning
                  />
                </div>
              </>
            )}

            <Button
              type="submit"
              variant="primary"
              className="w-full gap-2 cursor-pointer"
              isLoading={isLoading}
            >
              <LogIn className="h-4 w-4" />
              <span>{twoFactorPending ? "Verify & Sign In" : "Sign In"}</span>
            </Button>

            <p className="text-[11px] text-muted-foreground text-center">
              Sessions are issued by the First Cup API.{" "}
              <Link href={webUrl("/")} className="underline underline-offset-2">
                Back to the marketing site
              </Link>
            </p>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
