import { redirect } from "next/navigation";
import { format, subDays } from "date-fns";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  REPORT_DEFINITIONS,
  generateHouseholdReport,
  type ReportKey,
} from "@/lib/reports/generator";
import { getLiveFxRates, liveRatesToRecords } from "@/lib/finance/live-fx";
import {
  consolidateFiatBalances,
  convertAmount,
  isCryptoCurrency,
} from "@/lib/finance/money";
import {
  computeCashFlowForecast,
  computeFinancialHealthMetrics,
  normalizeBillMonthlyAmount,
  type BillFrequency,
} from "@/lib/finance/calculators";
import { ReportsClient } from "@/components/reports/reports-client";
import { WealthAndWrapped } from "@/components/reports/wealth-and-wrapped";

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
  const hid = ctx.household.id;
  const baseCcy = ctx.household.base_currency.toUpperCase();
  const since30 = subDays(new Date(), 30).toISOString();
  const since60 = subDays(new Date(), 60).toISOString();

  const [
    result,
    accountsRes,
    envelopesRes,
    savingsRes,
    assetsRes,
    debtsRes,
    billsRes,
    incRes,
    exp60Res,
    ratesRes,
    snapshotsRes,
  ] = await Promise.all([
    generateHouseholdReport(supabase, hid, baseCcy, validKey, {
      from: params.from,
      to: params.to,
    }),
    supabase
      .from("financial_accounts")
      .select("account_type, currency, is_cash_pool, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("is_archived", false),
    supabase
      .from("envelopes")
      .select("id, name, priority, currency, monthly_target, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("status", "active"),
    supabase
      .from("savings_accounts")
      .select("currency, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("status", "active"),
    supabase
      .from("household_assets")
      .select("quantity, current_unit_price, valuation_currency")
      .eq("household_id", hid),
    supabase
      .from("debts_and_ious")
      .select("direction, currency, current_balance, status")
      .eq("household_id", hid)
      .eq("status", "active"),
    supabase
      .from("recurring_bills")
      .select("currency, expected_amount, frequency")
      .eq("household_id", hid)
      .eq("status", "active"),
    supabase
      .from("ledger_transactions")
      .select("amount, currency")
      .eq("household_id", hid)
      .eq("tx_type", "income")
      .eq("status", "completed")
      .gte("occurred_at", since30),
    supabase
      .from("expenses")
      .select("amount, currency, envelope_id, category, merchant_name, occurred_at")
      .eq("household_id", hid)
      .gte("occurred_at", since60),
    supabase
      .from("exchange_rates")
      .select("base_currency, quote_currency, rate, effective_at")
      .eq("household_id", hid)
      .order("effective_at", { ascending: false }),
    supabase
      .from("net_worth_snapshots")
      .select("snapshot_month, net_worth, fiat_assets, envelope_assets, savings_assets, other_assets, crypto_assets, receivables, total_liabilities")
      .eq("household_id", hid)
      .order("snapshot_month", { ascending: true })
      .limit(24),
  ]);

  const savedRates = ratesRes.data ?? [];
  const liveFx = await getLiveFxRates(baseCcy, savedRates);
  const allRates = [...savedRates, ...liveRatesToRecords(baseCcy, liveFx.ratesToBase)];

  const extractBal = (rel: unknown): string => {
    if (!rel) return "0";
    if (Array.isArray(rel)) return String((rel[0] as { cached_balance?: string | number })?.cached_balance ?? "0");
    return String((rel as { cached_balance?: string | number })?.cached_balance ?? "0");
  };

  const toBase = (amt: number, ccy: string) => {
    if (ccy.toUpperCase() === baseCcy) return amt;
    const conv = convertAmount(String(amt), ccy, baseCcy, allRates);
    return conv ? conv.converted.toNumber() : 0;
  };

  const fiatAssets = consolidateFiatBalances(
    (accountsRes.data ?? [])
      .filter((a) => !isCryptoCurrency(a.currency) && a.account_type !== "crypto")
      .map((a) => ({ currency: a.currency, balance: extractBal(a.ledger_accounts) })),
    baseCcy,
    allRates
  ).baseTotal.toNumber();

  const envelopeAssets = consolidateFiatBalances(
    (envelopesRes.data ?? []).map((e) => ({ currency: e.currency, balance: extractBal(e.ledger_accounts) })),
    baseCcy,
    allRates
  ).baseTotal.toNumber();

  const savingsAssets = consolidateFiatBalances(
    (savingsRes.data ?? []).map((s) => ({ currency: s.currency, balance: extractBal(s.ledger_accounts) })),
    baseCcy,
    allRates
  ).baseTotal.toNumber();

  const otherAssets = (assetsRes.data ?? []).reduce(
    (sum, a) => sum + toBase(Number(a.quantity) * Number(a.current_unit_price), String(a.valuation_currency || baseCcy)),
    0
  );

  const totalReceivables = (debtsRes.data ?? [])
    .filter((d) => d.direction === "owed_to_us")
    .reduce((sum, d) => sum + toBase(Number(d.current_balance), String(d.currency)), 0);

  const totalLiabilities = (debtsRes.data ?? [])
    .filter((d) => d.direction === "owed_by_us")
    .reduce((sum, d) => sum + toBase(Number(d.current_balance), String(d.currency)), 0);

  const totalAssets = fiatAssets + envelopeAssets + savingsAssets + otherAssets + totalReceivables;
  const currentNetWorth = totalAssets - totalLiabilities;

  // Record/refresh current month's net worth snapshot cleanly
  const currentMonthKey = `${format(new Date(), "yyyy-MM")}-01`;
  await supabase
    .from("net_worth_snapshots")
    .upsert(
      {
        household_id: hid,
        snapshot_month: currentMonthKey,
        base_currency: baseCcy,
        fiat_assets: fiatAssets,
        envelope_assets: envelopeAssets,
        savings_assets: savingsAssets,
        other_assets: otherAssets,
        crypto_assets: 0,
        receivables: totalReceivables,
        total_liabilities: totalLiabilities,
        net_worth: currentNetWorth,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "household_id,snapshot_month" }
    )
    .then(() => undefined, () => undefined);

  const income30 = consolidateFiatBalances(
    (incRes.data ?? []).map((i) => ({ currency: i.currency, balance: String(i.amount) })),
    baseCcy,
    allRates
  ).baseTotal.toNumber();

  const envNameMap = new Map((envelopesRes.data ?? []).map((e) => [String(e.id), String(e.name)]));
  let spend30 = 0;
  let prevSpend = 0;
  const catTotals = new Map<string, number>();
  const merchTotals = new Map<string, number>();

  for (const exp of exp60Res.data ?? []) {
    const val = toBase(Number(exp.amount), String(exp.currency));
    if (String(exp.occurred_at) >= since30) {
      spend30 += val;
      const cat = (exp.envelope_id ? envNameMap.get(String(exp.envelope_id)) : null) || String(exp.category || "Direct Account");
      catTotals.set(cat, (catTotals.get(cat) ?? 0) + val);
      if (exp.merchant_name) {
        const mn = String(exp.merchant_name);
        merchTotals.set(mn, (merchTotals.get(mn) ?? 0) + val);
      }
    } else {
      prevSpend += val;
    }
  }

  const recurringBillsMonthly = (billsRes.data ?? []).reduce(
    (sum, b) => sum + toBase(normalizeBillMonthlyAmount(b.expected_amount, b.frequency as BillFrequency), String(b.currency)),
    0
  );

  const essentialMonthlyTarget = (envelopesRes.data ?? [])
    .filter((e) => e.priority === "essential" && String(e.currency).toUpperCase() === baseCcy)
    .reduce((sum, e) => sum + Number(e.monthly_target || 0), 0);

  const totalLiquidCash = fiatAssets + envelopeAssets + savingsAssets;
  const health = computeFinancialHealthMetrics({
    monthlyIncome: income30,
    monthlySpend: spend30,
    essentialMonthlyTarget,
    liquidSavings: savingsAssets,
    totalLiquidCash,
  });

  const forecast = computeCashFlowForecast({
    currentLiquidCash: totalLiquidCash,
    monthlyIncome: income30,
    monthlySpend: spend30,
    recurringBillsMonthly,
  });

  const topCategory = Array.from(catTotals.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "—";
  const topMerchant = Array.from(merchTotals.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "—";

  const historyMap = new Map<string, { month: string; netWorth: number; assets: number; liabilities: number }>();
  for (const s of snapshotsRes.data ?? []) {
    const m = String(s.snapshot_month).slice(0, 7);
    const a =
      Number(s.fiat_assets) +
      Number(s.envelope_assets) +
      Number(s.savings_assets) +
      Number(s.other_assets) +
      Number(s.receivables);
    historyMap.set(m, {
      month: m,
      netWorth: Number(s.net_worth),
      assets: a,
      liabilities: Number(s.total_liabilities),
    });
  }
  historyMap.set(currentMonthKey.slice(0, 7), {
    month: currentMonthKey.slice(0, 7),
    netWorth: currentNetWorth,
    assets: totalAssets,
    liabilities: totalLiabilities,
  });

  return (
    <div className="space-y-8">
      <WealthAndWrapped
        baseCurrency={baseCcy}
        currentNetWorth={currentNetWorth}
        totalAssets={totalAssets}
        totalLiabilities={totalLiabilities}
        totalReceivables={totalReceivables}
        projected30Days={forecast.projected30Days}
        projected90Days={forecast.projected90Days}
        netMonthlyCashFlow={forecast.netMonthlyCashFlow}
        history={Array.from(historyMap.values()).sort((a, b) => a.month.localeCompare(b.month))}
        wrapped={{
          monthLabel: format(new Date(), "MMMM yyyy"),
          income: income30,
          spend: spend30,
          prevSpend,
          savingsRatePct: health.savingsRatePct,
          emergencyRunwayMonths: health.emergencyRunwayMonths,
          ageOfMoneyDays: health.ageOfMoneyDays,
          topCategory,
          topMerchant,
        }}
      />
      <ReportsClient
        activeReport={result}
        from={params.from ?? ""}
        to={params.to ?? ""}
      />
    </div>
  );
}
