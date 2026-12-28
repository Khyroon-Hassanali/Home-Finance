import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sendHouseholdInviteEmail } from "@/lib/email/invitations";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

const createInviteSchema = z.object({
  householdId: z.string().uuid(),
  email: z.string().trim().email("Enter a valid email address").transform((s) => s.toLowerCase()),
  role: z.enum(["approver", "member", "viewer"]).default("member"),
});

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const rl = checkRateLimit(`invitations:${user.id}`, {
    limit: 15,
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

  const parsed = createInviteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid invitation details." },
      { status: 400 }
    );
  }

  const { householdId, email, role } = parsed.data;

  // Insert via user-scoped client so RLS (manage_members) and member-limit triggers are strictly enforced.
  const { data: invitation, error: insertError } = await supabase
    .from("household_invitations")
    .insert({
      household_id: householdId,
      email,
      role,
      invited_by: user.id,
    })
    .select("id, email, role, token, expires_at, accepted_at")
    .single();

  if (insertError || !invitation) {
    const msg = insertError?.message ?? "Failed to create invitation.";
    const status = msg.toLowerCase().includes("row-level security") ? 403 : 400;
    return NextResponse.json({ error: msg }, { status });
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
    invitation,
    inviteUrl,
    emailSent: emailResult.sent,
    emailProvider: emailResult.provider,
    emailError: emailResult.error ?? null,
  });
}
