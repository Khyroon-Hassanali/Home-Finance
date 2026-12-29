import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getLiveFxRates } from "@/lib/finance/live-fx";
import { DebtsClient, type DebtRowItem } from "@/components/debts/debts-client";

export default async function DebtsPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "debts")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [debtsRes, envRes, accRes, ratesRes] = await Promise.all([
    supabase
      .from("debts_and_ious")
      .select("*")
      .eq("household_id", hid)
      .neq("status", "archived")
      .order("current_balance", { ascending: false }),
    supabase
      .from("envelopes")
      .select("id, name, currency")
      .eq("household_id", hid)
      .eq("status", "active")
      .order("name", { ascending: true }),
    supabase
      .from("financial_accounts")
      .select("id, name, currency")
      .eq("household_id", hid)
      .eq("is_archived", false)
      .order("name", { ascending: true }),
    supabase
      .from("exchange_rates")
      .select("base_currency, quote_currency, rate, effective_at")
      .eq("household_id", hid)
      .order("effective_at", { ascending: false }),
  ]);

  const liveFx = await getLiveFxRates(ctx.household.base_currency, ratesRes.data ?? []);

  const debts: DebtRowItem[] = (debtsRes.data ?? []).map((d) => ({
    id: String(d.id),
    direction: d.direction as "owed_by_us" | "owed_to_us",
    debt_type: String(d.debt_type),
    name: String(d.name),
    counterparty: (d.counterparty as string | null) ?? null,
    currency: String(d.currency),
    original_amount: String(d.original_amount),
    current_balance: String(d.current_balance),
    interest_rate_apr: String(d.interest_rate_apr),
    minimum_payment: String(d.minimum_payment),
    due_day: d.due_day != null ? Number(d.due_day) : null,
    linked_envelope_id: (d.linked_envelope_id as string | null) ?? null,
    status: String(d.status) as "active" | "paid_off",
    notes: (d.notes as string | null) ?? null,
  }));

  return (
    <DebtsClient
      householdId={hid}
      userId={ctx.user.id}
      baseCurrency={ctx.household.base_currency}
      declaredCurrencies={ctx.declaredCurrencies}
      liveRatesToBase={liveFx.ratesToBase}
      canManage={
        canPerform(ctx.membership, "manage_accounts") ||
        canPerform(ctx.membership, "record_expense")
      }
      debts={debts}
      envelopes={(envRes.data ?? []).map((e) => ({
        id: String(e.id),
        name: String(e.name),
        currency: String(e.currency),
      }))}
      accounts={(accRes.data ?? []).map((a) => ({
        id: String(a.id),
        name: String(a.name),
        currency: String(a.currency),
      }))}
    />
  );
}
