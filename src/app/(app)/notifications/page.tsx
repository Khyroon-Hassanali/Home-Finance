import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { NotificationsClient } from "@/components/notifications/notifications-client";

export default async function NotificationsPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");

  const supabase = await createServerSupabaseClient();

  try {
    await supabase.rpc("rpc_sync_household_reminders", {
      p_household_id: ctx.household.id,
    });
  } catch {
    // Non-blocking reminder sync
  }

  const [notifsRes, prefsRes] = await Promise.all([
    supabase
      .from("notifications")
      .select("id, category, title, body, action_url, is_read, created_at")
      .eq("household_id", ctx.household.id)
      .eq("user_id", ctx.user.id)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase
      .from("notification_preferences")
      .select("in_app_enabled, push_enabled, email_enabled, daily_reconciliation_reminder, weekly_summary")
      .eq("household_id", ctx.household.id)
      .eq("user_id", ctx.user.id)
      .maybeSingle(),
  ]);

  return (
    <NotificationsClient
      householdId={ctx.household.id}
      userId={ctx.user.id}
      notifications={(notifsRes.data ?? []).map((n) => ({
        id: n.id as string,
        category: n.category as string,
        title: n.title as string,
        body: n.body as string,
        action_url: (n.action_url as string | null) ?? null,
        is_read: Boolean(n.is_read),
        created_at: n.created_at as string,
      }))}
      prefs={{
        in_app_enabled: prefsRes.data?.in_app_enabled ?? true,
        push_enabled: prefsRes.data?.push_enabled ?? false,
        email_enabled: prefsRes.data?.email_enabled ?? false,
        daily_reconciliation_reminder: prefsRes.data?.daily_reconciliation_reminder ?? true,
        weekly_summary: prefsRes.data?.weekly_summary ?? true,
      }}
    />
  );
}
