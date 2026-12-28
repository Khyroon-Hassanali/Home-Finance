import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  EnvelopesClient,
  type ActiveBudgetPeriod,
  type CashPoolItem,
  type EnvelopeListItem,
} from "@/components/envelopes/envelopes-client";
import type { PaymentInterval } from "@/lib/finance/types";

export default async function EnvelopesPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "envelopes")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [periodRes, poolRes, envRes, schedRes, missionRes] = await Promise.all([
    supabase
      .from("budget_periods")
      .select("id, name, start_date, end_date, expected_funding, actual_funding, shortfall, is_early_allocation, allocated_at")
      .eq("household_id", hid)
      .eq("status", "active")
      .order("start_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase
      .from("financial_accounts")
      .select("id, ledger_account_id, currency, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("is_cash_pool", true),
    supabase
      .from("envelopes")
      .select(
        "id, ledger_account_id, name, description, icon, color, priority, envelope_type, currency, monthly_target, rollover_rule, scheduled_funding_enabled, ledger_accounts(cached_balance)"
      )
      .eq("household_id", hid)
      .eq("status", "active")
      .order("priority", { ascending: true })
      .order("name", { ascending: true }),
    supabase
      .from("envelope_funding_schedules")
      .select(
        "envelope_id, target_payment_amount, payment_interval, custom_interval_months, next_payment_date, funding_start_date, monthly_contribution"
      )
      .eq("household_id", hid),
    supabase
      .from("spending_missions")
      .select("source_envelope_id, amount_withdrawn, amount_spent, amount_returned, amount_transferred_out")
      .eq("household_id", hid)
      .in("status", ["open", "partially_settled", "discrepancy"]),
  ]);

  const extractBal = (rel: unknown): string => {
    if (!rel) return "0";
    if (Array.isArray(rel)) return String((rel[0] as { cached_balance?: string | number })?.cached_balance ?? "0");
    return String((rel as { cached_balance?: string | number })?.cached_balance ?? "0");
  };

  const custodyByEnvelope: Record<string, number> = {};
  for (const m of missionRes.data ?? []) {
    const rem =
      Number(m.amount_withdrawn) -
      Number(m.amount_spent) -
      Number(m.amount_returned) -
      Number(m.amount_transferred_out);
    if (rem > 0) {
      custodyByEnvelope[m.source_envelope_id as string] =
        (custodyByEnvelope[m.source_envelope_id as string] ?? 0) + rem;
    }
  }

  const schedByEnv = new Map(
    (schedRes.data ?? []).map((s) => [s.envelope_id as string, s])
  );

  const cashPools: CashPoolItem[] = (poolRes.data ?? []).map((p) => ({
    id: p.id as string,
    ledger_account_id: p.ledger_account_id as string,
    currency: p.currency as string,
    balance: extractBal(p.ledger_accounts),
  }));

  const envelopes: EnvelopeListItem[] = (envRes.data ?? []).map((e) => {
    const s = schedByEnv.get(e.id as string);
    return {
      id: e.id as string,
      ledger_account_id: e.ledger_account_id as string,
      name: e.name as string,
      description: (e.description as string | null) ?? null,
      icon: e.icon as string,
      color: e.color as string,
      priority: e.priority as EnvelopeListItem["priority"],
      envelope_type: e.envelope_type as EnvelopeListItem["envelope_type"],
      currency: e.currency as string,
      monthly_target: String(e.monthly_target),
      rollover_rule: e.rollover_rule as EnvelopeListItem["rollover_rule"],
      scheduled_funding_enabled: Boolean(e.scheduled_funding_enabled),
      available_balance: extractBal(e.ledger_accounts),
      in_custody_balance: String(custodyByEnvelope[e.id as string] ?? 0),
      schedule: s
        ? {
            target_payment_amount: String(s.target_payment_amount),
            payment_interval: s.payment_interval as PaymentInterval,
            custom_interval_months: (s.custom_interval_months as number | null) ?? null,
            next_payment_date: s.next_payment_date as string,
            funding_start_date: s.funding_start_date as string,
            monthly_contribution: String(s.monthly_contribution),
          }
        : null,
    };
  });

  const activePeriod: ActiveBudgetPeriod | null = periodRes.data
    ? {
        id: periodRes.data.id as string,
        name: periodRes.data.name as string,
        start_date: periodRes.data.start_date as string,
        end_date: periodRes.data.end_date as string,
        expected_funding: String(periodRes.data.expected_funding),
        actual_funding: String(periodRes.data.actual_funding),
        shortfall: String(periodRes.data.shortfall),
        is_early_allocation: Boolean(periodRes.data.is_early_allocation),
        allocated_at: (periodRes.data.allocated_at as string | null) ?? null,
      }
    : null;

  return (
    <EnvelopesClient
      householdId={hid}
      baseCurrency={ctx.household.base_currency}
      canManageEnvelopes={canPerform(ctx.membership, "manage_envelopes")}
      canAllocateBudget={canPerform(ctx.membership, "allocate_budget")}
      canClosePeriod={canPerform(ctx.membership, "close_budget_period")}
      canTransfer={canPerform(ctx.membership, "transfer_funds")}
      enabledModules={ctx.enabledModules}
      activePeriod={activePeriod}
      cashPools={cashPools}
      envelopes={envelopes}
    />
  );
}
