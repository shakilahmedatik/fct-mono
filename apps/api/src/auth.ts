import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { db, schema } from "@repo/db";
import { ac, roles } from "@repo/shared-types/permissions";
import { betterAuth } from "better-auth";
import { admin, twoFactor } from "better-auth/plugins";
import { sendTransactionalEmail } from "./lib/auth-email";
import { getAllowedOrigins } from "./lib/origins";

const isProd = process.env.NODE_ENV === "production";

/**
 * Session cookie domain.
 *
 * By default the cookie is host-only (no `domain` attribute), so it is only
 * sent to the API host. Opting into a shared parent domain means EVERY
 * subdomain of that domain receives the session cookie, so it is off unless
 * explicitly configured.
 */
const cookieDomain = process.env.COOKIE_DOMAIN;

export const auth = betterAuth({
  appName: "First Cup",
  baseURL: process.env.BETTER_AUTH_URL,
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      ...schema,
      user: schema.users,
      session: schema.sessions,
      account: schema.accounts,
      verification: schema.verifications,
      twoFactor: schema.twoFactors,
    },
  }),
  advanced: {
    // Deterministic cookie names so the Next.js middleware can check for the
    // session cookie without guessing: `fc.session_token` in development and
    // `__Secure-fc.session_token` in production (the `__Secure-` prefix is
    // added automatically when `useSecureCookies` is on).
    cookiePrefix: "fc",
    useSecureCookies: isProd,
    crossSubDomainCookies: {
      enabled: Boolean(cookieDomain),
      domain: cookieDomain,
    },
  },
  trustedOrigins: getAllowedOrigins(),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    revokeSessionsOnPasswordReset: true,
    async sendResetPassword({ user, url }) {
      void sendTransactionalEmail({
        to: user.email,
        subject: "Reset your First Cup password",
        text: `Hi ${user.name || "there"},\n\nUse the link below to reset your First Cup password:\n${url}\n\nIf you did not request a password reset, you can safely ignore this email.`,
        html: `<p>Hi ${user.name || "there"},</p><p>Click the link below to reset your First Cup password:</p><p><a href="${url}">Reset password</a></p><p>If you did not request a password reset, you can safely ignore this email.</p>`,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    async sendVerificationEmail({ user, url }) {
      void sendTransactionalEmail({
        to: user.email,
        subject: "Verify your First Cup email address",
        text: `Hi ${user.name || "there"},\n\nPlease verify your email address for First Cup by clicking the link below:\n${url}\n\nThank you!`,
        html: `<p>Hi ${user.name || "there"},</p><p>Please verify your email address for First Cup by clicking the link below:</p><p><a href="${url}">Verify email address</a></p>`,
      });
    },
  },
  user: {
    additionalFields: {
      // New accounts start on the free tier. The previous default of "PRO"
      // meant every signup was entitled to paid behaviour and the cohort
      // paywall could never engage.
      plan: {
        type: "string",
        defaultValue: "FREE",
        input: false,
      },
      telegramChatId: {
        type: "string",
        required: false,
        input: false,
      },
      preferredDeliveryChannel: {
        type: "string",
        defaultValue: "telegram",
        input: false,
      },
    },
  },
  plugins: [
    // Owns `role`, `banned`, `banReason`, `banExpires` and session
    // `impersonatedBy`. Sign-in is refused for banned users, `banUser` revokes
    // their sessions, and the `/api/auth/admin/*` endpoints are authorised
    // against the shared access-control matrix in `@repo/shared-types`.
    admin({
      ac,
      roles,
      defaultRole: "user",
      bannedUserMessage: "Account suspended",
    }),
    // TOTP + backup-code two-factor authentication (`two_factor` table +
    // `user.two_factor_enabled`).
    twoFactor({
      issuer: "First Cup",
    }),
  ],
});

export type Auth = typeof auth;

/** Names of the cookies Better Auth sets, for middleware / proxy code. */
export const SESSION_COOKIE_NAMES = [
  "fc.session_token",
  "__Secure-fc.session_token",
  "fc.session_data",
  "__Secure-fc.session_data",
] as const;
