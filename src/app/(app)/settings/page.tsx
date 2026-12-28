import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { canPerform, type HouseholdRole } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { SettingsClient } from "@/components/settings/settings-client";

export default async function SettingsPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [hhRes, membersRes, invRes] = await Promise.all([
    supabase
      .from("households")
      .select("id, name, base_currency, budget_start_day, expected_salary_day, shared_savings_approvals, daily_reconciliation_time")
      .eq("id", hid)
      .single(),
    supabase
      .from("household_members")
      .select("id, user_id, role, status, profiles(full_name, email)")
      .eq("household_id", hid)
      .order("joined_at", { ascending: true }),
    supabase
      .from("household_invitations")
      .select("id, email, role, token, expires_at, accepted_at")
      .eq("household_id", hid)
      .order("created_at", { ascending: false }),
  ]);

  const members = (membersRes.data ?? []).map((m) => {
    const p = (Array.isArray(m.profiles) ? m.profiles[0] : m.profiles) as
      | { full_name?: string; email?: string }
      | null;
    return {
      id: m.id as string,
      user_id: m.user_id as string,
      full_name: p?.full_name ?? "Member",
      email: p?.email ?? "",
      role: m.role as HouseholdRole,
      status: m.status as string,
    };
  });

  return (
    <SettingsClient
      household={{
        id: hhRes.data?.id ?? hid,
        name: hhRes.data?.name ?? ctx.household.name,
        base_currency: hhRes.data?.base_currency ?? ctx.household.base_currency,
        budget_start_day: Number(hhRes.data?.budget_start_day ?? 1),
        expected_salary_day: Number(hhRes.data?.expected_salary_day ?? 25),
        shared_savings_approvals: Number(hhRes.data?.shared_savings_approvals ?? 2),
        daily_reconciliation_time: (hhRes.data?.daily_reconciliation_time as string) ?? "20:00",
      }}
      currentUserId={ctx.user.id}
      canManageHousehold={canPerform(ctx.membership, "manage_household")}
      canManageMembers={canPerform(ctx.membership, "manage_members")}
      members={members}
      invitations={(invRes.data ?? []).map((i) => ({
        id: i.id as string,
        email: i.email as string,
        role: i.role as HouseholdRole,
        token: i.token as string,
        expires_at: i.expires_at as string,
        accepted_at: (i.accepted_at as string | null) ?? null,
      }))}
    />
  );
}
