"use client";

import { createApiClient } from "@repo/api-client";
import * as React from "react";

/**
 * The subset of the signed-in user the app renders.
 *
 * Everything here comes from `GET /user/me`, which is behind the API's
 * `authGuard` — it is the session, not a hard-coded profile.
 */
export interface SessionProfile {
  id: string;
  name: string | null;
  email: string | null;
  emailVerified: boolean;
  twoFactorEnabled: boolean;
  role: string | null;
  plan: string | null;
  persona: string | null;
  telegramChatId: string | null;
}

export interface UseProfileResult {
  profile: SessionProfile | null;
  isLoading: boolean;
  error: string | null;
  refresh: () => void;
}

const ProfileContext = React.createContext<UseProfileResult>({
  profile: null,
  isLoading: true,
  error: null,
  refresh: () => {},
});

export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = React.useState<SessionProfile | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [tick, setTick] = React.useState(0);

  const refresh = React.useCallback(() => {
    setTick((t) => t + 1);
  }, []);

  React.useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const client = createApiClient();
        const res = await client.user.me.$get();
        if (cancelled) return;
        if (!res.ok) {
          setError(`Your profile could not be loaded (HTTP ${res.status}).`);
          setIsLoading(false);
          return;
        }
        const data = await res.json();
        const user = data?.user as
          | (Partial<SessionProfile> & { emailVerified?: boolean; twoFactorEnabled?: boolean })
          | undefined;
        if (cancelled) return;
        setProfile({
          id: user?.id ?? "",
          name: user?.name ?? null,
          email: user?.email ?? null,
          emailVerified: Boolean(user?.emailVerified),
          twoFactorEnabled: Boolean(user?.twoFactorEnabled),
          role: user?.role ?? null,
          plan: user?.plan ?? null,
          persona: user?.persona ?? null,
          telegramChatId: user?.telegramChatId ?? null,
        });
        setError(null);
      } catch {
        if (!cancelled) {
          setError("Your profile could not be loaded.");
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    }

    void tick;
    load();
    return () => {
      cancelled = true;
    };
  }, [tick]);

  return React.createElement(
    ProfileContext.Provider,
    { value: { profile, isLoading, error, refresh } },
    children,
  );
}

/**
 * Load the signed-in user's profile from the nearest ProfileProvider.
 */
export function useProfile(): UseProfileResult {
  return React.useContext(ProfileContext);
}

/** Initials for the sidebar avatar. */
export function initialsFor(name: string | null | undefined): string {
  if (!name) return "—";
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "—";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}
