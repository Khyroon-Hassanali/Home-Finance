import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { canPerform, type HouseholdRole } from "@/lib/auth/permissions";
import { sendHouseholdInviteEmail } from "@/lib/email/invitations";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

const resendInviteSchema = z.object({
  householdId: z.string().uuid(),
  invitationId: z.string().uuid(),
});

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = checkRateLimit(`invitations-resend:${user.id}`, {
    limit: 10,
    windowMs: 10 * 60_000,
  });
  if (!rl.allowed) {
    return rateLimitResponse(rl.retryAfterSeconds);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = resendInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 }
    );
  }

  const { householdId, invitationId } = parsed.data;

  const { data: membership } = await supabase
    .from("household_members")
    .select("role, status, permissions")
    .eq("household_id", householdId)
    .eq("user_id", user.id)
    .eq("status", "active")
    .maybeSingle();

  if (
    !membership ||
    !canPerform(
      {
        role: membership.role as HouseholdRole,
        status: membership.status as "active" | "invited" | "suspended",
        permissions: (membership.permissions as Record<string, boolean> | null) ?? {},
      },
      "manage_members"
    )
  ) {
    return NextResponse.json(
      { error: "You do not have permission to resend invitations." },
      { status: 403 }
    );
  }

  const { data: invitation } = await supabase
    .from("household_invitations")
    .select("id, email, role, token, expires_at, accepted_at")
    .eq("id", invitationId)
    .eq("household_id", householdId)
    .is("accepted_at", null)
    .maybeSingle();

  if (!invitation) {
    return NextResponse.json({ error: "Pending invitation not found." }, { status: 404 });
  }

  if (new Date(invitation.expires_at).getTime() <= Date.now()) {
    return NextResponse.json(
      { error: "This invitation has expired. Revoke it and send a new one." },
      { status: 400 }
    );
  }

  const [hhRes, profileRes] = await Promise.all([
    supabase.from("households").select("name").eq("id", householdId).maybeSingle(),
    supabase.from("profiles").select("full_name").eq("id", user.id).maybeSingle(),
  ]);

  const householdName = hhRes.data?.name ?? "your household";
  const inviterName = profileRes.data?.full_name?.trim() || user.email || "A household member";
  const appOrigin = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(
    /\/+$/,
    ""
  );
  const inviteUrl = `${appOrigin}/invite/${invitation.token}`;

  const emailResult = await sendHouseholdInviteEmail({
    to: invitation.email,
    householdName,
    inviterName,
    role: invitation.role,
    inviteUrl,
    inviteToken: invitation.token,
    expiresAt: invitation.expires_at,
    appOrigin,
  });

  return NextResponse.json({
    ok: true,
    inviteUrl,
    emailSent: emailResult.sent,
    emailProvider: emailResult.provider,
    emailError: emailResult.error ?? null,
  });
}
