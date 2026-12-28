import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getLiveFxRates } from "@/lib/finance/live-fx";
import { IncomeClient } from "@/components/income/income-client";

export default async function IncomePage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "income")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [txRes, sideRes, accountsRes, membersRes, ratesRes] = await Promise.all([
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
      .select("id, owner_user_id, source_name, amount, currency, frequency, is_shared_with_household, received_at, notes")
      .eq("household_id", hid)
      .order("received_at", { ascending: false })
      .limit(150),
    supabase
      .from("financial_accounts")
      .select("id, name, currency, is_cash_pool")
      .eq("household_id", hid)
      .eq("is_archived", false)
      .order("name", { ascending: true }),
    supabase
      .from("household_members")
      .select("user_id, profiles(full_name, email)")
      .eq("household_id", hid),
    supabase
      .from("exchange_rates")
      .select("base_currency, quote_currency, rate, effective_at")
      .eq("household_id", hid)
      .order("effective_at", { ascending: false }),
  ]);

  const liveFx = await getLiveFxRates(ctx.household.base_currency, ratesRes.data ?? []);

  const memberNames: Record<string, string> = {};
  for (const m of membersRes.data ?? []) {
    const p = (Array.isArray(m.profiles) ? m.profiles[0] : m.profiles) as
      | { full_name?: string; email?: string }
      | null;
    memberNames[m.user_id as string] = p?.full_name ?? p?.email ?? "Member";
  }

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
      }))}
      householdIncomes={(txRes.data ?? []).map((t) => ({
        id: t.id as string,
        amount: String(t.amount),
        currency: t.currency as string,
        description: t.description as string,
        initiated_by: t.initiated_by as string,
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
      }))}
    />
  );
}
