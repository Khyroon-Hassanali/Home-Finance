import Link from "next/link";
import { redirect } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Circle,
  Coins,
  HandCoins,
  Landmark,
  PiggyBank,
  Receipt,
  Sparkles,
  Wallet,
} from "lucide-react";
import { subDays, format as formatDate } from "date-fns";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DashboardCharts } from "@/components/dashboard/dashboard-charts";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getHouseholdMemberNames } from "@/lib/household/members";
import { getLiveFxRates, liveRatesToRecords } from "@/lib/finance/live-fx";
import { consolidateFiatBalances, convertAmount, formatMoney, isCryptoCurrency } from "@/lib/finance/money";
import { calculateScheduledFunding, computeFinancialHealthMetrics } from "@/lib/finance/calculators";
import type { PaymentInterval } from "@/lib/finance/types";
import { formatDateTime, formatShortDate } from "@/lib/utils";

export default async function DashboardPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;
  const baseCcy = ctx.household.base_currency;
  const monthWindowStartIso = subDays(new Date(), 31).toISOString();
  const monthFromStr = formatDate(subDays(new Date(), 29), "yyyy-MM-dd");
  const todayStr = formatDate(new Date(), "yyyy-MM-dd");
  const weekStartIso = subDays(new Date(), 7).toISOString();

  const [
    accountsRes,
    ratesRes,
    envelopesRes,
    schedRes,
    savingsRes,
    custodyRes,
    memberNameMap,
    expensesRes,
    txRes,
    pendingWithdrawalsRes,
    pendingReimbRes,
    pendingTransfersRes,
    pendingMoneyReqRes,
    openMissionsRes,
    openDiscRes,
    income30Res,
  ] = await Promise.all([
    supabase
      .from("financial_accounts")
      .select("id, name, account_type, currency, is_cash_pool, custodian_user_id, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("is_archived", false),
    supabase
      .from("exchange_rates")
      .select("base_currency, quote_currency, rate, effective_at")
      .eq("household_id", hid)
      .order("effective_at", { ascending: false }),
    supabase
      .from("envelopes")
      .select("id, name, color, priority, currency, monthly_target, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("status", "active"),
    supabase
      .from("envelope_funding_schedules")
      .select("*")
      .eq("household_id", hid),
    supabase
      .from("savings_accounts")
      .select("id, name, currency, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("status", "active"),
    supabase
      .from("ledger_accounts")
      .select("owner_user_id, currency, cached_balance")
      .eq("household_id", hid)
      .eq("kind", "custody"),
    getHouseholdMemberNames(supabase, hid, ctx.user),
    supabase
      .from("expenses")
      .select("amount, currency, envelope_id, category, merchant_name, occurred_at")
      .eq("household_id", hid)
      .gte("occurred_at", monthWindowStartIso),
    supabase
      .from("ledger_transactions")
      .select("id, tx_type, amount, currency, description, initiated_by, occurred_at, status")
      .eq("household_id", hid)
      .order("occurred_at", { ascending: false })
      .limit(8),
    supabase
      .from("savings_withdrawal_requests")
      .select("id", { count: "exact", head: true })
      .eq("household_id", hid)
      .eq("status", "pending_approval"),
    supabase
      .from("reimbursements")
      .select("id, amount, currency")
      .eq("household_id", hid)
      .in("status", ["pending", "awaiting_cash_transfer", "awaiting_confirmation"]),
    supabase
      .from("cash_transfers")
      .select("id", { count: "exact", head: true })
      .eq("household_id", hid)
      .eq("status", "pending"),
    supabase
      .from("money_requests")
      .select("id", { count: "exact", head: true })
      .eq("household_id", hid)
      .in("status", ["requested", "approved", "sent"]),
    supabase
      .from("spending_missions")
      .select("id", { count: "exact", head: true })
      .eq("household_id", hid)
      .in("status", ["open", "partially_settled", "discrepancy"]),
    supabase
      .from("financial_discrepancies")
      .select("id", { count: "exact", head: true })
      .eq("household_id", hid)
      .eq("status", "open"),
    supabase
      .from("ledger_transactions")
      .select("amount, currency")
      .eq("household_id", hid)
      .eq("tx_type", "income")
      .eq("status", "completed")
      .gte("occurred_at", monthWindowStartIso),
  ]);

  const extractBal = (rel: unknown): string => {
    if (!rel) return "0";
    if (Array.isArray(rel)) return String((rel[0] as { cached_balance?: string | number })?.cached_balance ?? "0");
    return String((rel as { cached_balance?: string | number })?.cached_balance ?? "0");
  };

  const accounts = accountsRes.data ?? [];
  const savedRates = ratesRes.data ?? [];
  const liveFx = await getLiveFxRates(baseCcy, savedRates);
  const rates = [...savedRates, ...liveRatesToRecords(baseCcy, liveFx.ratesToBase)];
  const envelopes = envelopesRes.data ?? [];
  const expenses = expensesRes.data ?? [];

  const bankAndCashSummary = consolidateFiatBalances(
    accounts
      .filter((a) => !a.is_cash_pool && !isCryptoCurrency(a.currency) && a.account_type !== "crypto")
      .map((a) => ({ currency: a.currency, balance: extractBal(a.ledger_accounts) })),
    baseCcy,
    rates
  );
  const poolSummary = consolidateFiatBalances(
    accounts
      .filter((a) => a.is_cash_pool)
      .map((a) => ({ currency: a.currency, balance: extractBal(a.ledger_accounts) })),
    baseCcy,
    rates
  );
  const cryptoSummary = consolidateFiatBalances(
    accounts
      .filter((a) => isCryptoCurrency(a.currency) || a.account_type === "crypto")
      .map((a) => ({ currency: a.currency, balance: extractBal(a.ledger_accounts) })),
    baseCcy,
    rates
  );
  const envelopeSummary = consolidateFiatBalances(
    envelopes.map((e) => ({ currency: e.currency, balance: extractBal(e.ledger_accounts) })),
    baseCcy,
    rates
  );
  const savingsSummary = consolidateFiatBalances(
    (savingsRes.data ?? []).map((s) => ({ currency: s.currency, balance: extractBal(s.ledger_accounts) })),
    baseCcy,
    rates
  );
  const custodySummary = consolidateFiatBalances(
    (custodyRes.data ?? []).map((c) => ({ currency: c.currency, balance: String(c.cached_balance) })),
    baseCcy,
    rates
  );
  const reimbSummary = consolidateFiatBalances(
    (pendingReimbRes.data ?? []).map((r) => ({ currency: r.currency, balance: String(r.amount) })),
    baseCcy,
    rates
  );

  const missingRates = Array.from(
    new Set([
      ...bankAndCashSummary.unconvertedCurrencies,
      ...envelopeSummary.unconvertedCurrencies,
      ...savingsSummary.unconvertedCurrencies,
      ...custodySummary.unconvertedCurrencies,
    ])
  );

  // Weekly & Monthly spending (base currency)
  const monthlySpend = consolidateFiatBalances(
    expenses.map((e) => ({ currency: e.currency, balance: String(e.amount) })),
    baseCcy,
    rates
  ).baseTotal;
  const weeklySpend = consolidateFiatBalances(
    expenses
      .filter((e) => e.occurred_at >= weekStartIso)
      .map((e) => ({ currency: e.currency, balance: String(e.amount) })),
    baseCcy,
    rates
  ).baseTotal;

  // Chart data
  const envById = new Map(envelopes.map((e) => [e.id as string, e]));
  const envelopeChartData = envelopes
    .filter((e) => e.currency === baseCcy)
    .slice(0, 12)
    .map((e) => ({
      id: String(e.id),
      name: String(e.name).slice(0, 16),
      balance: Number(extractBal(e.ledger_accounts)),
      target: Number(e.monthly_target),
    }));

  const recentExpensesForCharts = expenses.map((exp) => {
    const conv = convertAmount(String(exp.amount), exp.currency as string, baseCcy, rates);
    const val = conv ? conv.converted.toNumber() : 0;
    const env = exp.envelope_id ? envById.get(exp.envelope_id as string) : undefined;
    return {
      occurredAt: String(exp.occurred_at),
      envelopeId: exp.envelope_id ? String(exp.envelope_id) : null,
      envelopeName: env
        ? String(env.name)
        : (exp.category as string | null) || "Direct Account",
      envelopeColor: env ? String(env.color || "#0f766e") : "#64748b",
      amountBase: val,
    };
  });

  const merchantTotals = new Map<string, number>();
  for (const exp of expenses) {
    const conv = convertAmount(String(exp.amount), exp.currency as string, baseCcy, rates);
    const val = conv ? conv.converted.toNumber() : 0;
    if (exp.merchant_name) {
      merchantTotals.set(
        exp.merchant_name as string,
        (merchantTotals.get(exp.merchant_name as string) ?? 0) + val
      );
    }
  }
  const topMerchants = Array.from(merchantTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5);

  // Upcoming scheduled payments
  const upcomingPayments = (schedRes.data ?? [])
    .map((s) => {
      const env = envById.get(s.envelope_id as string);
      if (!env) return null;
      const bal = extractBal(env.ledger_accounts);
      const calc = calculateScheduledFunding({
        targetAmount: String(s.target_payment_amount),
        currentBalance: bal,
        currency: env.currency as string,
        interval: s.payment_interval as PaymentInterval,
        customIntervalMonths: (s.custom_interval_months as number | null) ?? null,
        fundingStartDate: s.funding_start_date as string,
        nextPaymentDate: s.next_payment_date as string,
        configuredMonthlyContribution: String(s.monthly_contribution),
      });
      return {
        id: s.id as string,
        envelopeId: env.id as string,
        name: env.name as string,
        currency: env.currency as string,
        dueDate: s.next_payment_date as string,
        target: calc.targetAmount.toNumber(),
        balance: calc.currentBalance.toNumber(),
        expected: calc.expectedByToday.toNumber(),
        gap: calc.fundingShortfall.toNumber(),
        daysRemaining: calc.daysRemaining,
        status: calc.status,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.daysRemaining - b.daysRemaining)
    .slice(0, 5);

  const monthlyIncome = consolidateFiatBalances(
    (income30Res.data ?? []).map((i) => ({ currency: i.currency, balance: String(i.amount) })),
    baseCcy,
    rates
  ).baseTotal;

  const essentialMonthlyTarget = envelopes
    .filter((e) => e.priority === "essential" && e.currency === baseCcy)
    .reduce((sum, e) => sum + Number(e.monthly_target || 0), 0);

  const healthMetrics = computeFinancialHealthMetrics({
    monthlyIncome: monthlyIncome.toNumber(),
    monthlySpend: monthlySpend.toNumber(),
    essentialMonthlyTarget,
    liquidSavings: savingsSummary.baseTotal.toNumber(),
    totalLiquidCash:
      bankAndCashSummary.baseTotal.toNumber() +
      poolSummary.baseTotal.toNumber() +
      envelopeSummary.baseTotal.toNumber() +
      savingsSummary.baseTotal.toNumber(),
  });

  const recentTxs = txRes.data ?? [];

  const nonPoolAccountsCount = accounts.filter((a) => !a.is_cash_pool).length;
  const setupMilestones = [
    {
      label: "Add your first financial account",
      hint: "Bank, cash in hand, or mobile money",
      href: "/accounts",
      done: nonPoolAccountsCount > 0,
    },
    {
      label: "Create at least 3 envelopes or budgets",
      hint: `${envelopes.length} of 3 created`,
      href: "/envelopes",
      done: envelopes.length >= 3,
    },
    {
      label: "Record your first income or expense",
      hint: "Populate your live household ledger",
      href: "/expenses",
      done: recentTxs.length > 0,
    },
    {
      label: "Invite a household member",
      hint: "Collaborate with spouse or family",
      href: "/settings?tab=users",
      done: Object.keys(memberNameMap).length >= 2,
    },
  ];
  const setupDoneCount = setupMilestones.filter((m) => m.done).length;
  const showSetupChecklist = setupDoneCount < setupMilestones.length;

  const cryptoEntries = Object.entries(cryptoSummary.cryptoByCurrency);
  const showCryptoCard =
    !(!ctx.isSuperAdmin && ctx.hiddenFeatures.hide_crypto) &&
    cryptoEntries.length > 0;
  const topCardCount =
    1 +
    (ctx.enabledModules.envelopes ? 1 : 0) +
    (ctx.enabledModules.envelopes || ctx.enabledModules.budgets ? 1 : 0) +
    (ctx.enabledModules.savings_approvals ? 1 : 0) +
    (showCryptoCard ? 1 : 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
        <div>
          <h1
            className="font-serif text-2xl sm:text-3xl font-normal tracking-tight"
            style={{ fontFamily: 'Georgia, Garamond, "Times New Roman", serif' }}
          >
            Household Overview
          </h1>
          <p className="text-sm text-muted-foreground">
            Consolidated in {baseCcy} · Original currencies and crypto holdings remain segregated.
          </p>
        </div>
        <Button
          asChild
          className="w-full md:w-auto min-h-[44px] bg-[#A4854D] text-[#141517] font-semibold hover:bg-[#937541] shadow-sm"
        >
          <Link href="/expenses">
            <Receipt className="h-4 w-4" />
            Record Expense
          </Link>
        </Button>
      </div>

      {showSetupChecklist ? (
        <Card className="border-primary/30 bg-accent/25">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <CardTitle className="text-base flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-primary" />
                  Getting Started with Vellum
                </CardTitle>
                <CardDescription>
                  Complete these 4 quick steps to launch your household ledger.
                </CardDescription>
              </div>
              <Badge variant="outline" className="tabular-nums font-semibold">
                {setupDoneCount} / {setupMilestones.length} complete
              </Badge>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-secondary">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${(setupDoneCount / setupMilestones.length) * 100}%` }}
              />
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {setupMilestones.map((m) => (
              <Link
                key={m.label}
                href={m.href}
                className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2.5 text-sm transition-colors hover:border-primary/50 hover:bg-secondary/40"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  {m.done ? (
                    <CheckCircle2 className="h-4 w-4 text-primary shrink-0" />
                  ) : (
                    <Circle className="h-4 w-4 text-muted-foreground shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p
                      className={
                        m.done
                          ? "font-medium line-through text-muted-foreground truncate"
                          : "font-medium truncate"
                      }
                    >
                      {m.label}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">{m.hint}</p>
                  </div>
                </div>
                {!m.done ? <ArrowRight className="h-3.5 w-3.5 text-muted-foreground shrink-0" /> : null}
              </Link>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {missingRates.length > 0 ? (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Missing exchange rates</AlertTitle>
          <AlertDescription>
            Balances in <strong>{missingRates.join(", ")}</strong> are excluded from {baseCcy} totals until you add an exchange rate in{" "}
            <Link href="/accounts" className="underline font-medium">Accounts &amp; FX Rates</Link>.
          </AlertDescription>
        </Alert>
      ) : null}

      {/* Section A: Financial Overview (every card clicks through to its section) */}
      <div
        className={`grid grid-cols-1 gap-3 md:gap-5 sm:grid-cols-2 lg:grid-cols-3 ${
          topCardCount >= 5 ? "xl:grid-cols-5" : "xl:grid-cols-4"
        }`}
      >
        <Link href="/accounts" className="block group">
          <Card className="h-full dark:bg-[#1A1B1E] dark:border-[#2A2824] transition-all group-hover:border-primary/50 group-hover:shadow-md">
            <CardHeader className="px-4 pt-4 pb-2 md:px-6 md:pt-6 md:pb-2.5">
              <CardDescription className="flex items-center gap-1.5">
                <Landmark className="h-4 w-4 text-primary" />
                Bank &amp; Physical Accounts
              </CardDescription>
              <CardTitle className="text-2xl font-bold tabular-nums">
                {formatMoney(bankAndCashSummary.baseTotal, baseCcy)}
              </CardTitle>
            </CardHeader>
            <CardContent className="px-4 pb-4 md:px-6 md:pb-6 text-xs text-muted-foreground tabular-nums">
              {Object.entries(bankAndCashSummary.byCurrency).map(([c, v]) => formatMoney(v, c)).join(" · ") || "No accounts yet"}
            </CardContent>
          </Card>
        </Link>

        {ctx.enabledModules.envelopes ? (
          <Link href="/envelopes" className="block group">
            <Card className="h-full dark:bg-[#1A1B1E] dark:border-[#2A2824] transition-all group-hover:border-primary/50 group-hover:shadow-md">
              <CardHeader className="px-4 pt-4 pb-2 md:px-6 md:pt-6 md:pb-2.5">
                <CardDescription className="flex items-center gap-1.5">
                  <Coins className="h-4 w-4 text-info" />
                  Monthly Cash Pool
                </CardDescription>
                <CardTitle className="text-2xl font-bold tabular-nums">
                  {formatMoney(poolSummary.baseTotal, baseCcy)}
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-4 md:px-6 md:pb-6 text-xs text-muted-foreground">
                Available for envelope allocation
              </CardContent>
            </Card>
          </Link>
        ) : null}

        {ctx.enabledModules.envelopes || ctx.enabledModules.budgets ? (
          <Link href="/envelopes" className="block group">
            <Card className="h-full dark:bg-[#1A1B1E] dark:border-[#2A2824] transition-all group-hover:border-primary/50 group-hover:shadow-md">
              <CardHeader className="px-4 pt-4 pb-2 md:px-6 md:pt-6 md:pb-2.5">
                <CardDescription className="flex items-center gap-1.5">
                  <Wallet className="h-4 w-4 text-success" />
                  {ctx.enabledModules.envelopes && ctx.enabledModules.budgets
                    ? "Envelopes & Budgets"
                    : ctx.enabledModules.envelopes
                      ? "Total Envelopes"
                      : "Total Budgets"}
                </CardDescription>
                <CardTitle className="text-2xl font-bold tabular-nums">
                  {formatMoney(envelopeSummary.baseTotal, baseCcy)}
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-4 md:px-6 md:pb-6 text-xs text-muted-foreground tabular-nums">
                {envelopes.length} active
                {ctx.enabledModules.cash_custody
                  ? ` · Custody held: ${formatMoney(custodySummary.baseTotal, baseCcy)}`
                  : ""}
              </CardContent>
            </Card>
          </Link>
        ) : null}

        {ctx.enabledModules.savings_approvals ? (
          <Link href="/savings" className="block group">
            <Card className="h-full dark:bg-[#1A1B1E] dark:border-[#2A2824] transition-all group-hover:border-primary/50 group-hover:shadow-md">
              <CardHeader className="px-4 pt-4 pb-2 md:px-6 md:pt-6 md:pb-2.5">
                <CardDescription className="flex items-center gap-1.5">
                  <PiggyBank className="h-4 w-4 text-warning" />
                  Total Savings
                </CardDescription>
                <CardTitle className="text-2xl font-bold tabular-nums">
                  {formatMoney(savingsSummary.baseTotal, baseCcy)}
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-4 md:px-6 md:pb-6 text-xs text-muted-foreground tabular-nums">
                Spent 7d: {formatMoney(weeklySpend, baseCcy)} · 30d: {formatMoney(monthlySpend, baseCcy)}
              </CardContent>
            </Card>
          </Link>
        ) : null}

        {showCryptoCard ? (
          <Link href="/savings" className="block group">
            <Card className="h-full dark:bg-[#1A1B1E] dark:border-[#2A2824] transition-all group-hover:border-primary/50 group-hover:shadow-md">
              <CardHeader className="px-4 pt-4 pb-2 md:px-6 md:pt-6 md:pb-2.5">
                <CardDescription className="flex items-center gap-1.5">
                  <Coins className="h-4 w-4 text-[#A4854D]" />
                  Crypto Holdings
                </CardDescription>
                <CardTitle className="text-2xl font-bold tabular-nums">
                  {formatMoney(cryptoEntries[0]![1], cryptoEntries[0]![0])}
                </CardTitle>
              </CardHeader>
              <CardContent className="px-4 pb-4 md:px-6 md:pb-6 text-xs text-muted-foreground tabular-nums">
                {cryptoEntries.length > 1
                  ? `${cryptoEntries
                      .slice(1)
                      .map(([c, v]) => formatMoney(v, c))
                      .join(" · ")} · Segregated`
                  : "Segregated from fiat"}
              </CardContent>
            </Card>
          </Link>
        ) : null}
      </div>

      {/* Sections B & E: Full-Width Swipeable Chart Stack */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-5">
        <Link
          href="/reports"
          className="rounded-xl border border-border bg-card dark:bg-[#1A1B1E] dark:border-[#2A2824] px-4 py-3.5 md:px-5 md:py-4 hover:border-primary/50 transition-colors"
        >
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Savings Rate (30d)</p>
          <p className={`mt-1.5 text-xl font-bold tabular-nums ${healthMetrics.savingsRatePct >= 20 ? "text-success" : "text-foreground"}`}>
            {healthMetrics.savingsRatePct}%
          </p>
        </Link>
        <Link
          href="/reports"
          className="rounded-xl border border-border bg-card dark:bg-[#1A1B1E] dark:border-[#2A2824] px-4 py-3.5 md:px-5 md:py-4 hover:border-primary/50 transition-colors"
        >
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Emergency Runway</p>
          <p className="mt-1.5 text-xl font-bold tabular-nums">{healthMetrics.emergencyRunwayMonths} mo</p>
        </Link>
        <Link
          href="/reports"
          className="col-span-2 md:col-span-1 rounded-xl border border-border bg-card dark:bg-[#1A1B1E] dark:border-[#2A2824] px-4 py-3.5 md:px-5 md:py-4 hover:border-primary/50 transition-colors"
        >
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Age of Money</p>
          <p className="mt-1.5 text-xl font-bold tabular-nums">{healthMetrics.ageOfMoneyDays} days</p>
        </Link>
      </div>

      <DashboardCharts
        envelopeData={envelopeChartData}
        recentExpenses={recentExpensesForCharts}
        baseCurrency={baseCcy}
      />

      {/* Sections C, D, F, G */}
      <div className="grid grid-cols-1 gap-3 md:gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2 dark:bg-[#1A1B1E] dark:border-[#2A2824]">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <CalendarClock className="h-4 w-4 text-primary" />
                Upcoming Scheduled Payments
              </CardTitle>
              <CardDescription>Funding status and shortfalls</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/envelopes">Envelopes <ArrowRight className="h-4 w-4" /></Link>
            </Button>
          </CardHeader>
          <CardContent>
            {upcomingPayments.length === 0 ? (
              <p className="text-sm text-muted-foreground py-4 text-center">
                No scheduled funding envelopes yet.
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Payment</TableHead>
                    <TableHead>Due</TableHead>
                    <TableHead className="text-right">Balance / Target</TableHead>
                    <TableHead className="text-right">Shortfall</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {upcomingPayments.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell>
                        <Link href={`/envelopes/${p.envelopeId}`} className="font-medium hover:text-primary hover:underline">
                          {p.name}
                        </Link>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatShortDate(p.dueDate)} ({p.daysRemaining}d)
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs">
                        {formatMoney(p.balance, p.currency)} / {formatMoney(p.target, p.currency)}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge variant={p.gap > 0 ? "warning" : "success"} className="tabular-nums">
                          {p.gap > 0 ? formatMoney(p.gap, p.currency) : "On track"}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>

        <Card className="dark:bg-[#1A1B1E] dark:border-[#2A2824]">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HandCoins className="h-4 w-4 text-primary" />
              Pending Actions &amp; Accountability
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-2.5 text-sm">
            <Link href="/savings" className="flex min-h-[44px] md:min-h-0 items-center justify-between rounded-lg bg-secondary/60 px-3 py-2.5 md:py-2 hover:bg-secondary">
              <span>Savings approvals</span>
              <Badge variant={pendingWithdrawalsRes.count ? "warning" : "secondary"} className="tabular-nums">
                {pendingWithdrawalsRes.count ?? 0}
              </Badge>
            </Link>
            <Link href="/custody" className="flex min-h-[44px] md:min-h-0 items-center justify-between rounded-lg bg-secondary/60 px-3 py-2.5 md:py-2 hover:bg-secondary">
              <span>Pending reimbursements</span>
              <Badge variant={pendingReimbRes.data?.length ? "warning" : "secondary"} className="tabular-nums">
                {pendingReimbRes.data?.length ?? 0} ({formatMoney(reimbSummary.baseTotal, baseCcy)})
              </Badge>
            </Link>
            <Link href="/custody" className="flex min-h-[44px] md:min-h-0 items-center justify-between rounded-lg bg-secondary/60 px-3 py-2.5 md:py-2 hover:bg-secondary">
              <span>Cash transfers awaiting receipt</span>
              <Badge variant={pendingTransfersRes.count ? "info" : "secondary"}>
                {pendingTransfersRes.count ?? 0}
              </Badge>
            </Link>
            <Link href="/custody" className="flex min-h-[44px] md:min-h-0 items-center justify-between rounded-lg bg-secondary/60 px-3 py-2.5 md:py-2 hover:bg-secondary">
              <span>Open spending missions</span>
              <Badge variant={openMissionsRes.count ? "info" : "secondary"}>
                {openMissionsRes.count ?? 0}
              </Badge>
            </Link>
            <Link href="/requests" className="flex min-h-[44px] md:min-h-0 items-center justify-between rounded-lg bg-secondary/60 px-3 py-2.5 md:py-2 hover:bg-secondary">
              <span>Active money requests</span>
              <Badge variant={pendingMoneyReqRes.count ? "warning" : "secondary"}>
                {pendingMoneyReqRes.count ?? 0}
              </Badge>
            </Link>
            <Link href="/custody" className="flex min-h-[44px] md:min-h-0 items-center justify-between rounded-lg bg-secondary/60 px-3 py-2.5 md:py-2 hover:bg-secondary">
              <span>Cash discrepancies</span>
              <Badge variant={openDiscRes.count ? "destructive" : "secondary"}>
                {openDiscRes.count ?? 0}
              </Badge>
            </Link>
          </CardContent>
        </Card>
      </div>

      {/* Member Custody & Top Merchants + Recent Activity */}
      <div className="grid grid-cols-1 gap-3 md:gap-5 lg:grid-cols-3">
        <Card className="dark:bg-[#1A1B1E] dark:border-[#2A2824]">
          <CardHeader>
            <CardTitle>Member Cash Custody</CardTitle>
            <CardDescription>Unsettled cash held by each member</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {(custodyRes.data ?? []).filter((c) => Number(c.cached_balance) > 0).length === 0 ? (
              <p className="text-xs text-muted-foreground py-2">No unsettled cash in custody.</p>
            ) : (
              (custodyRes.data ?? [])
                .filter((c) => Number(c.cached_balance) > 0)
                .map((c, idx) => (
                  <Link
                    key={idx}
                    href="/custody"
                    className="flex min-h-[44px] md:min-h-0 items-center justify-between rounded-lg border border-border px-3 py-2.5 md:py-2 hover:bg-secondary/60 transition-colors"
                  >
                    <span>{memberNameMap[c.owner_user_id as string] ?? "Member"}</span>
                    <span className="font-semibold tabular-nums">
                      {formatMoney(String(c.cached_balance), c.currency as string)}
                    </span>
                  </Link>
                ))
            )}
            {topMerchants.length > 0 ? (
              <div className="pt-3 border-t border-border space-y-1.5">
                <p className="text-xs font-semibold text-muted-foreground">Top Merchants (Last 30 Days)</p>
                {topMerchants.map(([name, val]) => (
                  <Link
                    key={name}
                    href={`/reports?report=spending_merchant&from=${monthFromStr}&to=${todayStr}`}
                    className="flex justify-between text-xs rounded px-1.5 py-1 hover:bg-secondary/60 transition-colors"
                  >
                    <span className="truncate">{name}</span>
                    <span className="tabular-nums font-medium">{formatMoney(val, baseCcy)}</span>
                  </Link>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2 dark:bg-[#1A1B1E] dark:border-[#2A2824]">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Ledger Activity</CardTitle>
              <CardDescription>Immutable double-entry transactions</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/timeline">View timeline <ArrowRight className="h-4 w-4" /></Link>
            </Button>
          </CardHeader>
          <CardContent>
            {recentTxs.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-6">
                No transactions yet. Add your accounts and start allocating funds.
              </p>
            ) : (
              <div className="divide-y divide-border">
                {recentTxs.map((tx) => (
                  <Link
                    key={tx.id}
                    href="/timeline"
                    className="flex items-center justify-between py-2.5 gap-4 px-1 -mx-1 rounded hover:bg-secondary/50 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{tx.description}</p>
                      <p className="text-xs text-muted-foreground">
                        {tx.tx_type.replace(/_/g, " ")} · by{" "}
                        {memberNameMap[String(tx.initiated_by ?? "")] ?? "Member"} ·{" "}
                        {formatDateTime(tx.occurred_at)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold tabular-nums">
                        {formatMoney(tx.amount, tx.currency)}
                      </p>
                      <Badge variant={tx.status === "reversed" ? "warning" : "success"} className="text-[10px]">
                        {tx.status}
                      </Badge>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
