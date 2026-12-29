import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getLiveFxRates } from "@/lib/finance/live-fx";
import { AccountsClient, type AccountListItem } from "@/components/accounts/accounts-client";

export default async function AccountsPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");

  const supabase = await createServerSupabaseClient();

  try {
    await supabase.rpc("rpc_process_due_bank_monthly_fees", {
      p_household_id: ctx.household.id,
    });
  } catch {
    // Non-blocking: ensure page always loads even if RPC isn't yet deployed
  }

  const [accountsRes, ratesRes] = await Promise.all([
    supabase
      .from("financial_accounts")
      .select(
        "id, ledger_account_id, name, account_type, currency, description, icon, is_cash_pool, is_archived, monthly_fee_enabled, monthly_fee_amount, monthly_fee_day, monthly_fee_description, monthly_fee_last_charged_month, ledger_accounts(cached_balance)"
      )
      .eq("household_id", ctx.household.id)
      .eq("is_archived", false)
      .order("is_cash_pool", { ascending: false })
      .order("name", { ascending: true }),
    supabase
      .from("exchange_rates")
      .select("id, base_currency, quote_currency, rate, source, effective_at")
      .eq("household_id", ctx.household.id)
      .order("effective_at", { ascending: false }),
  ]);

  const accounts: AccountListItem[] = (accountsRes.data ?? []).map((row) => {
    const rel = row.ledger_accounts as
      | { cached_balance?: string | number }
      | Array<{ cached_balance?: string | number }>
      | null;
    const balance = Array.isArray(rel)
      ? String(rel[0]?.cached_balance ?? "0")
      : String(rel?.cached_balance ?? "0");

    return {
      id: row.id as string,
      ledger_account_id: row.ledger_account_id as string,
      name: row.name as string,
      account_type: row.account_type as AccountListItem["account_type"],
      currency: row.currency as string,
      balance,
      description: (row.description as string | null) ?? null,
      icon: (row.icon as string | null) ?? null,
      is_cash_pool: Boolean(row.is_cash_pool),
      is_archived: Boolean(row.is_archived),
      monthly_fee_enabled: Boolean(row.monthly_fee_enabled),
      monthly_fee_amount: String(row.monthly_fee_amount ?? "0"),
      monthly_fee_day: row.monthly_fee_day != null ? Number(row.monthly_fee_day) : null,
      monthly_fee_description: (row.monthly_fee_description as string | null) ?? null,
      monthly_fee_last_charged_month: (row.monthly_fee_last_charged_month as string | null) ?? null,
    };
  });

  const liveFx = await getLiveFxRates(
    ctx.household.base_currency,
    (ratesRes.data ?? []).map((r) => ({
      base_currency: r.base_currency as string,
      quote_currency: r.quote_currency as string,
      rate: String(r.rate),
    }))
  );

  return (
    <AccountsClient
      householdId={ctx.household.id}
      baseCurrency={ctx.household.base_currency}
      countryCode={ctx.countryCode}
      requireBankCharges={ctx.requireBankCharges}
      isSuperAdmin={ctx.isSuperAdmin}
      hideCrypto={!ctx.isSuperAdmin && ctx.hiddenFeatures.hide_crypto}
      hideFx={!ctx.isSuperAdmin && ctx.hiddenFeatures.hide_fx}
      declaredCurrencies={ctx.declaredCurrencies}
      declaredCryptos={ctx.declaredCryptos}
      liveRatesToBase={liveFx.ratesToBase}
      canManageAccounts={canPerform(ctx.membership, "manage_accounts")}
      canRecordIncome={canPerform(ctx.membership, "record_income")}
      canRecordExpense={canPerform(ctx.membership, "record_expense")}
      canTransfer={canPerform(ctx.membership, "transfer_funds")}
      accounts={accounts}
      exchangeRates={(ratesRes.data ?? []).map((r) => ({
        id: r.id as string,
        base_currency: r.base_currency as string,
        quote_currency: r.quote_currency as string,
        rate: String(r.rate),
        source: r.source as string,
        effective_at: r.effective_at as string,
      }))}
    />
  );
}
