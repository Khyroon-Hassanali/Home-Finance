import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { getHouseholdMemberNames } from "@/lib/household/members";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  EnvelopesClient,
  type ActiveBudgetPeriod,
  type CashPoolItem,
  type EnvelopeListItem,
  type RecentAllocationItem,
} from "@/components/envelopes/envelopes-client";
import {
  PlannedPurchasesPanel,
  type PlannedPurchaseItem,
} from "@/components/envelopes/planned-purchases-panel";
import type { PaymentInterval } from "@/lib/finance/types";

export default async function EnvelopesPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "envelopes")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [periodRes, poolRes, envRes, schedRes, missionRes, plannedRes, memberNames] = await Promise.all([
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
    supabase
      .from("planned_purchases")
      .select("*")
      .eq("household_id", hid)
      .order("created_at", { ascending: false }),
    getHouseholdMemberNames(supabase, hid, ctx.user),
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

  // Compute period-aware allocated_this_period per envelope and recent allocations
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

  const allocatedByEnvLedger: Record<string, number> = {};
  const lastPeriodByEnvLedger: Record<string, number> = {};
  const recentAllocations: RecentAllocationItem[] = [];

  if (activePeriod) {
    const [periodTxsRes, lastClosedRes] = await Promise.all([
      supabase
        .from("ledger_transactions")
        .select("id, tx_type, amount, currency, description, occurred_at, initiated_by, metadata")
        .eq("household_id", hid)
        .eq("status", "completed")
        .in("tx_type", ["envelope_allocation", "envelope_transfer"])
        .order("occurred_at", { ascending: false })
        .limit(100),
      supabase
        .from("budget_periods")
        .select("id")
        .eq("household_id", hid)
        .eq("status", "closed")
        .order("end_date", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    const periodTxs = periodTxsRes.data;

    if (lastClosedRes.data?.id) {
      const prevIds = (periodTxs ?? [])
        .filter((t) => {
          const meta = (t.metadata ?? {}) as Record<string, unknown>;
          return t.tx_type === "envelope_allocation" && meta.budget_period_id === lastClosedRes.data!.id;
        })
        .map((t) => String(t.id));
      if (prevIds.length > 0) {
        const { data: prevEntries } = await supabase
          .from("ledger_entries")
          .select("ledger_account_id, amount")
          .eq("household_id", hid)
          .eq("direction", "debit")
          .in("transaction_id", prevIds);
        for (const pe of prevEntries ?? []) {
          const lid = String(pe.ledger_account_id);
          lastPeriodByEnvLedger[lid] = (lastPeriodByEnvLedger[lid] ?? 0) + Number(pe.amount);
        }
      }
    }

    const matchingTxs = (periodTxs ?? []).filter((t) => {
      const meta = (t.metadata ?? {}) as Record<string, unknown>;
      if (t.tx_type === "envelope_transfer" && meta.revert_allocation !== true) {
        return false;
      }
      if (meta.budget_period_id) {
        return meta.budget_period_id === activePeriod.id;
      }
      return String(t.occurred_at).slice(0, 10) >= activePeriod.start_date;
    });

    if (matchingTxs.length > 0) {
      const txIds = matchingTxs.map((t) => String(t.id));
      const txTypeById = new Map(matchingTxs.map((t) => [String(t.id), String(t.tx_type)]));
      const { data: entries } = await supabase
        .from("ledger_entries")
        .select("transaction_id, ledger_account_id, direction, amount")
        .eq("household_id", hid)
        .in("transaction_id", txIds);

      const envCountByTx = new Map<string, number>();
      for (const entry of entries ?? []) {
        const txId = String(entry.transaction_id);
        const txType = txTypeById.get(txId);
        const ledgerId = String(entry.ledger_account_id);
        const amt = Number(entry.amount);
        if (txType === "envelope_allocation" && entry.direction === "debit") {
          allocatedByEnvLedger[ledgerId] = (allocatedByEnvLedger[ledgerId] ?? 0) + amt;
          envCountByTx.set(txId, (envCountByTx.get(txId) ?? 0) + 1);
        } else if (txType === "envelope_transfer" && entry.direction === "credit") {
          allocatedByEnvLedger[ledgerId] = Math.max(0, (allocatedByEnvLedger[ledgerId] ?? 0) - amt);
        }
      }

      for (const t of matchingTxs) {
        if (t.tx_type !== "envelope_allocation") continue;
        const txId = String(t.id);
        recentAllocations.push({
          id: txId,
          amount: String(t.amount),
          currency: String(t.currency),
          description: String(t.description),
          occurred_at: String(t.occurred_at),
          initiated_by_name: memberNames[String(t.initiated_by ?? "")] ?? "Member",
          envelope_count: envCountByTx.get(txId) ?? 0,
        });
      }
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
    const ledgerId = e.ledger_account_id as string;
    return {
      id: e.id as string,
      ledger_account_id: ledgerId,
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
      allocated_this_period: String(allocatedByEnvLedger[ledgerId] ?? 0),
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

  const canAllocateBudget = canPerform(ctx.membership, "allocate_budget");

  const lastPeriodAllocations: Record<string, number> = {};
  for (const e of envRes.data ?? []) {
    const amt = lastPeriodByEnvLedger[String(e.ledger_account_id)] ?? 0;
    if (amt > 0) lastPeriodAllocations[String(e.id)] = amt;
  }

  const envNameMap = new Map(envelopes.map((e) => [e.id, e.name]));
  const plannedItems: PlannedPurchaseItem[] = (plannedRes.data ?? []).map((p) => ({
    id: String(p.id),
    name: String(p.name),
    estimated_amount: String(p.estimated_amount),
    currency: String(p.currency),
    envelope_id: (p.envelope_id as string | null) ?? null,
    envelope_name: p.envelope_id ? envNameMap.get(String(p.envelope_id)) ?? null : null,
    priority: p.priority as PlannedPurchaseItem["priority"],
    status: p.status as PlannedPurchaseItem["status"],
    url: (p.url as string | null) ?? null,
    notes: (p.notes as string | null) ?? null,
  }));

  return (
    <div className="space-y-8">
      <EnvelopesClient
        householdId={hid}
        baseCurrency={ctx.household.base_currency}
        canManageEnvelopes={canPerform(ctx.membership, "manage_envelopes")}
        canAllocateBudget={canAllocateBudget}
        canClosePeriod={canPerform(ctx.membership, "close_budget_period")}
        canTransfer={canPerform(ctx.membership, "transfer_funds")}
        canReverse={canPerform(ctx.membership, "reverse_transaction") || canAllocateBudget}
        enabledModules={ctx.enabledModules}
        activePeriod={activePeriod}
        cashPools={cashPools}
        envelopes={envelopes}
        recentAllocations={recentAllocations}
        lastPeriodAllocations={lastPeriodAllocations}
      />
      <PlannedPurchasesPanel
        householdId={hid}
        userId={ctx.user.id}
        baseCurrency={ctx.household.base_currency}
        envelopes={envelopes.map((e) => ({ id: e.id, name: e.name, currency: e.currency }))}
        items={plannedItems}
      />
    </div>
  );
}
