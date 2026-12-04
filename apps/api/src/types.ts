import type { schema } from "@repo/db";

export type AuthUser = typeof schema.users.$inferSelect;
export type AuthSession = typeof schema.sessions.$inferSelect;

export type AppBindings = {
  Variables: {
    requestId: string;
    /**
     * Aborted when the request deadline passes (see `middleware/timeout.ts`).
     * Handlers that make outbound calls should pass it as a `signal` so the
     * work stops instead of running to completion after the client has left.
     */
    requestSignal: AbortSignal;
    user: AuthUser;
    session: AuthSession;
  };
};
