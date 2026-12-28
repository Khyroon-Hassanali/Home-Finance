import { createServiceRoleClient } from "@/lib/supabase/server";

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

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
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
  const safeUrl = escapeHtml(params.inviteUrl);
  const safeToken = escapeHtml(params.inviteToken);
  const expiresDisplay = new Date(params.expiresAt).toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  const safeExpires = escapeHtml(expiresDisplay);

  const subject = `You're invited to join ${params.householdName} on Vellum`;

  // Priority 1: Resend (branded HTML + text email)
  if (process.env.RESEND_API_KEY) {
    const from = process.env.INVITE_FROM_EMAIL || "Vellum <onboarding@resend.dev>";
    const html = `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background-color:#FCFAF6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1E1713;">
    <table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:540px;margin:0 auto;background:#FFFFFF;border:1px solid #E8E0D5;border-radius:16px;overflow:hidden;">
      <tr>
        <td style="padding:28px 32px 16px 32px;border-bottom:1px solid #F0EAE1;">
          <p style="margin:0;font-size:20px;font-family:Georgia,serif;letter-spacing:0.06em;color:#1E1713;">VELLUM</p>
          <p style="margin:6px 0 0 0;font-size:12px;color:#7A6E65;text-transform:uppercase;letter-spacing:0.08em;">Household Invitation</p>
        </td>
      </tr>
      <tr>
        <td style="padding:28px 32px;">
          <h1 style="margin:0 0 12px 0;font-size:22px;line-height:1.3;font-weight:600;color:#1E1713;">
            Join ${safeHousehold}
          </h1>
          <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#4A4038;">
            <strong>${safeInviter}</strong> invited you to join <strong>${safeHousehold}</strong> on Vellum as a <strong>${safeRole}</strong>.
          </p>
          <p style="margin:0 0 24px 0;">
            <a href="${safeUrl}" style="display:inline-block;padding:13px 26px;background-color:#C8A878;color:#1E1713;text-decoration:none;font-weight:600;font-size:15px;border-radius:10px;">
              Accept Invitation &amp; Join
            </a>
          </p>
          <div style="padding:14px 16px;background-color:#FCFAF6;border:1px solid #E8E0D5;border-radius:10px;margin-bottom:20px;">
            <p style="margin:0 0 4px 0;font-size:11px;text-transform:uppercase;letter-spacing:0.06em;color:#7A6E65;">Or paste this invite code on onboarding</p>
            <p style="margin:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:13px;word-break:break-all;color:#1E1713;">${safeToken}</p>
          </div>
          <p style="margin:0;font-size:12px;line-height:1.5;color:#7A6E65;">
            Sign in or create an account using this invited email address. This invitation expires on ${safeExpires}.
          </p>
        </td>
      </tr>
    </table>
  </body>
</html>`;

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

    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from,
          to: [params.to],
          subject,
          html,
          text,
        }),
      });

      if (!res.ok) {
        const body = (await res.text().catch(() => "")).slice(0, 300);
        return {
          sent: false,
          provider: "resend",
          error: body || `Resend returned HTTP ${res.status}`,
        };
      }

      return { sent: true, provider: "resend" };
    } catch (err) {
      return {
        sent: false,
        provider: "resend",
        error: err instanceof Error ? err.message : "Failed to reach email provider.",
      };
    }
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
