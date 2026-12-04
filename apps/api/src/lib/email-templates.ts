function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function safeHref(url: string): string {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return escapeHtml(parsed.toString());
    }
  } catch {
    // Fall through to safe origin.
  }
  return "https://firstcup.tech";
}

export interface BrandedActionEmailInput {
  preheader: string;
  badge: string;
  heading: string;
  greeting: string;
  body: string;
  ctaLabel: string;
  ctaUrl: string;
  footerNote: string;
}

/**
 * Renders a table-based responsive HTML and plain-text transactional email
 * styled to match the First Cup Tech emerald/graphite identity.
 */
export function renderBrandedActionEmail(input: BrandedActionEmailInput): {
  html: string;
  text: string;
} {
  const href = safeHref(input.ctaUrl);
  const year = new Date().getUTCFullYear();

  const text = [
    "FIRST CUP TECH",
    "==============",
    "",
    input.heading,
    "",
    input.greeting,
    input.body,
    "",
    `${input.ctaLabel}: ${input.ctaUrl}`,
    "",
    input.footerNote,
    "",
    "First Cup Tech — https://firstcup.tech",
  ].join("\n");

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(input.heading)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f4f4f5;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#18181b;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent;">${escapeHtml(input.preheader)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#f4f4f5;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;background-color:#ffffff;border:1px solid #e4e4e7;border-radius:16px;overflow:hidden;">
          <tr>
            <td style="background-color:#09090b;padding:24px 28px;border-bottom:3px solid #10b981;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
                <tr>
                  <td>
                    <span style="display:inline-block;padding:4px 10px;border-radius:9999px;background-color:#064e3b;border:1px solid #10b981;color:#6ee7b7;font-size:11px;font-weight:700;letter-spacing:0.6px;text-transform:uppercase;">
                      ${escapeHtml(input.badge)}
                    </span>
                    <div style="margin-top:10px;font-size:20px;font-weight:700;color:#fafafa;letter-spacing:-0.3px;">
                      First Cup <span style="color:#10b981;">Tech</span>
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;font-weight:700;color:#09090b;letter-spacing:-0.3px;">
                ${escapeHtml(input.heading)}
              </h1>
              <p style="margin:0 0 14px 0;font-size:15px;line-height:1.6;color:#27272a;">
                ${escapeHtml(input.greeting)}
              </p>
              <p style="margin:0 0 24px 0;font-size:15px;line-height:1.6;color:#52525b;">
                ${escapeHtml(input.body)}
              </p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 0 24px 0;">
                <tr>
                  <td align="center" bgcolor="#10b981" style="border-radius:10px;">
                    <a href="${href}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:14px;font-weight:700;color:#052e16;text-decoration:none;border-radius:10px;">
                      ${escapeHtml(input.ctaLabel)} &rarr;
                    </a>
                  </td>
                </tr>
              </table>
              <div style="padding:14px 16px;background-color:#f4f4f5;border:1px solid #e4e4e7;border-radius:10px;">
                <p style="margin:0 0 6px 0;font-size:11px;font-weight:600;text-transform:uppercase;letter-spacing:0.5px;color:#71717a;">
                  Or open this link directly
                </p>
                <p style="margin:0;font-size:12px;line-height:1.5;word-break:break-all;font-family:ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace;color:#27272a;">
                  ${href}
                </p>
              </div>
              <p style="margin:20px 0 0 0;font-size:13px;line-height:1.5;color:#71717a;">
                ${escapeHtml(input.footerNote)}
              </p>
            </td>
          </tr>
          <tr>
            <td style="background-color:#fafafa;padding:18px 28px;border-top:1px solid #e4e4e7;text-align:center;">
              <p style="margin:0 0 6px 0;font-size:12px;color:#71717a;">
                <a href="https://firstcup.tech" style="color:#059669;text-decoration:none;font-weight:600;">Website</a> &bull;
                <a href="https://app.firstcup.tech" style="color:#059669;text-decoration:none;font-weight:600;">Subscriber Console</a> &bull;
                <a href="https://app.firstcup.tech/preferences" style="color:#059669;text-decoration:none;font-weight:600;">Preferences</a>
              </p>
              <p style="margin:0;font-size:11px;color:#a1a1aa;">
                &copy; ${year} First Cup Tech. Daily curated engineering intelligence.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  return { html, text };
}
