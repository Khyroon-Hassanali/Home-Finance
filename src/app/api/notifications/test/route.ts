import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import {
  isWebPushConfigured,
  sendWebPushAlert,
  type WebPushSubscriptionPayload,
} from "@/lib/notifications/push";

const testSchema = z.object({
  householdId: z.string().uuid(),
});

export async function POST(request: NextRequest) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const rl = checkRateLimit(`notif-test:${user.id}`, { limit: 10, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    const body = await request.json().catch(() => null);
    const parsed = testSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Valid householdId is required." }, { status: 400 });
    }

    const { householdId } = parsed.data;

    const { data: member } = await supabase
      .from("household_members")
      .select("id")
      .eq("household_id", householdId)
      .eq("user_id", user.id)
      .eq("status", "active")
      .maybeSingle();

    if (!member) {
      return NextResponse.json({ error: "Unauthorized household access." }, { status: 403 });
    }

    const title = "Vellum notifications are active";
    const messageBody =
      "Real-time alerts are enabled for approvals, upcoming bills, cash custody, and automated bank charges.";

    const { error: insertErr } = await supabase.from("notifications").insert({
      household_id: householdId,
      user_id: user.id,
      category: "system",
      title,
      body: messageBody,
      action_url: "/notifications",
    });

    if (insertErr) {
      return NextResponse.json({ error: insertErr.message }, { status: 500 });
    }

    const { data: prefs } = await supabase
      .from("notification_preferences")
      .select("push_enabled, push_subscription")
      .eq("household_id", householdId)
      .eq("user_id", user.id)
      .maybeSingle();

    let pushSent = false;
    let pushError: string | undefined;

    if (prefs?.push_enabled && prefs.push_subscription && isWebPushConfigured()) {
      const pushRes = await sendWebPushAlert(
        prefs.push_subscription as WebPushSubscriptionPayload,
        { title, body: messageBody, url: "/notifications" }
      );
      pushSent = pushRes.ok;
      pushError = pushRes.error;
    }

    return NextResponse.json({
      ok: true,
      inAppCreated: true,
      pushSent,
      pushError,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to send test notification." },
      { status: 500 }
    );
  }
}
