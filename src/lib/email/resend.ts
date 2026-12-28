export function getSystemFromEmail(): string {
  return (
    process.env.SYSTEM_FROM_EMAIL?.trim() ||
    process.env.INVITE_FROM_EMAIL?.trim() ||
    "Vellum <noreply@vellum.brandsphere.co.tz>"
  );
}

export function getBillingFromEmail(): string {
  return (
    process.env.BILLING_FROM_EMAIL?.trim() ||
    "Vellum Billing <billing@vellum.brandsphere.co.tz>"
  );
}

export function getBillingReplyTo(): string | undefined {
  const val = process.env.BILLING_REPLY_TO?.trim();
  return val || undefined;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export interface VellumEmailShellOptions {
  eyebrow: string;
  heading: string;
  bodyHtml: string;
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote: string;
}

export function renderVellumEmailShell(opts: VellumEmailShellOptions): string {
  const ctaBlock =
    opts.ctaLabel && opts.ctaUrl
      ? `<p style="margin:24px 0;">
            <a href="${escapeHtml(opts.ctaUrl)}" style="display:inline-block;padding:13px 26px;background-color:#C8A878;color:#1E1713;text-decoration:none;font-weight:600;font-size:15px;border-radius:10px;">
              ${escapeHtml(opts.ctaLabel)}
            </a>
          </p>`
      : "";

  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background-color:#FCFAF6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1E1713;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:540px;margin:0 auto;background:#FFFFFF;border:1px solid #E8E0D5;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px 16px 32px;border-bottom:1px solid #F0EAE1;">
          <p style="margin:0;font-size:20px;font-family:Georgia,serif;letter-spacing:0.06em;color:#1E1713;">VELLUM</p>
          <p style="margin:6px 0 0 0;font-size:12px;color:#7A6E65;text-transform:uppercase;letter-spacing:0.08em;">${escapeHtml(opts.eyebrow)}</p>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px;">
          <h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;font-weight:600;color:#1E1713;">
            ${escapeHtml(opts.heading)}
          </h1>
          ${opts.bodyHtml}
          ${ctaBlock}
          <p style="margin:0;font-size:12px;line-height:1.5;color:#7A6E65;">
            ${escapeHtml(opts.footerNote)}
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export interface SendResendEmailOptions {
  from: string;
  to: string | string[];
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
}

export async function sendResendEmail(
  opts: SendResendEmailOptions
): Promise<{ sent: boolean; error?: string }> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  if (!apiKey) {
    return { sent: false, error: "RESEND_API_KEY is not configured." };
  }

  const recipients = (Array.isArray(opts.to) ? opts.to : [opts.to])
    .map((e) => e.trim())
    .filter(Boolean);
  if (recipients.length === 0) {
    return { sent: false, error: "No recipient email address provided." };
  }

  try {
    const payload: Record<string, unknown> = {
      from: opts.from,
      to: recipients,
      subject: opts.subject,
      html: opts.html,
      text: opts.text,
    };
    if (opts.replyTo) {
      payload.reply_to = opts.replyTo;
    }

    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const body = (await res.text().catch(() => "")).slice(0, 300);
      return {
        sent: false,
        error: body || `Resend returned HTTP ${res.status}`,
      };
    }

    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : "Failed to reach email provider.",
    };
  }
}
