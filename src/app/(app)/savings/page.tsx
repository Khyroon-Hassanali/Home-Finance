import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getHouseholdMemberNames } from "@/lib/household/members";
import { getLiveFxRates, liveRatesToRecords } from "@/lib/finance/live-fx";
import { getLiveMarketPrices } from "@/lib/finance/market-prices";
import { convertAmount, isCryptoCurrency } from "@/lib/finance/money";
import {
  AssetsPortfolio,
  type EnrichedAssetItem,
  type PortfolioHoldingItem,
} from "@/components/savings/assets-portfolio";
import {
  SavingsClient,
  type SavingsAccountItem,
  type WithdrawalRequestItem,
} from "@/components/savings/savings-client";

export default async function SavingsPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "savings")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [savingsRes, accountsRes, requestsRes, approvalsRes, memberNames, assetsRes, ratesRes] =
    await Promise.all([
    supabase
      .from("savings_accounts")
      .select("*, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("status", "active")
      .order("name", { ascending: true }),
    supabase
      .from("financial_accounts")
      .select("ledger_account_id, name, account_type, currency, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("is_archived", false),
    supabase
      .from("savings_withdrawal_requests")
      .select("*")
      .eq("household_id", hid)
      .order("created_at", { ascending: false }),
    supabase
      .from("approval_records")
      .select("*")
      .eq("household_id", hid)
      .eq("entity_type", "savings_withdrawal_request")
      .order("decided_at", { ascending: true }),
    getHouseholdMemberNames(supabase, hid, ctx.user),
    supabase
      .from("household_assets")
      .select("*")
      .eq("household_id", hid)
      .order("created_at", { ascending: false }),
    supabase
      .from("exchange_rates")
      .select("base_currency, quote_currency, rate, effective_at")
      .eq("household_id", hid)
      .order("effective_at", { ascending: false }),
  ]);

  const extractBal = (rel: unknown): string => {
    if (!rel) return "0";
    if (Array.isArray(rel)) return String((rel[0] as { cached_balance?: string | number })?.cached_balance ?? "0");
    return String((rel as { cached_balance?: string | number })?.cached_balance ?? "0");
  };

  const savingsAccounts: SavingsAccountItem[] = (savingsRes.data ?? []).map((s) => ({
    id: s.id as string,
    ledger_account_id: s.ledger_account_id as string,
    name: s.name as string,
    icon: (s.icon as string | null) ?? null,
    savings_type: s.savings_type as SavingsAccountItem["savings_type"],
    currency: s.currency as string,
    target_amount: s.target_amount ? String(s.target_amount) : null,
    target_date: (s.target_date as string | null) ?? null,
    description: (s.description as string | null) ?? null,
    is_shared: Boolean(s.is_shared),
    required_approvals: Number(s.required_approvals),
    balance: extractBal(s.ledger_accounts),
  }));

  const savNameById = new Map(savingsAccounts.map((s) => [s.id, s.name]));

  const withdrawalRequests: WithdrawalRequestItem[] = (requestsRes.data ?? []).map((r) => ({
    id: r.id as string,
    savings_account_id: r.savings_account_id as string,
    savings_account_name: savNameById.get(r.savings_account_id as string) ?? "Savings",
    requested_by: r.requested_by as string,
    currency: r.currency as string,
    amount: String(r.amount),
    purpose: r.purpose as string,
    required_approvals: Number(r.required_approvals),
    approval_count: Number(r.approval_count),
    status: r.status as string,
    created_at: r.created_at as string,
    executed_at: (r.executed_at as string | null) ?? null,
    approvals: (approvalsRes.data ?? [])
      .filter((a) => a.entity_id === r.id)
      .map((a) => ({
        id: a.id as string,
        approver_user_id: a.approver_user_id as string,
        decision: a.decision as "approved" | "rejected",
        comment: (a.comment as string | null) ?? null,
        decided_at: a.decided_at as string,
      })),
  }));

  const baseCcy = ctx.household.base_currency.toUpperCase();
  const savedRates = ratesRes.data ?? [];
  const liveFx = await getLiveFxRates(baseCcy, savedRates);
  const allRates = [...savedRates, ...liveRatesToRecords(baseCcy, liveFx.ratesToBase)];
  const market = await getLiveMarketPrices(baseCcy, liveFx.ratesToBase);

  const toBase = (amt: number, ccy: string): number => {
    if (ccy.toUpperCase() === baseCcy) return amt;
    const conv = convertAmount(String(amt), ccy, baseCcy, allRates);
    return conv ? conv.converted.toNumber() : 0;
  };

  const physicalCashMap = new Map<string, number>();
  const physicalSavingsAccounts: Array<{ id: string; name: string; currency: string; balance: string }> = [];

  for (const s of savingsAccounts) {
    if (s.savings_type === "physical_cash") {
      const ccy = s.currency.toUpperCase();
      physicalCashMap.set(ccy, (physicalCashMap.get(ccy) ?? 0) + Number(s.balance));
    }
  }
  for (const acc of accountsRes.data ?? []) {
    if (acc.account_type === "physical_savings") {
      const ccy = String(acc.currency).toUpperCase();
      const balStr = extractBal(acc.ledger_accounts);
      physicalCashMap.set(ccy, (physicalCashMap.get(ccy) ?? 0) + Number(balStr));
      physicalSavingsAccounts.push({
        id: String(acc.ledger_account_id),
        name: String(acc.name),
        currency: ccy,
        balance: balStr,
      });
    }
  }

  const physicalCashHoldings: PortfolioHoldingItem[] = Array.from(physicalCashMap.entries())
    .filter(([, q]) => q > 0)
    .map(([symbol, quantity]) => ({
      symbol,
      label: symbol,
      quantity,
      unitPriceInBase: symbol === baseCcy ? 1 : (liveFx.ratesToBase[symbol] ?? null),
      worthInBase: toBase(quantity, symbol),
    }));
  const physicalCashTotalBase = physicalCashHoldings.reduce((sum, p) => sum + p.worthInBase, 0);

  const nonPhysicalSavingsTotalBase = savingsAccounts
    .filter((s) => s.savings_type !== "physical_cash")
    .reduce((sum, s) => sum + toBase(Number(s.balance), s.currency), 0);

  const enrichedAssets: EnrichedAssetItem[] = (assetsRes.data ?? []).map((a) => {
    const qty = Number(a.quantity ?? 0);
    const code = String(a.asset_code).toUpperCase();
    const valCcy = String(a.valuation_currency ?? baseCcy).toUpperCase();
    const unitLower = String(a.unit ?? "units").toLowerCase();
    const useLive = Boolean(a.use_live_price);
    const liveUnitInBase =
      unitLower.includes("oz")
        ? market.metalPerOzInBase[code] ?? null
        : market.metalPerGramInBase[code] ?? null;
    const manualUnitInBase = toBase(Number(a.current_unit_price ?? 0), valCcy);
    const worthInBase =
      useLive && liveUnitInBase != null ? qty * liveUnitInBase : qty * manualUnitInBase;
    return {
      id: String(a.id),
      household_id: String(a.household_id),
      asset_code: code,
      name: String(a.name),
      quantity: qty,
      unit: String(a.unit ?? "units"),
      purchase_price_total: Number(a.purchase_price_total ?? 0),
      current_unit_price: Number(a.current_unit_price ?? 0),
      valuation_currency: valCcy,
      use_live_price: useLive,
      notes: (a.notes as string | null) ?? null,
      acquired_at: (a.acquired_at as string | null) ?? null,
      worthInBase,
      liveUnitPriceInBase: liveUnitInBase,
      purchaseInBase: toBase(Number(a.purchase_price_total ?? 0), valCcy),
    };
  });
  const assetsTotalBase = enrichedAssets.reduce((sum, a) => sum + a.worthInBase, 0);

  const cryptoMap = new Map<string, number>();
  const fxMap = new Map<string, number>();
  for (const acc of accountsRes.data ?? []) {
    const ccy = String(acc.currency).toUpperCase();
    const bal = Number(extractBal(acc.ledger_accounts));
    if (bal <= 0) continue;
    if (isCryptoCurrency(ccy) || acc.account_type === "crypto") {
      cryptoMap.set(ccy, (cryptoMap.get(ccy) ?? 0) + bal);
    } else if (ccy !== baseCcy && acc.account_type !== "physical_savings") {
      fxMap.set(ccy, (fxMap.get(ccy) ?? 0) + bal);
    }
  }
  for (const s of savingsAccounts) {
    const ccy = s.currency.toUpperCase();
    const bal = Number(s.balance);
    if (bal > 0 && ccy !== baseCcy && !isCryptoCurrency(ccy) && s.savings_type !== "physical_cash") {
      fxMap.set(ccy, (fxMap.get(ccy) ?? 0) + bal);
    }
  }

  const cryptoHoldings: PortfolioHoldingItem[] = Array.from(cryptoMap.entries()).map(
    ([symbol, quantity]) => {
      const unitPriceInBase = market.cryptoInBase[symbol] ?? null;
      return {
        symbol,
        label: symbol,
        quantity,
        unitPriceInBase,
        worthInBase: unitPriceInBase != null ? quantity * unitPriceInBase : 0,
      };
    }
  );
  const cryptoTotalBase = cryptoHoldings.reduce((sum, c) => sum + c.worthInBase, 0);

  const fxHoldings: PortfolioHoldingItem[] = Array.from(fxMap.entries()).map(
    ([symbol, quantity]) => {
      const unitPriceInBase = liveFx.ratesToBase[symbol] ?? null;
      return {
        symbol,
        label: symbol,
        quantity,
        unitPriceInBase,
        worthInBase: toBase(quantity, symbol),
      };
    }
  );
  const fxTotalBase = fxHoldings.reduce((sum, f) => sum + f.worthInBase, 0);

  const hideCrypto = !ctx.isSuperAdmin && Boolean(ctx.hiddenFeatures.hide_crypto);
  const hideFx = !ctx.isSuperAdmin && Boolean(ctx.hiddenFeatures.hide_fx);

  return (
    <div className="space-y-8">
      <AssetsPortfolio
        householdId={hid}
        baseCurrency={baseCcy}
        declaredAssets={ctx.declaredAssets}
        canManage={
          canPerform(ctx.membership, "manage_savings") ||
          canPerform(ctx.membership, "manage_accounts")
        }
        hideCrypto={hideCrypto}
        hideFx={hideFx}
        savingsTotalBase={nonPhysicalSavingsTotalBase}
        physicalCashTotalBase={physicalCashTotalBase}
        physicalCashHoldings={physicalCashHoldings}
        assetsTotalBase={assetsTotalBase}
        cryptoTotalBase={cryptoTotalBase}
        fxTotalBase={fxTotalBase}
        assets={enrichedAssets}
        cryptoHoldings={cryptoHoldings}
        fxHoldings={fxHoldings}
        marketSource={market.source}
      />
      <SavingsClient
        householdId={hid}
        baseCurrency={baseCcy}
        currentUserId={ctx.user.id}
        canManageSavings={canPerform(ctx.membership, "manage_savings")}
        canRequestWithdrawal={canPerform(ctx.membership, "request_savings_withdrawal")}
        canApproveWithdrawal={canPerform(ctx.membership, "approve_savings_withdrawal")}
        canExecuteWithdrawal={canPerform(ctx.membership, "execute_savings_withdrawal")}
        memberNames={memberNames}
        savingsAccounts={savingsAccounts}
        physicalSavingsAccounts={physicalSavingsAccounts}
        fundingAccounts={(accountsRes.data ?? []).map((a) => ({
          ledger_account_id: a.ledger_account_id as string,
          name: a.name as string,
          currency: a.currency as string,
          balance: extractBal(a.ledger_accounts),
        }))}
        withdrawalRequests={withdrawalRequests}
      />
    </div>
  );
}
