import { adminClient, twoFactorClient } from "better-auth/client/plugins";
import { createAuthClient } from "better-auth/react";
import { authBaseUrl } from "./session-user";

export function createFirstCupAuthClient(baseURL = authBaseUrl()) {
  return createAuthClient({
    baseURL,
    plugins: [adminClient(), twoFactorClient()],
  });
}

export const authClient = createFirstCupAuthClient();
export type FirstCupAuthClient = typeof authClient;
