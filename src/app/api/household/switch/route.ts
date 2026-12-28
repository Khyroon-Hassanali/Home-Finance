import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { ACTIVE_HOUSEHOLD_COOKIE } from "@/lib/auth/session";

const switchSchema = z.object({
  householdId: z.string().uuid(),
});

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = switchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid household ID." }, { status: 400 });
    }

    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const { data: membership } = await supabase
      .from("household_members")
      .select("household_id")
      .eq("user_id", user.id)
      .eq("household_id", parsed.data.householdId)
      .eq("status", "active")
      .maybeSingle();

    if (!membership?.household_id) {
      return NextResponse.json(
        { error: "You are not an active member of that household." },
        { status: 403 }
      );
    }

    const res = NextResponse.json({ ok: true, householdId: parsed.data.householdId });
    res.cookies.set(ACTIVE_HOUSEHOLD_COOKIE, parsed.data.householdId, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to switch household." },
      { status: 500 }
    );
  }
}
