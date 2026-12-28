import { createServiceRoleClient } from "@/lib/supabase/server";
import {
  escapeHtml,
  getSystemFromEmail,
  renderVellumEmailShell,
  sendResendEmail,
} from "@/lib/email/resend";

export type InviteEmailProvider = "resend" | "supabase_admin" | null;

export function isInviteEmailConfigured(): {
  configured: boolean;
  provider: InviteEmailProvider;
} {
  if (process.env.RESEND_API_KEY) {
    return { configured: true, provider: "resend" };
  }
  if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    return { configured: true, provider: "supabase_admin" };
  }
  return { configured: false, provider: null };
}

function formatRoleLabel(role: string): string {
  switch (role) {
    case "owner":
      return "Owner / Admin";
    case "approver":
      return "Approver";
    case "viewer":
      return "Viewer";
    default:
      return "Member";
  }
}

export interface SendHouseholdInviteEmailParams {
  to: string;
  householdName: string;
  inviterName: string;
  role: string;
  inviteUrl: string;
  inviteToken: string;
  expiresAt: string;
  appOrigin: string;
}

export interface SendHouseholdInviteEmailResult {
  sent: boolean;
  provider: InviteEmailProvider;
  error?: string;
}

export async function sendHouseholdInviteEmail(
  params: SendHouseholdInviteEmailParams
): Promise<SendHouseholdInviteEmailResult> {
  const safeHousehold = escapeHtml(params.householdName);
  const safeInviter = escapeHtml(params.inviterName);
  const roleLabel = formatRoleLabel(params.role);
  const safeRole = escapeHtml(roleLabel);
  const safeToken = escapeHtml(params.inviteToken);
  const expiresDisplay = new Date(params.expiresAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });

  const subject = `You're invited to join ${params.householdName} on Vellum`;

  // Priority 1: Resend (branded HTML + text email from noreply@...)
  if (process.env.RESEND_API_KEY) {
    const html = renderVellumEmailShell({
      eyebrow: "Household Invitation",
      heading: `Join ${params.householdName}`,
      bodyHtml: `<p style="margin:0 0 18px 0;font-size:15px;line-height:1.6;color:#4A4038;">
            <strong>${safeInviter}</strong> invited you to join <strong>${safeHousehold}</strong> on Vellum as a <strong>${safeRole}</strong>.
          </p>
          <div style="padding:14px 16px;background-color:#FCFAF6;border:1px solid #E8E0D5;border-radius:10px;">
            <p style="margin:0 0 4px 0;font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#7A6E65;">Or paste this invite code on onboarding</p>
            <p style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;word-break:break-all;color:#1E1713;">${safeToken}</p>
          </div>`,
      ctaLabel: "Accept Invitation & Join",
      ctaUrl: params.inviteUrl,
      footerNote: `Sign in or create an account using this invited email address. This invitation expires on ${expiresDisplay}.`,
    });

    const text = [
      `${params.inviterName} invited you to join ${params.householdName} on Vellum as a ${roleLabel}.`,
      ``,
      `Accept your invitation here:`,
      params.inviteUrl,
      ``,
      `Or paste this invite code during onboarding:`,
      params.inviteToken,
      ``,
      `This invitation expires on ${expiresDisplay}.`,
    ].join("\n");

    const res = await sendResendEmail({
      from: getSystemFromEmail(),
      to: params.to,
      subject,
      html,
      text,
    });
    return { sent: res.sent, provider: "resend", error: res.error };
  }

  // Priority 2: Supabase Admin Auth invite email
  if (process.env.SUPABASE_SERVICE_ROLE_KEY && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    try {
      const admin = createServiceRoleClient();
      const redirectTo = `${params.appOrigin}/auth/callback?next=${encodeURIComponent(
        `/invite/${params.inviteToken}`
      )}`;
      const { error } = await admin.auth.admin.inviteUserByEmail(params.to, {
        redirectTo,
        data: {
          invited_household_name: params.householdName,
          invite_token: params.inviteToken,
        },
      });
      if (error) {
        const lower = error.message.toLowerCase();
        const friendly =
          lower.includes("already been registered") || lower.includes("already exists")
            ? "This person already has a Vellum account. Share the one-click invite link below, or ask them to sign in to see the invitation."
            : error.message;
        return { sent: false, provider: "supabase_admin", error: friendly };
      }
      return { sent: true, provider: "supabase_admin" };
    } catch (err) {
      return {
        sent: false,
        provider: "supabase_admin",
        error: err instanceof Error ? err.message : "Supabase invite email failed.",
      };
    }
  }

  return {
    sent: false,
    provider: null,
    error:
      "Automatic email sending is not configured yet. Add RESEND_API_KEY in Vercel to send invite emails automatically, or share the invite link directly.",
  };
}
