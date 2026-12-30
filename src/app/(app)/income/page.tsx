import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getHouseholdMemberNames } from "@/lib/household/members";
import { getLiveFxRates } from "@/lib/finance/live-fx";
import { IncomeClient } from "@/components/income/income-client";

export default async function IncomePage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "income")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [txRes, sideRes, accountsRes, memberNames, ratesRes] = await Promise.all([
    supabase
      .from("ledger_transactions")
      .select("id, amount, currency, description, initiated_by, destination_ledger_account_id, occurred_at")
      .eq("household_id", hid)
      .eq("tx_type", "income")
      .eq("status", "completed")
      .order("occurred_at", { ascending: false })
      .limit(100),
    supabase
      .from("side_incomes")
      .select("id, owner_user_id, source_name, amount, currency, frequency, is_shared_with_household, received_at, notes, icon")
      .eq("household_id", hid)
      .order("received_at", { ascending: false })
      .limit(150),
    supabase
      .from("financial_accounts")
      .select("id, ledger_account_id, name, account_type, currency, is_cash_pool, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("is_archived", false)
      .neq("account_type", "crypto")
      .order("is_cash_pool", { ascending: true })
      .order("name", { ascending: true }),
    getHouseholdMemberNames(supabase, hid, ctx.user),
    supabase
      .from("exchange_rates")
      .select("base_currency, quote_currency, rate, effective_at")
      .eq("household_id", hid)
      .order("effective_at", { ascending: false }),
  ]);

  const liveFx = await getLiveFxRates(ctx.household.base_currency, ratesRes.data ?? []);

  const extractBal = (rel: unknown): string => {
    if (!rel) return "0";
    if (Array.isArray(rel)) return String((rel[0] as { cached_balance?: string | number })?.cached_balance ?? "0");
    return String((rel as { cached_balance?: string | number })?.cached_balance ?? "0");
  };

  const accNameByLedgerId = new Map<string, string>(
    (accountsRes.data ?? []).map((a) => [String(a.ledger_account_id), String(a.name)])
  );

  return (
    <IncomeClient
      householdId={hid}
      currentUserId={ctx.user.id}
      baseCurrency={ctx.household.base_currency}
      declaredCurrencies={ctx.declaredCurrencies}
      canRecordHouseholdIncome={canPerform(ctx.membership, "record_income")}
      liveFx={liveFx}
      memberNames={memberNames}
      accounts={(accountsRes.data ?? []).map((a) => ({
        id: a.id as string,
        name: a.name as string,
        currency: a.currency as string,
        is_cash_pool: Boolean(a.is_cash_pool),
        balance: extractBal(a.ledger_accounts),
      }))}
      householdIncomes={(txRes.data ?? []).map((t) => ({
        id: t.id as string,
        amount: String(t.amount),
        currency: t.currency as string,
        description: t.description as string,
        initiated_by: t.initiated_by as string,
        destination_account_name: t.destination_ledger_account_id
          ? accNameByLedgerId.get(String(t.destination_ledger_account_id)) ?? null
          : null,
        occurred_at: t.occurred_at as string,
      }))}
      sideIncomes={(sideRes.data ?? []).map((s) => ({
        id: s.id as string,
        owner_user_id: s.owner_user_id as string,
        source_name: s.source_name as string,
        amount: String(s.amount),
        currency: s.currency as string,
        frequency: s.frequency as string,
        is_shared_with_household: Boolean(s.is_shared_with_household),
        received_at: s.received_at as string,
        notes: (s.notes as string | null) ?? null,
        icon: (s.icon as string | null) ?? null,
      }))}
    />
  );
}
