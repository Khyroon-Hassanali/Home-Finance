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
      activeHouseholdId={ctx.household.id}
      households={ctx.households}
      baseCurrency={ctx.household.base_currency}
      countryCode={ctx.countryCode}
      userId={ctx.user.id}
      userName={ctx.user.fullName}
      userEmail={ctx.user.email}
      userAvatarUrl={ctx.user.avatarUrl ?? null}
      userRole={ctx.membership.role}
      unreadNotifications={count ?? 0}
      enabledModules={ctx.enabledModules}
      isSuperAdmin={ctx.isSuperAdmin}
      hiddenFeatures={ctx.hiddenFeatures}
      subscription={{
        planName: ctx.subscription.plan.name,
        effectiveStatus: ctx.subscription.effectiveStatus,
        trialDaysLeft: ctx.subscription.trialDaysLeft,
        daysLeft: ctx.subscription.daysLeft,
        isReadOnly: ctx.subscription.isReadOnly,
        isUnlimited:
          ctx.subscription.plan.code === "founder_unlimited" ||
          ctx.subscription.plan.max_members >= 999999,
      }}
      userSettings={ctx.userSettings}
    >
      {children}
    </AppShell>
  );
}
