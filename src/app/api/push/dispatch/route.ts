import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient, createServiceRoleClient } from "@/lib/supabase/server";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import {
  isWebPushConfigured,
  sendWebPushAlert,
  type WebPushSubscriptionPayload,
} from "@/lib/notifications/push";

const dispatchSchema = z.object({
  householdId: z.string().uuid(),
});

export async function POST(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const rl = checkRateLimit(`push-dispatch:${user.id}`, {
      limit: 60,
      windowMs: 5 * 60_000,
    });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    const body = await request.json().catch(() => null);
    const parsed = dispatchSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Valid householdId is required." }, { status: 400 });
    }

    const { householdId } = parsed.data;
    const { data: isMember } = await supabase.rpc("is_household_member", {
      p_household_id: householdId,
    });
    if (!isMember) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    if (!isWebPushConfigured()) {
      return NextResponse.json({ ok: true, sent: 0, configured: false });
    }

    const hasServiceKey = Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
    const db = hasServiceKey ? createServiceRoleClient() : supabase;
    const sinceIso = new Date(Date.now() - 15 * 60_000).toISOString();

    let notifQuery = db
      .from("notifications")
      .select("id, user_id, title, body, action_url")
      .eq("household_id", householdId)
      .is("push_sent_at", null)
      .gte("created_at", sinceIso)
      .order("created_at", { ascending: false })
      .limit(20);

    // Without service_role key, strictly limit fallback dispatch to the caller's own notifications
    if (!hasServiceKey) {
      notifQuery = notifQuery.eq("user_id", user.id);
    }

    const { data: pendingRows } = await notifQuery;
    const rows = pendingRows ?? [];
    if (rows.length === 0) {
      return NextResponse.json({ ok: true, sent: 0, configured: true, crossMember: hasServiceKey });
    }

    const recipientIds = Array.from(new Set(rows.map((r) => String(r.user_id))));
    const { data: prefsRows } = await db
      .from("notification_preferences")
      .select("user_id, push_enabled, push_subscription")
      .eq("household_id", householdId)
      .in("user_id", recipientIds);

    const subByUser = new Map<string, WebPushSubscriptionPayload>();
    for (const p of prefsRows ?? []) {
      if (p.push_enabled && p.push_subscription) {
        subByUser.set(String(p.user_id), p.push_subscription as WebPushSubscriptionPayload);
      }
    }

    let sent = 0;
    const markSentIds: string[] = [];
    const expiredUsers = new Set<string>();

    for (const row of rows) {
      const uid = String(row.user_id);
      const sub = subByUser.get(uid);
      if (!sub || expiredUsers.has(uid)) continue;

      const pushRes = await sendWebPushAlert(sub, {
        title: String(row.title ?? "Vellum"),
        body: String(row.body ?? ""),
        url: String(row.action_url ?? "/notifications"),
        tag: `vellum-${String(row.id)}`,
      });

      if (pushRes.ok) {
        sent += 1;
        markSentIds.push(String(row.id));
      } else if (pushRes.expired) {
        expiredUsers.add(uid);
      }
    }

    const nowIso = new Date().toISOString();
    if (markSentIds.length > 0) {
      await db
        .from("notifications")
        .update({ push_sent_at: nowIso })
        .in("id", markSentIds);
    }

    for (const uid of expiredUsers) {
      await db
        .from("notification_preferences")
        .update({ push_enabled: false, push_subscription: null, updated_at: nowIso })
        .eq("household_id", householdId)
        .eq("user_id", uid);
    }

    return NextResponse.json({
      ok: true,
      sent,
      configured: true,
      crossMember: hasServiceKey,
      expiredCleared: expiredUsers.size,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to dispatch push notifications." },
      { status: 500 }
    );
  }
}
