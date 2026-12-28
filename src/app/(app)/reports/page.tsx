import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  REPORT_DEFINITIONS,
  generateHouseholdReport,
  type ReportKey,
} from "@/lib/reports/generator";
import { ReportsClient } from "@/components/reports/reports-client";

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ report?: string; from?: string; to?: string }>;
}) {
  const params = await searchParams;
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "reports")) redirect("/dashboard");

  const validKey = REPORT_DEFINITIONS.some((d) => d.key === params.report)
    ? (params.report as ReportKey)
    : "monthly_budget";

  const supabase = await createServerSupabaseClient();
  const result = await generateHouseholdReport(
    supabase,
    ctx.household.id,
    ctx.household.base_currency,
    validKey,
    { from: params.from, to: params.to }
  );

  return (
    <ReportsClient
      activeReport={result}
      from={params.from ?? ""}
      to={params.to ?? ""}
    />
  );
}
