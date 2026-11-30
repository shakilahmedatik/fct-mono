"use client";

import * as React from "react";

/**
 * Resolves the signed-in user, or `null` when there is no valid session.
 *
 * Injected rather than imported so this package stays free of any dependency on
 * the API client or on a routing framework. The apps pass `fetchSessionUser`
 * from `@repo/api-client`.
 */
export type SessionProbe = () => Promise<{ id: string; role?: string | null } | null>;

export interface SessionGateProps {
  /** Resolves the current session. Supplied by the app. */
  probe: SessionProbe;
  /** Sign-in route to redirect to when there is no valid session. */
  loginPath?: string;
  /**
   * Role required to view the subtree. A signed-in user whose role differs is
   * redirected to the sign-in route with `reason=forbidden`.
   */
  requireRole?: string;
  /**
   * Where to send the user after signing in. Defaults to the current pathname
   * plus search, captured at redirect time.
   */
  callbackUrl?: string;
  /** Rendered once the session is confirmed. */
  children: React.ReactNode;
  /** Element shown while the session is being verified. */
  fallback?: React.ReactNode;
}

/**
 * Client-side session gate.
 *
 * The apps' server layouts are the authoritative page guard (the session cookie
 * is first-party via each app's same-origin `/api` rewrite). This component is
 * a second layer: it re-checks on mount and on navigation so a session that
 * expires or is revoked while a tab stays open is noticed and the user is sent
 * back to sign-in.
 *
 * The redirect is a full navigation rather than a client-side route push. That
 * is deliberate: this component has no routing-framework dependency, and a
 * hard navigation also guarantees every pending request carrying the invalid
 * session is abandoned.
 */
export function SessionGate({
  probe,
  loginPath = "/login",
  requireRole,
  callbackUrl,
  children,
  fallback,
}: SessionGateProps): React.JSX.Element {
  if (typeof window === "undefined") {
    return <>{children}</>;
  }

  const [status, setStatus] = React.useState<"checking" | "authorized">("checking");
  // Guards against React Strict Mode's double-effect firing two redirects.
  const redirected = React.useRef(false);

  // `probe` is commonly an inline arrow, so hold it in a ref and drive the
  // effect from a stable value instead of re-running on every render.
  const probeRef = React.useRef(probe);
  probeRef.current = probe;

  React.useEffect(() => {
    let cancelled = false;
    setStatus("checking");

    probeRef.current().then((user) => {
      if (cancelled || redirected.current) return;

      const isValid = user !== null;
      const roleOk = !requireRole || !isValid || !user?.role || user.role === requireRole;

      if (!isValid || !roleOk) {
        redirected.current = true;
        const reason = !isValid ? "session-required" : "forbidden";
        const target = callbackUrl ?? `${window.location.pathname}${window.location.search}`;
        window.location.replace(
          `${loginPath}?reason=${encodeURIComponent(reason)}` +
            `&callbackUrl=${encodeURIComponent(target)}`,
        );
        return;
      }

      setStatus("authorized");
    });

    return () => {
      cancelled = true;
    };
  }, [callbackUrl, loginPath, requireRole]);

  if (status !== "authorized") {
    return <>{fallback ?? <SessionGateSkeleton label="Verifying your session…" />}</>;
  }

  return <>{children}</>;
}

function SessionGateSkeleton({ label }: { label: string }) {
  return (
    <div
      role="status"
      aria-live="polite"
      aria-busy="true"
      className="flex min-h-screen w-full flex-col items-center justify-center gap-4 bg-background text-foreground"
    >
      <div
        aria-hidden="true"
        className="h-8 w-8 animate-spin rounded-full border-2 border-border border-t-accent"
      />
      <p className="text-sm text-muted-foreground">{label}</p>
    </div>
  );
}
