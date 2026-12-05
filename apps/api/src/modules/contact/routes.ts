import { zValidator } from "@hono/zod-validator";
import { db, schema } from "@repo/db";
import { contactMessageSchema } from "@repo/shared-types/validators";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { sendTransactionalEmail } from "../../lib/auth-email";
import { renderBrandedActionEmail } from "../../lib/email-templates";
import { logger } from "../../middleware/logger";
import { rateLimiter } from "../../middleware/rate-limiter";

async function notifyAdminsOfContact(params: {
  name: string;
  email: string;
  subject?: string | null;
  message: string;
}): Promise<void> {
  const configured = process.env.CONTACT_NOTIFY_EMAIL || process.env.ADMIN_BOOTSTRAP_EMAILS || "";
  let recipients = configured
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.includes("@"));

  if (recipients.length === 0) {
    const admins = await db.query.users.findMany({
      where: eq(schema.users.role, "admin"),
      columns: { email: true },
      limit: 3,
    });
    recipients = admins.map((a) => a.email).filter(Boolean);
  }

  if (recipients.length === 0) return;

  const adminUrl = (
    process.env.ADMIN_URL ||
    process.env.NEXT_PUBLIC_ADMIN_URL ||
    "https://admin.firstcup.tech"
  ).replace(/\/+$/, "");

  const subjectLine = params.subject?.trim() || "New inquiry from contact form";
  const preview =
    params.message.length > 500 ? `${params.message.slice(0, 497)}...` : params.message;

  const { html, text } = renderBrandedActionEmail({
    preheader: `New inquiry from ${params.name} (${params.email})`,
    badge: "New Lead / Inquiry",
    heading: subjectLine,
    greeting: `From: ${params.name} <${params.email}>`,
    body: preview,
    ctaLabel: "Open Leads Inbox",
    ctaUrl: `${adminUrl}/leads`,
    footerNote: "Submitted via firstcup.tech/contact.",
  });

  await Promise.all(
    recipients.map((to) =>
      sendTransactionalEmail({
        to,
        subject: `[First Cup Lead] ${subjectLine}`,
        text,
        html,
      }),
    ),
  );
}

export const contactRouter = new Hono().post(
  "/",
  // Unauthenticated public write with no throttle of its own: the global
  // 120/min ceiling left a spam script free to bury the inbox.
  rateLimiter(5, 60 * 60, { scope: "contact" }),
  zValidator("json", contactMessageSchema),
  async (c) => {
    const data = c.req.valid("json");

    const [message] = await db
      .insert(schema.contactMessages)
      .values({
        id: crypto.randomUUID(),
        name: data.name,
        email: data.email,
        subject: data.subject,
        message: data.message,
      })
      .returning({ id: schema.contactMessages.id });

    void notifyAdminsOfContact({
      name: data.name,
      email: data.email,
      subject: data.subject,
      message: data.message,
    }).catch((err) => {
      logger.warn(
        { err: err instanceof Error ? err.message : String(err) },
        "Failed to send admin contact notification email",
      );
    });

    // The whole stored row was echoed back to the caller. Only the id is
    // useful, and returning the message body is needless data exposure.
    return c.json({
      success: true,
      message: "Thanks for getting in touch. We will reply shortly.",
      id: message?.id,
    });
  },
);
