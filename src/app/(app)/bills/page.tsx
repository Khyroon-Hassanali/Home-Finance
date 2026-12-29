import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getLiveFxRates } from "@/lib/finance/live-fx";
import { BillsClient, type RecurringBillItem } from "@/components/bills/bills-client";
import type { BillFrequency } from "@/lib/finance/calculators";

export default async function BillsPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "bills")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [billsRes, envRes, accRes, ratesRes] = await Promise.all([
    supabase
      .from("recurring_bills")
      .select("*")
      .eq("household_id", hid)
      .neq("status", "archived")
      .order("next_due_date", { ascending: true }),
    supabase
      .from("envelopes")
      .select("id, name, currency")
      .eq("household_id", hid)
      .eq("status", "active")
      .order("name", { ascending: true }),
    supabase
      .from("financial_accounts")
      .select("ledger_account_id, name, currency")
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
  const envNameMap = new Map((envRes.data ?? []).map((e) => [String(e.id), String(e.name)]));
  const accNameMap = new Map(
    (accRes.data ?? []).map((a) => [String(a.ledger_account_id), String(a.name)])
  );

  const bills: RecurringBillItem[] = (billsRes.data ?? []).map((b) => ({
    id: String(b.id),
    name: String(b.name),
    merchant_name: (b.merchant_name as string | null) ?? null,
    category: (b.category as string | null) ?? null,
    icon: String(b.icon ?? "schedule"),
    currency: String(b.currency),
    expected_amount: String(b.expected_amount),
    last_paid_amount: b.last_paid_amount != null ? String(b.last_paid_amount) : null,
    last_paid_at: (b.last_paid_at as string | null) ?? null,
    frequency: String(b.frequency) as BillFrequency,
    next_due_date: String(b.next_due_date),
    auto_pay: Boolean(b.auto_pay),
    envelope_id: (b.envelope_id as string | null) ?? null,
    envelope_name: b.envelope_id ? envNameMap.get(String(b.envelope_id)) ?? null : null,
    source_ledger_account_id: (b.source_ledger_account_id as string | null) ?? null,
    source_account_name: b.source_ledger_account_id
      ? accNameMap.get(String(b.source_ledger_account_id)) ?? null
      : null,
    payment_method: String(b.payment_method ?? "bank_transfer"),
    reminder_days_before: Number(b.reminder_days_before ?? 3),
    status: String(b.status) as "active" | "paused",
    notes: (b.notes as string | null) ?? null,
  }));

  return (
    <BillsClient
      householdId={hid}
      userId={ctx.user.id}
      baseCurrency={ctx.household.base_currency}
      declaredCurrencies={ctx.declaredCurrencies}
      liveRatesToBase={liveFx.ratesToBase}
      requireBankCharges={ctx.requireBankCharges}
      canManage={
        canPerform(ctx.membership, "manage_envelopes") ||
        canPerform(ctx.membership, "record_expense")
      }
      canPay={canPerform(ctx.membership, "record_expense")}
      bills={bills}
      envelopes={(envRes.data ?? []).map((e) => ({
        id: String(e.id),
        name: String(e.name),
        currency: String(e.currency),
      }))}
      accounts={(accRes.data ?? []).map((a) => ({
        ledger_account_id: String(a.ledger_account_id),
        name: String(a.name),
        currency: String(a.currency),
      }))}
    />
  );
}
