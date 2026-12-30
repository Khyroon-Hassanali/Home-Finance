import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getLiveFxRates } from "@/lib/finance/live-fx";

const querySchema = z.object({
  householdId: z.string().uuid(),
});

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      householdId: url.searchParams.get("householdId"),
    });

    if (!parsed.success) {
      return NextResponse.json({ error: "Valid householdId is required." }, { status: 400 });
    }

    const { householdId } = parsed.data;
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const { data: isMember } = await supabase.rpc("is_household_member", {
      p_household_id: householdId,
    });

    if (!isMember) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const [hhRes, envRes, accRes, ratesRes, permExpRes, permIncRes] = await Promise.all([
      supabase
        .from("households")
        .select("base_currency, declared_currencies, require_bank_charges")
        .eq("id", householdId)
        .single(),
      supabase
        .from("envelopes")
        .select("id, name, currency, ledger_accounts(cached_balance)")
        .eq("household_id", householdId)
        .eq("status", "active")
        .order("name", { ascending: true }),
      supabase
        .from("financial_accounts")
        .select("id, ledger_account_id, name, currency, is_cash_pool, ledger_accounts(cached_balance)")
        .eq("household_id", householdId)
        .eq("is_archived", false)
        .neq("account_type", "crypto")
        .order("is_cash_pool", { ascending: true })
        .order("name", { ascending: true }),
      supabase
        .from("exchange_rates")
        .select("base_currency, quote_currency, rate, effective_at")
        .eq("household_id", householdId)
        .order("effective_at", { ascending: false }),
      supabase.rpc("has_household_permission", {
        p_household_id: householdId,
        p_permission: "record_expense",
      }),
      supabase.rpc("has_household_permission", {
        p_household_id: householdId,
        p_permission: "record_income",
      }),
    ]);

    const baseCurrency = String(hhRes.data?.base_currency ?? "TZS").toUpperCase();
    const rawDeclared = Array.isArray(hhRes.data?.declared_currencies)
      ? hhRes.data.declared_currencies.map((c) => String(c).toUpperCase())
      : [];
    const declaredCurrencies = Array.from(new Set([baseCurrency, ...rawDeclared]));

    const liveFx = await getLiveFxRates(
      baseCurrency,
      (ratesRes.data ?? []).map((r) => ({
        base_currency: String(r.base_currency),
        quote_currency: String(r.quote_currency),
        rate: String(r.rate),
      }))
    );

    const readBal = (rel: unknown): string => {
      if (Array.isArray(rel)) {
        const first = rel[0] as { cached_balance?: string | number } | undefined;
        return String(first?.cached_balance ?? "0");
      }
      if (rel && typeof rel === "object") {
        return String((rel as { cached_balance?: string | number }).cached_balance ?? "0");
      }
      return "0";
    };

    return NextResponse.json({
      baseCurrency,
      declaredCurrencies,
      requireBankCharges: Boolean(hhRes.data?.require_bank_charges),
      canRecordExpense: Boolean(permExpRes.data),
      canRecordIncome: Boolean(permIncRes.data),
      liveRatesToBase: liveFx.ratesToBase,
      envelopes: (envRes.data ?? []).map((e) => ({
        id: String(e.id),
        name: String(e.name),
        currency: String(e.currency),
        balance: readBal(e.ledger_accounts),
      })),
      accounts: (accRes.data ?? []).map((a) => ({
        id: String(a.id),
        ledger_account_id: String(a.ledger_account_id),
        name: String(a.name),
        currency: String(a.currency),
        is_cash_pool: Boolean(a.is_cash_pool),
        balance: readBal(a.ledger_accounts),
      })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load quick-entry options." },
      { status: 500 }
    );
  }
}
