import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/app-shell";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export default async function AuthenticatedAppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) {
    redirect("/onboarding");
  }

  const supabase = await createServerSupabaseClient();
  const { count } = await supabase
    .from("notifications")
    .select("*", { count: "exact", head: true })
    .eq("household_id", ctx.household.id)
    .eq("user_id", ctx.user.id)
    .eq("is_read", false);

  return (
    <AppShell
      householdName={ctx.household.name}
      baseCurrency={ctx.household.base_currency}
      userName={ctx.user.fullName}
      userEmail={ctx.user.email}
      userRole={ctx.membership.role}
      unreadNotifications={count ?? 0}
    >
      {children}
    </AppShell>
  );
}
