import type { SupabaseClient } from "@supabase/supabase-js";
import { getHouseholdMemberNames } from "@/lib/household/members";
import { convertAmount, isCryptoCurrency, type ExchangeRateRecord } from "@/lib/finance/money";
import { calculateScheduledFunding } from "@/lib/finance/calculators";
import type { PaymentInterval } from "@/lib/finance/types";

export const REPORT_DEFINITIONS = [
  { key: "monthly_budget", title: "Monthly Household Budget Report", description: "Active period allocations, targets, and current balances per envelope." },
  { key: "annual_summary", title: "Annual Financial Summary", description: "Income, expenses, and net flow grouped by month and currency." },
  { key: "spending_by_category", title: "Spending by Category / Envelope", description: "Total actual expenses grouped by category and envelope." },
  { key: "spending_by_merchant", title: "Spending by Merchant", description: "Purchase count and total spend per merchant." },
  { key: "envelope_performance", title: "Envelope Performance", description: "Target vs actual spending and remaining balances." },
  { key: "savings_progress", title: "Savings Progress", description: "Current balance, target, and completion percentage for all savings goals." },
  { key: "account_balances", title: "Account Balances", description: "Original balances, base currency equivalents, and segregated crypto holdings." },
  { key: "cash_custody", title: "Cash Custody & Spending Missions", description: "All spending missions showing withdrawn, spent, returned, and remaining cash." },
  { key: "reimbursements", title: "Reimbursements Report", description: "Wrong-envelope reimbursement obligations and settlement status." },
  { key: "scheduled_payments", title: "Scheduled Payments Report", description: "Upcoming sinking fund due dates, expected balances, and shortfalls." },
  { key: "underfunded_envelopes", title: "Underfunded Envelopes Report", description: "Envelopes below their monthly target or expected scheduled balance." },
  { key: "member_spending", title: "Household Member Spending Report", description: "Actual purchases grouped by household member." },
] as const;

export type ReportKey = (typeof REPORT_DEFINITIONS)[number]["key"];

export interface ReportResult {
  key: ReportKey;
  title: string;
  generatedAt: string;
  columns: string[];
  rows: Array<Array<string | number>>;
}

/**
 * Neutralizes spreadsheet formula injection on untrusted text cells
 * while preserving numeric values cleanly.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") {
    return Number.isFinite(value) ? String(value) : "";
  }
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * RFC-4180 CSV serializer with formula-injection neutralization.
 */
export function serializeCsv(
  columns: readonly string[],
  rows: ReadonlyArray<ReadonlyArray<string | number | null | undefined>>
): string {
  const header = columns.map(sanitizeCsvCell).join(",");
  const body = rows.map((row) => row.map(sanitizeCsvCell).join(","));
  return [header, ...body].join("\r\n");
}

function extractBal(rel: unknown): number {
  if (!rel) return 0;
  if (Array.isArray(rel)) return Number((rel[0] as { cached_balance?: string | number })?.cached_balance ?? 0);
  return Number((rel as { cached_balance?: string | number })?.cached_balance ?? 0);
}

export async function generateHouseholdReport(
  supabase: SupabaseClient,
  householdId: string,
  baseCurrency: string,
  reportKey: ReportKey,
  options?: { from?: string; to?: string }
): Promise<ReportResult> {
  const def = REPORT_DEFINITIONS.find((d) => d.key === reportKey);
  if (!def) throw new Error(`Unknown report key: ${reportKey}`);

  const fromIso = options?.from ? `${options.from}T00:00:00.000Z` : undefined;
  const toIso = options?.to ? `${options.to}T23:59:59.999Z` : undefined;
  const generatedAt = new Date().toISOString();

  const applyDateFilter = <T extends { gte: (c: string, v: string) => T; lte: (c: string, v: string) => T }>(
    query: T,
    col: string
  ): T => {
    let q = query;
    if (fromIso) q = q.gte(col, fromIso);
    if (toIso) q = q.lte(col, toIso);
    return q;
  };

  if (reportKey === "monthly_budget" || reportKey === "envelope_performance" || reportKey === "underfunded_envelopes") {
    const [envRes, schedRes, expRes] = await Promise.all([
      supabase
        .from("envelopes")
        .select("id, name, envelope_type, priority, currency, monthly_target, rollover_rule, ledger_accounts(cached_balance)")
        .eq("household_id", householdId)
        .eq("status", "active")
        .order("name", { ascending: true }),
      supabase.from("envelope_funding_schedules").select("*").eq("household_id", householdId),
      applyDateFilter(
        supabase.from("expenses").select("envelope_id, amount").eq("household_id", householdId),
        "occurred_at"
      ),
    ]);

    const spendByEnv = new Map<string, number>();
    for (const e of expRes.data ?? []) {
      if (!e.envelope_id) continue;
      spendByEnv.set(e.envelope_id as string, (spendByEnv.get(e.envelope_id as string) ?? 0) + Number(e.amount));
    }
    const schedByEnv = new Map((schedRes.data ?? []).map((s) => [s.envelope_id as string, s]));

    if (reportKey === "underfunded_envelopes") {
      const { data: activePeriod } = await supabase
        .from("budget_periods")
        .select("id, start_date")
        .eq("household_id", householdId)
        .eq("status", "active")
        .order("start_date", { ascending: false })
        .limit(1)
        .maybeSingle();

      const allocByEnvLedger = new Map<string, number>();
      if (activePeriod) {
        const { data: allocTxs } = await supabase
          .from("ledger_transactions")
          .select("id, tx_type, metadata, occurred_at")
          .eq("household_id", householdId)
          .eq("status", "completed")
          .in("tx_type", ["envelope_allocation", "envelope_transfer"]);

        const periodTxIds = (allocTxs ?? [])
          .filter((t) => {
            const meta = (t.metadata ?? {}) as Record<string, unknown>;
            if (t.tx_type === "envelope_transfer" && meta.revert_allocation !== true) return false;
            if (meta.budget_period_id) return meta.budget_period_id === activePeriod.id;
            return String(t.occurred_at).slice(0, 10) >= String(activePeriod.start_date);
          })
          .map((t) => String(t.id));

        if (periodTxIds.length > 0) {
          const txTypeById = new Map((allocTxs ?? []).map((t) => [String(t.id), String(t.tx_type)]));
          const { data: entries } = await supabase
            .from("ledger_entries")
            .select("transaction_id, ledger_account_id, direction, amount")
            .eq("household_id", householdId)
            .in("transaction_id", periodTxIds);
          for (const entry of entries ?? []) {
            const txType = txTypeById.get(String(entry.transaction_id));
            const lid = String(entry.ledger_account_id);
            const amt = Number(entry.amount);
            if (txType === "envelope_allocation" && entry.direction === "debit") {
              allocByEnvLedger.set(lid, (allocByEnvLedger.get(lid) ?? 0) + amt);
            } else if (txType === "envelope_transfer" && entry.direction === "credit") {
              allocByEnvLedger.set(lid, Math.max(0, (allocByEnvLedger.get(lid) ?? 0) - amt));
            }
          }
        }
      }

      const envLedgerMap = new Map<string, string>();
      const { data: envLedgers } = await supabase
        .from("envelopes")
        .select("id, ledger_account_id")
        .eq("household_id", householdId);
      for (const el of envLedgers ?? []) {
        envLedgerMap.set(String(el.id), String(el.ledger_account_id));
      }

      const rows: Array<Array<string | number>> = [];
      for (const e of envRes.data ?? []) {
        const bal = extractBal(e.ledger_accounts);
        const target = Number(e.monthly_target);
        const lid = envLedgerMap.get(String(e.id));
        const allocated = lid ? (allocByEnvLedger.get(lid) ?? 0) : 0;
        const funded = Math.max(bal, allocated);
        const s = schedByEnv.get(e.id as string);
        if (s) {
          const calc = calculateScheduledFunding({
            targetAmount: String(s.target_payment_amount),
            currentBalance: bal,
            currency: e.currency as string,
            interval: s.payment_interval as PaymentInterval,
            customIntervalMonths: (s.custom_interval_months as number | null) ?? null,
            fundingStartDate: s.funding_start_date as string,
            nextPaymentDate: s.next_payment_date as string,
            configuredMonthlyContribution: String(s.monthly_contribution),
          });
          if (calc.fundingShortfall.greaterThan(0)) {
            rows.push([e.name as string, e.priority as string, e.currency as string, bal, calc.expectedByToday.toNumber(), calc.fundingShortfall.toNumber(), "Scheduled"]);
          }
        } else if (funded < target) {
          rows.push([e.name as string, e.priority as string, e.currency as string, bal, target, target - funded, "Monthly Target"]);
        }
      }
      return {
        key: reportKey,
        title: def.title,
        generatedAt,
        columns: ["Envelope", "Priority", "Currency", "Current Balance", "Expected", "Shortfall", "Reason"],
        rows,
      };
    }

    const rows = (envRes.data ?? []).map((e) => {
      const bal = extractBal(e.ledger_accounts);
      const target = Number(e.monthly_target);
      const spent = spendByEnv.get(e.id as string) ?? 0;
      return [
        e.name as string,
        e.envelope_type as string,
        e.priority as string,
        e.currency as string,
        target,
        spent,
        bal,
        Number((target - spent).toFixed(2)),
      ];
    });
    return {
      key: reportKey,
      title: def.title,
      generatedAt,
      columns: ["Envelope", "Type", "Priority", "Currency", "Monthly Target", "Spent", "Current Balance", "Target Variance"],
      rows,
    };
  }

  if (reportKey === "annual_summary") {
    const res = await applyDateFilter(
      supabase
        .from("ledger_transactions")
        .select("tx_type, amount, currency, occurred_at, status")
        .eq("household_id", householdId)
        .in("tx_type", ["income", "expense"])
        .eq("status", "completed"),
      "occurred_at"
    );
    const buckets = new Map<string, { month: string; currency: string; income: number; expense: number }>();
    for (const tx of res.data ?? []) {
      const month = String(tx.occurred_at).slice(0, 7);
      const ccy = tx.currency as string;
      const key = `${month}|${ccy}`;
      const cur = buckets.get(key) ?? { month, currency: ccy, income: 0, expense: 0 };
      if (tx.tx_type === "income") cur.income += Number(tx.amount);
      if (tx.tx_type === "expense") cur.expense += Number(tx.amount);
      buckets.set(key, cur);
    }
    const rows = Array.from(buckets.values())
      .sort((a, b) => a.month.localeCompare(b.month))
      .map((b) => [b.month, b.currency, b.income, b.expense, Number((b.income - b.expense).toFixed(2))]);
    return {
      key: reportKey,
      title: def.title,
      generatedAt,
      columns: ["Month", "Currency", "Income", "Expenses", "Net Cash Flow"],
      rows,
    };
  }

  if (reportKey === "spending_by_category" || reportKey === "spending_by_merchant" || reportKey === "member_spending") {
    const [expRes, envRes, memberMap] = await Promise.all([
      applyDateFilter(
        supabase.from("expenses").select("amount, currency, category, envelope_id, merchant_name, purchased_by").eq("household_id", householdId),
        "occurred_at"
      ),
      supabase.from("envelopes").select("id, name").eq("household_id", householdId),
      getHouseholdMemberNames(supabase, householdId),
    ]);
    const envMap = new Map((envRes.data ?? []).map((e) => [e.id as string, e.name as string]));

    const groups = new Map<string, { label: string; currency: string; count: number; total: number }>();
    for (const e of expRes.data ?? []) {
      const label =
        reportKey === "spending_by_merchant"
          ? ((e.merchant_name as string | null) || "Unspecified Merchant")
          : reportKey === "member_spending"
            ? (memberMap[e.purchased_by as string] ?? "Member")
            : ((e.category as string | null) || envMap.get(e.envelope_id as string) || "Direct Account Expense");
      const key = `${label}|${e.currency}`;
      const cur = groups.get(key) ?? { label, currency: e.currency as string, count: 0, total: 0 };
      cur.count += 1;
      cur.total += Number(e.amount);
      groups.set(key, cur);
    }

    const colLabel =
      reportKey === "spending_by_merchant" ? "Merchant" : reportKey === "member_spending" ? "Member" : "Category / Envelope";
    const rows = Array.from(groups.values())
      .sort((a, b) => b.total - a.total)
      .map((g) => [g.label, g.currency, g.count, g.total]);
    return {
      key: reportKey,
      title: def.title,
      generatedAt,
      columns: [colLabel, "Currency", "Transactions", "Total Spent"],
      rows,
    };
  }

  if (reportKey === "savings_progress") {
    const res = await supabase
      .from("savings_accounts")
      .select("name, savings_type, currency, target_amount, target_date, required_approvals, ledger_accounts(cached_balance)")
      .eq("household_id", householdId)
      .eq("status", "active");
    const rows = (res.data ?? []).map((s) => {
      const bal = extractBal(s.ledger_accounts);
      const target = s.target_amount ? Number(s.target_amount) : 0;
      const pct = target > 0 ? Number(((bal / target) * 100).toFixed(1)) : 0;
      return [s.name as string, s.savings_type as string, s.currency as string, bal, target, pct, (s.target_date as string | null) ?? "—", Number(s.required_approvals)];
    });
    return {
      key: reportKey,
      title: def.title,
      generatedAt,
      columns: ["Savings Account", "Type", "Currency", "Balance", "Target", "Progress (%)", "Target Date", "Required Approvals"],
      rows,
    };
  }

  if (reportKey === "account_balances") {
    const [accRes, rateRes] = await Promise.all([
      supabase
        .from("financial_accounts")
        .select("name, account_type, currency, is_cash_pool, ledger_accounts(cached_balance)")
        .eq("household_id", householdId)
        .eq("is_archived", false),
      supabase
        .from("exchange_rates")
        .select("base_currency, quote_currency, rate")
        .eq("household_id", householdId)
        .order("effective_at", { ascending: false }),
    ]);
    const rates = (rateRes.data ?? []) as ExchangeRateRecord[];
    const rows = (accRes.data ?? []).map((a) => {
      const bal = extractBal(a.ledger_accounts);
      const crypto = isCryptoCurrency(a.currency as string) || a.account_type === "crypto";
      const conv = crypto ? null : convertAmount(bal, a.currency as string, baseCurrency, rates);
      return [
        a.name as string,
        a.account_type as string,
        a.currency as string,
        crypto ? "Crypto" : "Fiat",
        bal,
        crypto ? "Segregated" : conv ? conv.converted.toNumber() : "Rate needed",
      ];
    });
    return {
      key: reportKey,
      title: def.title,
      generatedAt,
      columns: ["Account", "Type", "Currency", "Asset Class", "Original Balance", `${baseCurrency} Equivalent`],
      rows,
    };
  }

  if (reportKey === "cash_custody") {
    const [misRes, envRes, memMap] = await Promise.all([
      supabase.from("spending_missions").select("*").eq("household_id", householdId).order("created_at", { ascending: false }),
      supabase.from("envelopes").select("id, name").eq("household_id", householdId),
      getHouseholdMemberNames(supabase, householdId),
    ]);
    const envMap = new Map((envRes.data ?? []).map((e) => [e.id as string, e.name as string]));
    const rows = (misRes.data ?? []).map((m) => {
      const rem = Number(m.amount_withdrawn) - Number(m.amount_spent) - Number(m.amount_returned) - Number(m.amount_transferred_out);
      return [
        m.purpose as string,
        envMap.get(m.source_envelope_id as string) ?? "Envelope",
        memMap[m.custodian_user_id as string] ?? "Member",
        m.currency as string,
        Number(m.amount_withdrawn),
        Number(m.amount_spent),
        Number(m.amount_returned),
        Math.max(0, rem),
        m.status as string,
      ];
    });
    return {
      key: reportKey,
      title: def.title,
      generatedAt,
      columns: ["Mission", "Envelope", "Custodian", "Currency", "Withdrawn", "Spent", "Returned", "Remaining", "Status"],
      rows,
    };
  }

  if (reportKey === "reimbursements") {
    const [reimbRes, envRes] = await Promise.all([
      supabase.from("reimbursements").select("*").eq("household_id", householdId).order("created_at", { ascending: false }),
      supabase.from("envelopes").select("id, name").eq("household_id", householdId),
    ]);
    const envMap = new Map((envRes.data ?? []).map((e) => [e.id as string, e.name as string]));
    const rows = (reimbRes.data ?? []).map((r) => [
      envMap.get(r.from_envelope_id as string) ?? "Envelope",
      envMap.get(r.to_envelope_id as string) ?? "Envelope",
      r.currency as string,
      Number(r.amount),
      r.status as string,
      (r.notes as string | null) ?? "",
      String(r.created_at).slice(0, 10),
    ]);
    return {
      key: reportKey,
      title: def.title,
      generatedAt,
      columns: ["From Envelope", "To Envelope", "Currency", "Amount", "Status", "Notes", "Date"],
      rows,
    };
  }

  // scheduled_payments
  const [schedRes, envRes] = await Promise.all([
    supabase.from("envelope_funding_schedules").select("*").eq("household_id", householdId),
    supabase.from("envelopes").select("id, name, currency, ledger_accounts(cached_balance)").eq("household_id", householdId),
  ]);
  const envMap = new Map((envRes.data ?? []).map((e) => [e.id as string, e]));
  const rows = (schedRes.data ?? [])
    .map((s) => {
      const env = envMap.get(s.envelope_id as string);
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
      return [
        env.name as string,
        env.currency as string,
        s.next_payment_date as string,
        calc.daysRemaining,
        calc.targetAmount.toNumber(),
        bal,
        calc.expectedByToday.toNumber(),
        calc.fundingShortfall.toNumber(),
        calc.status,
      ];
    })
    .filter((r): r is Array<string | number> => r !== null);

  return {
    key: reportKey,
    title: def.title,
    generatedAt,
    columns: ["Envelope", "Currency", "Next Payment", "Days Remaining", "Target", "Balance", "Expected", "Shortfall", "Status"],
    rows,
  };
}
