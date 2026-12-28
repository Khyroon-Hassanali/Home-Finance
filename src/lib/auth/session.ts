import { redirect } from "next/navigation";
import { createServerSupabaseClient, isServerSupabaseConfigured } from "@/lib/supabase/server";
import type { Household, HouseholdMembership } from "@/lib/finance/types";

export interface AuthenticatedHouseholdContext {
  user: {
    id: string;
    email: string;
    fullName: string;
  };
  membership: HouseholdMembership;
  household: Household;
}

export async function getActiveHouseholdContext(): Promise<AuthenticatedHouseholdContext | null> {
  if (!isServerSupabaseConfigured()) {
    redirect("/login?setup=missing-env");
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: profile } = await supabase
    .from("profiles")
    .select("full_name, email")
    .eq("id", user.id)
    .maybeSingle();

  const { data: membershipRow } = await supabase
    .from("household_members")
    .select("id, household_id, user_id, role, status, permissions, households (*)")
    .eq("user_id", user.id)
    .eq("status", "active")
    .order("joined_at", { ascending: true })
    .limit(1)
    .maybeSingle();

  if (!membershipRow || !membershipRow.households) {
    return null;
  }

  const household = (
    Array.isArray(membershipRow.households)
      ? membershipRow.households[0]
      : membershipRow.households
  ) as Household;

  return {
    user: {
      id: user.id,
      email: user.email ?? profile?.email ?? "",
      fullName:
        profile?.full_name ??
        (user.user_metadata?.full_name as string | undefined) ??
        user.email?.split("@")[0] ??
        "Member",
    },
    membership: {
      id: membershipRow.id as string,
      household_id: membershipRow.household_id as string,
      user_id: membershipRow.user_id as string,
      role: membershipRow.role as HouseholdMembership["role"],
      status: membershipRow.status as HouseholdMembership["status"],
      permissions: (membershipRow.permissions ?? {}) as Record<string, boolean>,
      household,
    },
    household,
  };
}
