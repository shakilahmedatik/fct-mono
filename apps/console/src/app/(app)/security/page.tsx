"use client";

import { authClient } from "@repo/api-client";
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
  Switch,
} from "@repo/ui";
import { KeyRound, Laptop, LogOut, MailCheck, Trash2 } from "lucide-react";
import * as React from "react";
import { useProfile } from "../../../lib/use-profile";

interface ActiveSessionItem {
  id: string;
  token: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt?: string | Date;
  expiresAt?: string | Date;
}

export default function SecurityPage() {
  const { profile, isLoading: profileLoading } = useProfile();

  // Email verification state
  const [verifySending, setVerifySending] = React.useState(false);
  const [verifyFeedback, setVerifyFeedback] = React.useState<{
    type: "success" | "destructive";
    message: string;
  } | null>(null);

  // Password change state
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [revokeOthersOnPwd, setRevokeOthersOnPwd] = React.useState(true);
  const [pwdSaving, setPwdSaving] = React.useState(false);
  const [pwdFeedback, setPwdFeedback] = React.useState<{
    type: "success" | "destructive";
    message: string;
  } | null>(null);

  // Active sessions state
  const [sessions, setSessions] = React.useState<ActiveSessionItem[]>([]);
  const [sessionsLoading, setSessionsLoading] = React.useState(true);
  const [revokingToken, setRevokingToken] = React.useState<string | null>(null);
  const [revokingAll, setRevokingAll] = React.useState(false);
  const [sessionsFeedback, setSessionsFeedback] = React.useState<{
    type: "success" | "destructive";
    message: string;
  } | null>(null);

  const loadSessions = React.useCallback(async () => {
    setSessionsLoading(true);
    try {
      const res = await authClient.listSessions();
      const list = Array.isArray(res.data) ? (res.data as ActiveSessionItem[]) : [];
      setSessions(list);
    } catch {
      setSessions([]);
    } finally {
      setSessionsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  const handleSendVerification = async () => {
    if (!profile?.email) return;
    setVerifySending(true);
    setVerifyFeedback(null);
    try {
      const res = await authClient.sendVerificationEmail({
        email: profile.email,
        callbackURL: `${window.location.origin}/security`,
      });
      if (res.error) {
        setVerifyFeedback({
          type: "destructive",
          message: res.error.message || "Could not send verification email.",
        });
      } else {
        setVerifyFeedback({
          type: "success",
          message: `Verification link sent to ${profile.email}.`,
        });
      }
    } catch {
      setVerifyFeedback({
        type: "destructive",
        message: "Connection error while sending verification email.",
      });
    } finally {
      setVerifySending(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdFeedback(null);
    if (newPassword.length < 8) {
      setPwdFeedback({
        type: "destructive",
        message: "New password must be at least 8 characters.",
      });
      return;
    }
    setPwdSaving(true);
    try {
      const res = await authClient.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: revokeOthersOnPwd,
      });
      if (res.error) {
        setPwdFeedback({
          type: "destructive",
          message: res.error.message || "Could not change password.",
        });
      } else {
        setCurrentPassword("");
        setNewPassword("");
        setPwdFeedback({
          type: "success",
          message: revokeOthersOnPwd
            ? "Password updated and all other sessions revoked."
            : "Password updated.",
        });
        await loadSessions();
      }
    } catch {
      setPwdFeedback({
        type: "destructive",
        message: "Connection error while updating password.",
      });
    } finally {
      setPwdSaving(false);
    }
  };

  const handleRevokeSession = async (token: string) => {
    setRevokingToken(token);
    setSessionsFeedback(null);
    try {
      const res = await authClient.revokeSession({ token });
      if (res.error) {
        setSessionsFeedback({
          type: "destructive",
          message: res.error.message || "Could not revoke session.",
        });
      } else {
        setSessionsFeedback({ type: "success", message: "Session revoked." });
        await loadSessions();
      }
    } finally {
      setRevokingToken(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setRevokingAll(true);
    setSessionsFeedback(null);
    try {
      const res = await authClient.revokeOtherSessions();
      if (res.error) {
        setSessionsFeedback({
          type: "destructive",
          message: res.error.message || "Could not revoke other sessions.",
        });
      } else {
        setSessionsFeedback({
          type: "success",
          message: "Signed out of all other devices.",
        });
        await loadSessions();
      }
    } finally {
      setRevokingAll(false);
    }
  };

  return (
    <div className="space-y-8 pb-12 w-full">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">Security &amp; Sessions</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Manage email verification, password credentials, and active devices.
        </p>
      </div>

      {/* Email Verification */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div className="space-y-1">
            <CardTitle className="text-base flex items-center gap-2">
              <MailCheck className="h-4 w-4 text-accent" />
              <span>Email Verification</span>
            </CardTitle>
            <CardDescription className="text-xs">
              {profile?.email ?? "Loading account email…"}
            </CardDescription>
          </div>
          {!profileLoading && (
            <Badge variant={profile?.emailVerified ? "success" : "warning"}>
              {profile?.emailVerified ? "Verified" : "Unverified"}
            </Badge>
          )}
        </CardHeader>
        {!profile?.emailVerified && (
          <CardContent className="space-y-3 pt-0">
            {verifyFeedback && (
              <Alert variant={verifyFeedback.type} className="text-xs py-2.5">
                <AlertDescription>{verifyFeedback.message}</AlertDescription>
              </Alert>
            )}
            <div className="flex items-center justify-between gap-4">
              <p className="text-xs text-muted-foreground">
                Verify your email address to ensure uninterrupted digest delivery and account
                recovery.
              </p>
              <Button
                variant="outline"
                size="sm"
                isLoading={verifySending}
                onClick={handleSendVerification}
                className="shrink-0 cursor-pointer"
              >
                Send Verification Link
              </Button>
            </div>
          </CardContent>
        )}
      </Card>

      {/* Change Password */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <KeyRound className="h-4 w-4 text-accent" />
            <span>Change Password</span>
          </CardTitle>
          <CardDescription className="text-xs">
            Update your password and optionally sign out of other active sessions.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleChangePassword} className="space-y-4 max-w-md">
            {pwdFeedback && (
              <Alert variant={pwdFeedback.type} className="text-xs py-2.5">
                <AlertDescription>{pwdFeedback.message}</AlertDescription>
              </Alert>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="current-password" required>
                Current Password
              </Label>
              <Input
                id="current-password"
                type="password"
                placeholder="••••••••"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-password" required>
                New Password (min 8 characters)
              </Label>
              <Input
                id="new-password"
                type="password"
                placeholder="••••••••"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                minLength={8}
                required
              />
            </div>
            <Switch
              id="revoke-other-sessions"
              checked={revokeOthersOnPwd}
              onCheckedChange={setRevokeOthersOnPwd}
              label="Sign out of all other devices"
              description="Immediately revoke every active session except this browser."
            />
            <Button
              type="submit"
              variant="primary"
              size="sm"
              isLoading={pwdSaving}
              className="cursor-pointer"
            >
              Update Password
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Active Sessions */}
      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div className="space-y-1">
            <CardTitle className="text-base flex items-center gap-2">
              <Laptop className="h-4 w-4 text-accent" />
              <span>Active Sessions</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Devices currently signed in to your First Cup account.
            </CardDescription>
          </div>
          {sessions.length > 1 && (
            <Button
              variant="outline"
              size="sm"
              isLoading={revokingAll}
              onClick={handleRevokeOtherSessions}
              className="gap-1.5 text-xs cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Sign Out Other Devices</span>
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-3">
          {sessionsFeedback && (
            <Alert variant={sessionsFeedback.type} className="text-xs py-2.5">
              <AlertDescription>{sessionsFeedback.message}</AlertDescription>
            </Alert>
          )}

          {sessionsLoading ? (
            <p className="text-xs text-muted-foreground">Loading active sessions…</p>
          ) : sessions.length === 0 ? (
            <p className="text-xs text-muted-foreground">No active sessions reported.</p>
          ) : (
            <div className="divide-y divide-border rounded-lg border border-border">
              {sessions.map((s) => (
                <div
                  key={s.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-medium text-foreground truncate">
                      {s.userAgent || "Browser Session"}
                    </div>
                    <div className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-0.5">
                      <span>IP: {s.ipAddress || "Unknown"}</span>
                      {s.createdAt && (
                        <span>Signed in: {new Date(s.createdAt).toLocaleDateString()}</span>
                      )}
                    </div>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    isLoading={revokingToken === s.token}
                    onClick={() => handleRevokeSession(s.token)}
                    className="self-end sm:self-center text-destructive hover:text-destructive cursor-pointer shrink-0"
                  >
                    <Trash2 className="h-3.5 w-3.5 mr-1" />
                    <span>Revoke</span>
                  </Button>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
