import { logger } from "../middleware/logger";

export interface TransactionalEmailPayload {
  to: string;
  subject: string;
  text: string;
  html: string;
}

function parseEmailSender(raw: string): { email: string; name?: string } {
  const match = raw.match(/^(.*?)\s*<([^>]+)>$/);
  if (match) {
    const name = match[1].trim().replace(/^["']|["']$/g, "");
    return { name: name || undefined, email: match[2].trim() };
  }
  return { email: raw.trim() };
}

/**
 * Send an account-lifecycle email (password reset, email verification).
 *
 * In development or when `MAILPIT_HTTP_URL` is configured, routes directly to Mailpit
 * for local inspection.
 * Uses Resend's HTTP API directly when `RESEND_API_KEY` is configured in production,
 * and logs a structured mock entry otherwise so local development and test suites
 * work without external network calls.
 *
 * Never throws: callers fire-and-forget (`void sendTransactionalEmail(...)`)
 * so that email delivery latency or transient provider errors cannot create
 * timing side-channels or fail the auth endpoint.
 */
export async function sendTransactionalEmail(payload: TransactionalEmailPayload): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  const from =
    process.env.RESEND_FROM ||
    process.env.EMAIL_FROM ||
    "First Cup Security <security@firstcup.tech>";
  const mailpitUrl = process.env.MAILPIT_HTTP_URL;
  const isDev = process.env.NODE_ENV !== "production";

  // When Mailpit is configured in dev mode, route emails to Mailpit for local testing
  if (mailpitUrl && isDev && process.env.NODE_ENV !== "test") {
    try {
      const fromParsed = parseEmailSender(from);
      const res = await fetch(`${mailpitUrl.replace(/\/+$/, "")}/api/v1/send`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          From: {
            Email: fromParsed.email,
            Name: fromParsed.name,
          },
          To: [
            {
              Email: payload.to,
            },
          ],
          Subject: payload.subject,
          Text: payload.text,
          HTML: payload.html,
        }),
        signal: AbortSignal.timeout(10_000),
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        logger.warn(
          { status: res.status, errText: errText.slice(0, 200) },
          "[auth-email] Mailpit HTTP error",
        );
      } else {
        logger.info(
          { to: payload.to, subject: payload.subject },
          "[auth-email:mailpit] Transactional auth email delivered to Mailpit",
        );
        return;
      }
    } catch (err) {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        "[auth-email] Failed to dispatch transactional email to Mailpit",
      );
    }
  }

  if (!apiKey || apiKey === "re_123456789" || process.env.NODE_ENV === "test") {
    logger.info(
      { to: payload.to, subject: payload.subject, text: payload.text },
      "[auth-email:mock] Transactional auth email dispatched",
    );
    return;
  }

  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [payload.to],
        subject: payload.subject,
        text: payload.text,
        html: payload.html,
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      logger.warn(
        { status: res.status, errText: errText.slice(0, 200) },
        "[auth-email] Resend HTTP error",
      );
    }
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      "[auth-email] Failed to dispatch transactional email",
    );
  }
}
