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
  telegramUsername: string | null;
}

export interface UseProfileResult {
  profile: SessionProfile | null;
  isLoading: boolean;
  error: string | null;
  refresh: () => Promise<SessionProfile | null>;
}

const ProfileContext = React.createContext<UseProfileResult>({
  profile: null,
  isLoading: true,
  error: null,
  refresh: async () => null,
});

export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = React.useState<SessionProfile | null>(null);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const fetchProfile = React.useCallback(async (): Promise<SessionProfile | null> => {
    try {
      const client = createApiClient();
      const res = await client.user.me.$get();
      if (!res.ok) {
        setError(`Your profile could not be loaded (HTTP ${res.status}).`);
        return null;
      }
      const data = await res.json();
      const user = data?.user as
        | (Partial<SessionProfile> & { emailVerified?: boolean; twoFactorEnabled?: boolean })
        | undefined;
      const nextProfile: SessionProfile = {
        id: user?.id ?? "",
        name: user?.name ?? null,
        email: user?.email ?? null,
        emailVerified: Boolean(user?.emailVerified),
        twoFactorEnabled: Boolean(user?.twoFactorEnabled),
        role: user?.role ?? null,
        plan: user?.plan ?? null,
        persona: user?.persona ?? null,
        telegramChatId: user?.telegramChatId ?? null,
        telegramUsername: user?.telegramUsername ?? null,
      };
      setProfile(nextProfile);
      setError(null);
      return nextProfile;
    } catch {
      setError("Your profile could not be loaded.");
      return null;
    } finally {
      setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void fetchProfile();
  }, [fetchProfile]);

  return React.createElement(
    ProfileContext.Provider,
    { value: { profile, isLoading, error, refresh: fetchProfile } },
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
