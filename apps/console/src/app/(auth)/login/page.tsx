"use client";

import { authClient } from "@repo/api-client";
import { fetchSessionUser, type SessionUser } from "@repo/api-client/session-user";
import {
  Alert,
  AlertDescription,
  Badge,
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
import { ArrowLeft, Coffee, LogIn, Shield, UserPlus, Zap } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";
import {
  DEV_FREE_USER_EMAIL,
  DEV_PRO_USER_EMAIL,
  DEV_USER_PASSWORD,
  webUrl,
} from "../../../lib/config";

interface LoginPageProps {
  initialMode?: "login" | "register";
}

export default function LoginPage({ initialMode = "login" }: LoginPageProps) {
  const router = useRouter();
  const [isRegister, setIsRegister] = React.useState(initialMode === "register");
  const [twoFactorPending, setTwoFactorPending] = React.useState(false);
  const [useBackupCode, setUseBackupCode] = React.useState(false);
  const [totpCode, setTotpCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [isLoading, setIsLoading] = React.useState(false);
  const [quickLoginTarget, setQuickLoginTarget] = React.useState<"pro" | "free" | null>(null);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [infoMsg, setInfoMsg] = React.useState<string | null>(null);
  const [currentUser, setCurrentUser] = React.useState<SessionUser | null>(null);

  /**
   * Read the redirect target from the URL directly.
   *
   * Only same-origin, single-slash paths are honoured so a crafted
   * `?callbackUrl=https://evil.example` cannot turn the form into an open redirect.
   */
  const safeCallbackUrl = React.useCallback((): string => {
    if (typeof window === "undefined") return "/dashboard";
    const raw = new URLSearchParams(window.location.search).get("callbackUrl");
    if (!raw) return "/dashboard";
    if (!raw.startsWith("/") || raw.startsWith("//")) return "/dashboard";
    return raw;
  }, []);

  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("mode") === "register") {
      setIsRegister(true);
    } else if (params.get("mode") === "login") {
      setIsRegister(false);
    }
    const reason = params.get("reason");
    if (reason === "password-reset") {
      setInfoMsg("Your password has been updated. Please sign in with your new password.");
    } else if (reason === "session-expired") {
      setInfoMsg("Your session expired. Please sign in again.");
    }
  }, []);

  // Check if visitor already has an active session
  React.useEffect(() => {
    let cancelled = false;

    fetchSessionUser().then((user) => {
      if (cancelled || !user) return;
      setCurrentUser(user);
    });

    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsLoading(true);
    setErrorMsg(null);
    setInfoMsg(null);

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
        router.push(safeCallbackUrl());
        return;
      }

      if (isRegister) {
        const res = await authClient.signUp.email({
          email: email.trim().toLowerCase(),
          password,
          name: name.trim(),
        });
        if (res.error) {
          setErrorMsg(res.error.message || "Failed to create account.");
          setIsLoading(false);
          return;
        }
      } else {
        const res = await authClient.signIn.email({
          email: email.trim().toLowerCase(),
          password,
        });
        if (res.error) {
          setErrorMsg(res.error.message || "Invalid credentials.");
          setIsLoading(false);
          return;
        }
        if ((res.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
          setTwoFactorPending(true);
          setIsLoading(false);
          return;
        }
      }

      router.push(safeCallbackUrl());
    } catch {
      setErrorMsg("An unexpected connection error occurred.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleQuickLogin = async (
    targetEmail: string,
    targetPassword: string,
    targetRole: "pro" | "free",
  ) => {
    setIsLoading(true);
    setQuickLoginTarget(targetRole);
    setErrorMsg(null);
    setInfoMsg(null);
    setTwoFactorPending(false);
    setEmail(targetEmail);
    setPassword(targetPassword);

    try {
      const res = await authClient.signIn.email({
        email: targetEmail,
        password: targetPassword,
      });

      if (res.error) {
        setErrorMsg(
          res.error.message ||
            res.error.statusText ||
            "Dev quick login failed. Ensure the database has been seeded.",
        );
        setIsLoading(false);
        setQuickLoginTarget(null);
        return;
      }

      if ((res.data as { twoFactorRedirect?: boolean } | null)?.twoFactorRedirect) {
        setTwoFactorPending(true);
        setIsLoading(false);
        setQuickLoginTarget(null);
        return;
      }

      router.push(safeCallbackUrl());
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : "An unexpected connection error occurred during quick login.",
      );
      setIsLoading(false);
      setQuickLoginTarget(null);
    }
  };

  const handleSignOut = async () => {
    try {
      await authClient.signOut();
    } catch {
      // Best effort
    }
    setCurrentUser(null);
    setInfoMsg("Signed out successfully.");
  };

  const authTitle = isRegister ? "Create Your Account" : "Sign In to First Cup";

  return (
    <div className="min-h-screen w-full flex flex-col items-center justify-center p-4 sm:p-6 bg-background text-foreground relative selection:bg-accent/20 selection:text-accent">
      {/* Top Bar Utilities */}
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

      {/* Centered Authentication Card */}
      <Card className="w-full max-w-md border-border shadow-xl backdrop-blur-md bg-card">
        <CardHeader className="text-center pb-4">
          <div className="flex justify-center mb-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent/15 text-accent border border-accent/20 shadow-xs">
              {twoFactorPending ? <Shield className="h-6 w-6" /> : <Coffee className="h-6 w-6" />}
            </div>
          </div>
          <CardTitle className="text-2xl font-bold tracking-tight">
            {twoFactorPending ? "Two-Factor Verification" : authTitle}
          </CardTitle>
          <CardDescription className="text-xs text-muted-foreground mt-1.5">
            {twoFactorPending
              ? useBackupCode
                ? "Enter one of your single-use recovery backup codes."
                : "Enter the 6-digit code from your authenticator app."
              : isRegister
                ? "Start your 14-day trial of executive intelligence briefs."
                : "Access your personalized executive tech intelligence console."}
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4">
          {currentUser && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
              <div className="flex items-center justify-between text-amber-800 dark:text-amber-200">
                <span>
                  Currently signed in as{" "}
                  <span className="font-mono font-semibold">{currentUser.email}</span>
                </span>
                <Badge
                  variant="outline"
                  className="text-[10px] uppercase font-mono border-amber-500/40 text-amber-800 dark:text-amber-200"
                >
                  {currentUser.plan ?? "Active"}
                </Badge>
              </div>
              <div className="flex gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="text-xs h-7 cursor-pointer"
                  onClick={() => router.push(safeCallbackUrl())}
                >
                  Go to Console
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="text-xs h-7 text-muted-foreground hover:text-foreground cursor-pointer"
                  onClick={handleSignOut}
                >
                  Sign Out
                </Button>
              </div>
            </div>
          )}

          {infoMsg && (
            <Alert variant="info" className="py-2.5 text-xs">
              <AlertDescription>{infoMsg}</AlertDescription>
            </Alert>
          )}

          {errorMsg && (
            <Alert variant="destructive" className="py-2.5 text-xs">
              <AlertDescription>{errorMsg}</AlertDescription>
            </Alert>
          )}

          {/* Dev Quick Login Box — matches superadmin login page pattern */}
          {process.env.NODE_ENV !== "production" && !twoFactorPending && (
            <div className="rounded-lg border border-dashed border-emerald-500/40 bg-emerald-500/10 p-3 space-y-2.5">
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
                Authenticate instantly using seeded test user accounts.
              </p>
              <div className="grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full text-xs font-medium border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 dark:text-emerald-200 cursor-pointer"
                  onClick={() => handleQuickLogin(DEV_PRO_USER_EMAIL, DEV_USER_PASSWORD, "pro")}
                  disabled={isLoading}
                  isLoading={quickLoginTarget === "pro"}
                >
                  <Zap className="h-3.5 w-3.5 mr-1 text-emerald-600 dark:text-emerald-400" />
                  Pro User
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="w-full text-xs font-medium border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-800 dark:text-emerald-200 cursor-pointer"
                  onClick={() => handleQuickLogin(DEV_FREE_USER_EMAIL, DEV_USER_PASSWORD, "free")}
                  disabled={isLoading}
                  isLoading={quickLoginTarget === "free"}
                >
                  <Zap className="h-3.5 w-3.5 mr-1 text-emerald-600 dark:text-emerald-400" />
                  Free User
                </Button>
              </div>
              <div className="flex items-center justify-between text-[10px] text-muted-foreground font-mono px-0.5">
                <span>pro: {DEV_PRO_USER_EMAIL}</span>
                <span>free: {DEV_FREE_USER_EMAIL}</span>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            {twoFactorPending ? (
              <div className="space-y-2">
                <Label htmlFor="auth-totp" required>
                  {useBackupCode ? "Backup Code" : "Authenticator Code"}
                </Label>
                <Input
                  id="auth-totp"
                  name="code"
                  type="text"
                  inputMode={useBackupCode ? "text" : "numeric"}
                  placeholder={useBackupCode ? "xxxx-xxxx" : "123456"}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  autoComplete="one-time-code"
                  required
                />
                <button
                  type="button"
                  onClick={() => {
                    setUseBackupCode(!useBackupCode);
                    setTotpCode("");
                    setErrorMsg(null);
                  }}
                  className="text-xs text-accent hover:underline cursor-pointer"
                >
                  {useBackupCode
                    ? "Use authenticator app code instead"
                    : "Lost your device? Use a backup code"}
                </button>
              </div>
            ) : (
              <>
                {isRegister && (
                  <div className="space-y-1.5">
                    <Label htmlFor="auth-name" required>
                      Full Name
                    </Label>
                    <Input
                      id="auth-name"
                      name="name"
                      type="text"
                      placeholder="Alex Rivera"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      autoComplete="name"
                      required
                    />
                  </div>
                )}

                <div className="space-y-1.5">
                  <Label htmlFor="auth-email" required>
                    Email
                  </Label>
                  <Input
                    id="auth-email"
                    name="email"
                    type="email"
                    placeholder="alex@techcompany.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                    required
                    suppressHydrationWarning
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="auth-password" required>
                      Password
                    </Label>
                    {!isRegister ? (
                      <Link
                        href="/forgot-password"
                        className="text-xs text-accent hover:underline font-medium"
                      >
                        Forgot password?
                      </Link>
                    ) : (
                      <span className="text-xs text-muted-foreground">Min 8 characters</span>
                    )}
                  </div>
                  <Input
                    id="auth-password"
                    name="password"
                    type="password"
                    placeholder="••••••••"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete={isRegister ? "new-password" : "current-password"}
                    required
                  />
                </div>
              </>
            )}

            <Button
              variant="primary"
              type="submit"
              isLoading={isLoading}
              className="w-full font-semibold shadow-sm mt-2 cursor-pointer gap-2"
            >
              {twoFactorPending ? (
                <>
                  <Shield className="h-4 w-4" />
                  <span>Verify & Sign In</span>
                </>
              ) : isRegister ? (
                <>
                  <UserPlus className="h-4 w-4" />
                  <span>Create Account</span>
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" />
                  <span>Sign In</span>
                </>
              )}
            </Button>
          </form>
        </CardContent>

        <CardFooter className="flex flex-col gap-3 pt-2">
          {twoFactorPending ? (
            <button
              type="button"
              onClick={() => {
                setTwoFactorPending(false);
                setTotpCode("");
                setErrorMsg(null);
              }}
              className="text-xs text-muted-foreground hover:text-foreground cursor-pointer transition-colors"
            >
              Back to credentials
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setIsRegister(!isRegister);
                setErrorMsg(null);
              }}
              className="text-xs text-accent hover:underline font-medium cursor-pointer transition-colors"
            >
              {isRegister
                ? "Already have an account? Sign in instead"
                : "Need an account? Start 14-day trial"}
            </button>
          )}
          <p className="text-[11px] text-center text-muted-foreground">
            By continuing, you agree to First Cup&apos;s Terms of Service and Privacy Policy.
          </p>
        </CardFooter>
      </Card>
    </div>
  );
}
