import { drizzleAdapter } from "@better-auth/drizzle-adapter";
import { db, schema } from "@repo/db";
import { ac, roles } from "@repo/shared-types/permissions";
import { betterAuth } from "better-auth";
import { admin, twoFactor } from "better-auth/plugins";
import { sendTransactionalEmail } from "./lib/auth-email";
import { renderBrandedActionEmail } from "./lib/email-templates";
import { getAllowedOrigins } from "./lib/origins";

const isProd = process.env.NODE_ENV === "production";
const authBaseUrl = process.env.BETTER_AUTH_URL?.replace(/\/$/, "");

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
  socialProviders: {
    ...(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET
      ? {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            ...(authBaseUrl ? { redirectURI: `${authBaseUrl}/api/auth/callback/google` } : {}),
          },
        }
      : {}),
    ...(process.env.GITHUB_CLIENT_ID && process.env.GITHUB_CLIENT_SECRET
      ? {
          github: {
            clientId: process.env.GITHUB_CLIENT_ID,
            clientSecret: process.env.GITHUB_CLIENT_SECRET,
            ...(authBaseUrl ? { redirectURI: `${authBaseUrl}/api/auth/callback/github` } : {}),
          },
        }
      : {}),
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    revokeSessionsOnPasswordReset: true,
    async sendResetPassword({ user, url }) {
      const { html, text } = renderBrandedActionEmail({
        preheader: "Reset your First Cup Tech password.",
        badge: "Account Security",
        heading: "Reset your password",
        greeting: `Hi ${user.name || "there"},`,
        body: "We received a request to reset the password for your First Cup Tech account. Use the button below to choose a new password.",
        ctaLabel: "Reset Password",
        ctaUrl: url,
        footerNote:
          "If you did not request a password reset, you can safely ignore this email and your current password will stay active.",
      });
      void sendTransactionalEmail({
        to: user.email,
        subject: "Reset your First Cup Tech password",
        text,
        html,
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    async sendVerificationEmail({ user, url }) {
      const { html, text } = renderBrandedActionEmail({
        preheader: "Verify your email address to activate your First Cup Tech briefings.",
        badge: "Email Verification",
        heading: "Confirm your email address",
        greeting: `Welcome to First Cup Tech, ${user.name || "there"}!`,
        body: "Confirm your email address below to activate your account and receive your morning engineering and audio briefings.",
        ctaLabel: "Verify Email Address",
        ctaUrl: url,
        footerNote: "If you did not create a First Cup Tech account, no further action is needed.",
      });
      void sendTransactionalEmail({
        to: user.email,
        subject: "Confirm your First Cup Tech email address",
        text,
        html,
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
