import {
  escapeHtml,
  getSystemFromEmail,
  renderVellumEmailShell,
  sendResendEmail,
} from "@/lib/email/resend";

export async function sendBirthdayEmail(params: {
  to: string;
  fullName: string;
  appOrigin: string;
}) {
  const firstName = (params.fullName || "Friend").trim().split(/\s+/)[0] ?? "Friend";
  const dashboardUrl = `${params.appOrigin.replace(/\/+$/, "")}/dashboard`;
  const subject = `Happy Birthday from Vellum, ${firstName}!`;

  const html = renderVellumEmailShell({
    eyebrow: "Happy Birthday",
    heading: `Warmest wishes, ${firstName}`,
    bodyHtml: `<p style="margin:0 0 14px 0;font-size:15px;line-height:1.65;color:#4A4038;">
      Wishing you a joyful birthday and a prosperous, peaceful year ahead from all of us at <strong>Vellum</strong>.
    </p>
    <p style="margin:0;font-size:14px;line-height:1.6;color:#6E6259;">
      Here&apos;s to another year of clear goals, calm finances, and meaningful milestones with your household.
    </p>`,
    ctaLabel: "Visit Vellum",
    ctaUrl: dashboardUrl,
    footerNote: `You received this because you added your date of birth in Vellum Account settings.`,
  });

  const text = [
    `Happy Birthday, ${firstName}!`,
    ``,
    `Wishing you a joyful birthday and a prosperous, peaceful year ahead from all of us at Vellum.`,
    ``,
    escapeHtml(dashboardUrl),
  ].join("\n");

  return sendResendEmail({
    from: getSystemFromEmail(),
    to: params.to,
    subject,
    html,
    text,
  });
}
