import { redirect } from "next/navigation";
import { createServerSupabaseClient, isServerSupabaseConfigured } from "@/lib/supabase/server";
import { LandingPage } from "@/components/marketing/landing-page";
import { getVisitorLocaleData } from "@/lib/marketing/visitor-locale";
import { DEFAULT_PLANS, normalizePlanRow, type SubscriptionPlan } from "@/lib/saas/plans";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ home?: string }>;
}) {
  const params = await searchParams;
  const forceHome = params.home === "1";

  let plans: SubscriptionPlan[] = DEFAULT_PLANS;

  if (isServerSupabaseConfigured()) {
    const supabase = await createServerSupabaseClient();

    if (!forceHome) {
      const {
        data: { user },
      } = await supabase.auth.getUser();

      if (user) {
        const { data: membership } = await supabase
          .from("household_members")
          .select("household_id")
          .eq("user_id", user.id)
          .eq("status", "active")
          .limit(1)
          .maybeSingle();

        if (membership?.household_id) {
          redirect("/dashboard");
        }
        redirect("/onboarding");
      }
    }

    const { data: planRows } = await supabase
      .from("subscription_plans")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });

    if (planRows && planRows.length > 0) {
      plans = planRows.map((row) => normalizePlanRow(row as Record<string, unknown>));
    }
  }

  const sampleFolio = await getVisitorLocaleData();

  return <LandingPage plans={plans} sampleFolio={sampleFolio} />;
}
