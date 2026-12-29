import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { getHouseholdMemberNames } from "@/lib/household/members";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getLiveFxRates } from "@/lib/finance/live-fx";
import { ExpensesClient, type OpenMissionOption } from "@/components/expenses/expenses-client";

export default async function ExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ mission?: string }>;
}) {
  const params = await searchParams;
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "expenses")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [envRes, accRes, misRes, merchRes, expRes, splitsRes, ratesRes, memberNames] = await Promise.all([
    supabase
      .from("envelopes")
      .select("id, name, currency, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("status", "active")
      .order("name", { ascending: true }),
    supabase
      .from("financial_accounts")
      .select("ledger_account_id, name, currency, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("is_archived", false),
    supabase
      .from("spending_missions")
      .select("id, purpose, source_envelope_id, currency, amount_withdrawn, amount_spent, amount_returned, amount_transferred_out")
      .eq("household_id", hid)
      .in("status", ["open", "partially_settled"]),
    supabase
      .from("merchants")
      .select("name")
      .eq("household_id", hid)
      .order("name", { ascending: true }),
    supabase
      .from("expenses")
      .select("*, ledger_transactions(source_ledger_account_id)")
      .eq("household_id", hid)
      .order("occurred_at", { ascending: false })
      .limit(100),
    supabase
      .from("expense_splits")
      .select("expense_id, amount")
      .eq("household_id", hid),
    supabase
      .from("exchange_rates")
      .select("base_currency, quote_currency, rate, effective_at")
      .eq("household_id", hid)
      .order("effective_at", { ascending: false }),
    getHouseholdMemberNames(supabase, hid, ctx.user),
  ]);

  const splitCountByExpense = new Map<string, number>();
  for (const sp of splitsRes.data ?? []) {
    const eid = String(sp.expense_id);
    splitCountByExpense.set(eid, (splitCountByExpense.get(eid) ?? 0) + 1);
  }

  const liveFx = await getLiveFxRates(ctx.household.base_currency, ratesRes.data ?? []);

  const extractBal = (rel: unknown): string => {
    if (!rel) return "0";
    if (Array.isArray(rel)) return String((rel[0] as { cached_balance?: string | number })?.cached_balance ?? "0");
    return String((rel as { cached_balance?: string | number })?.cached_balance ?? "0");
  };

  const envNameById = new Map(
    (envRes.data ?? []).map((e) => [e.id as string, e.name as string])
  );
  const accNameByLedgerId = new Map(
    (accRes.data ?? []).map((a) => [a.ledger_account_id as string, a.name as string])
  );

  const openMissions: OpenMissionOption[] = (misRes.data ?? [])
    .map((m) => ({
      id: m.id as string,
      purpose: m.purpose as string,
      source_envelope_id: m.source_envelope_id as string,
      source_envelope_name: envNameById.get(m.source_envelope_id as string) ?? "Envelope",
      currency: m.currency as string,
      remaining:
        Number(m.amount_withdrawn) -
        Number(m.amount_spent) -
        Number(m.amount_returned) -
        Number(m.amount_transferred_out),
    }))
    .filter((m) => m.remaining > 0);

  return (
    <ExpensesClient
      householdId={hid}
      userId={ctx.user.id}
      baseCurrency={ctx.household.base_currency}
      declaredCurrencies={ctx.declaredCurrencies}
      liveRatesToBase={liveFx.ratesToBase}
      requireBankCharges={ctx.requireBankCharges}
      canManageHousehold={canPerform(ctx.membership, "manage_household")}
      canRecordExpense={canPerform(ctx.membership, "record_expense")}
      memberNames={memberNames}
      initialMissionId={params.mission ?? null}
      envelopes={(envRes.data ?? []).map((e) => ({
        id: e.id as string,
        name: e.name as string,
        currency: e.currency as string,
        balance: extractBal(e.ledger_accounts),
      }))}
      accounts={(accRes.data ?? []).map((a) => ({
        ledger_account_id: a.ledger_account_id as string,
        name: a.name as string,
        currency: a.currency as string,
        balance: extractBal(a.ledger_accounts),
      }))}
      openMissions={openMissions}
      merchants={(merchRes.data ?? []).map((m) => m.name as string)}
      expenses={(expRes.data ?? []).map((e) => {
        const txRel = (Array.isArray(e.ledger_transactions)
          ? e.ledger_transactions[0]
          : e.ledger_transactions) as { source_ledger_account_id?: string | null } | null;
        const srcLedgerId = txRel?.source_ledger_account_id ?? null;
        return {
          id: e.id as string,
          envelope_id: (e.envelope_id as string | null) ?? null,
          envelope_name: e.envelope_id ? (envNameById.get(e.envelope_id as string) ?? null) : null,
          source_account_name: srcLedgerId ? (accNameByLedgerId.get(srcLedgerId) ?? null) : null,
          mission_id: (e.mission_id as string | null) ?? null,
          merchant_name: (e.merchant_name as string | null) ?? null,
          category: (e.category as string | null) ?? null,
          icon: (e.icon as string | null) ?? null,
          amount: String(e.amount),
          fee_amount: String(e.fee_amount ?? "0"),
          purchased_by: String(e.purchased_by ?? ""),
          currency: e.currency as string,
          payment_method: e.payment_method as string,
          description: e.description as string,
          receipt_path: (e.receipt_path as string | null) ?? null,
          is_wrong_envelope: Boolean(e.is_wrong_envelope),
          is_split: Boolean(e.is_split),
          split_count: splitCountByExpense.get(e.id as string) ?? 0,
          tags: Array.isArray(e.tags) ? e.tags.map(String) : [],
          transaction_id: (e.transaction_id as string | null) ?? null,
          occurred_at: e.occurred_at as string,
        };
      })}
    />
  );
}
