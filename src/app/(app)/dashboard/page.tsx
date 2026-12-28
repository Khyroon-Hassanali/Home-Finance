import Link from "next/link";
import { redirect } from "next/navigation";
import {
  ArrowRight,
  Coins,
  HandCoins,
  Landmark,
  PiggyBank,
  Receipt,
  Wallet,
  AlertTriangle,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { consolidateFiatBalances, formatMoney, isCryptoCurrency } from "@/lib/finance/money";
import { formatDateTime } from "@/lib/utils";

export default async function DashboardPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;
  const baseCcy = ctx.household.base_currency;

  const [accountsRes, ratesRes, envelopesRes, savingsRes, txRes, pendingWithdrawalsRes, pendingReimbRes, pendingTransfersRes] =
    await Promise.all([
      supabase
        .from("financial_accounts")
        .select("id, name, account_type, currency, is_cash_pool, ledger_accounts(cached_balance)")
        .eq("household_id", hid)
        .eq("is_archived", false),
      supabase
        .from("exchange_rates")
        .select("base_currency, quote_currency, rate, effective_at")
        .eq("household_id", hid)
        .order("effective_at", { ascending: false }),
      supabase
        .from("envelopes")
        .select("id, name, currency, ledger_accounts(cached_balance)")
        .eq("household_id", hid)
        .eq("status", "active"),
      supabase
        .from("savings_accounts")
        .select("id, name, currency, ledger_accounts(cached_balance)")
        .eq("household_id", hid)
        .eq("status", "active"),
      supabase
        .from("ledger_transactions")
        .select("id, tx_type, amount, currency, description, occurred_at, status")
        .eq("household_id", hid)
        .order("occurred_at", { ascending: false })
        .limit(8),
      supabase
        .from("savings_withdrawal_requests")
        .select("id", { count: "exact", head: true })
        .eq("household_id", hid)
        .eq("status", "pending_approval"),
      supabase
        .from("reimbursements")
        .select("id", { count: "exact", head: true })
        .eq("household_id", hid)
        .in("status", ["pending", "awaiting_cash_transfer", "awaiting_confirmation"]),
      supabase
        .from("cash_transfers")
        .select("id", { count: "exact", head: true })
        .eq("household_id", hid)
        .eq("status", "pending"),
    ]);

  const extractBal = (rel: unknown): string => {
    if (!rel) return "0";
    if (Array.isArray(rel)) return String((rel[0] as { cached_balance?: string | number })?.cached_balance ?? "0");
    return String((rel as { cached_balance?: string | number })?.cached_balance ?? "0");
  };

  const accounts = accountsRes.data ?? [];
  const rates = ratesRes.data ?? [];

  const bankAndCashSummary = consolidateFiatBalances(
    accounts
      .filter((a) => !a.is_cash_pool && !isCryptoCurrency(a.currency))
      .map((a) => ({ currency: a.currency, balance: extractBal(a.ledger_accounts) })),
    baseCcy,
    rates
  );

  const poolSummary = consolidateFiatBalances(
    accounts
      .filter((a) => a.is_cash_pool)
      .map((a) => ({ currency: a.currency, balance: extractBal(a.ledger_accounts) })),
    baseCcy,
    rates
  );

  const cryptoSummary = consolidateFiatBalances(
    accounts
      .filter((a) => isCryptoCurrency(a.currency) || a.account_type === "crypto")
      .map((a) => ({ currency: a.currency, balance: extractBal(a.ledger_accounts) })),
    baseCcy,
    rates
  );

  const envelopeSummary = consolidateFiatBalances(
    (envelopesRes.data ?? []).map((e) => ({ currency: e.currency, balance: extractBal(e.ledger_accounts) })),
    baseCcy,
    rates
  );

  const savingsSummary = consolidateFiatBalances(
    (savingsRes.data ?? []).map((s) => ({ currency: s.currency, balance: extractBal(s.ledger_accounts) })),
    baseCcy,
    rates
  );

  const missingRates = Array.from(
    new Set([
      ...bankAndCashSummary.unconvertedCurrencies,
      ...envelopeSummary.unconvertedCurrencies,
      ...savingsSummary.unconvertedCurrencies,
    ])
  );

  const pendingTotal =
    (pendingWithdrawalsRes.count ?? 0) +
    (pendingReimbRes.count ?? 0) +
    (pendingTransfersRes.count ?? 0);

  const recentTxs = txRes.data ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Household Overview</h1>
          <p className="text-sm text-muted-foreground">
            Consolidated in {baseCcy} · Original currencies and crypto holdings remain strictly segregated.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/accounts">
              <Landmark className="h-4 w-4" />
              Manage Accounts
            </Link>
          </Button>
          <Button asChild size="sm">
            <Link href="/expenses">
              <Receipt className="h-4 w-4" />
              Record Expense
            </Link>
          </Button>
        </div>
      </div>

      {missingRates.length > 0 ? (
        <Alert variant="warning">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Missing exchange rates</AlertTitle>
          <AlertDescription>
            Balances in <strong>{missingRates.join(", ")}</strong> are excluded from the {baseCcy} total until you add an exchange rate in{" "}
            <Link href="/accounts" className="underline font-medium">
              Accounts &amp; FX Rates
            </Link>
            .
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Landmark className="h-4 w-4 text-primary" />
              Bank &amp; Physical Accounts
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatMoney(bankAndCashSummary.baseTotal, baseCcy)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {Object.keys(bankAndCashSummary.byCurrency).length > 0
              ? Object.entries(bankAndCashSummary.byCurrency)
                  .map(([ccy, val]) => formatMoney(val, ccy))
                  .join(" · ")
              : "No bank or cash accounts added yet"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Coins className="h-4 w-4 text-info" />
              Monthly Cash Pool
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatMoney(poolSummary.baseTotal, baseCcy)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Unallocated household cash ready for envelopes
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Wallet className="h-4 w-4 text-success" />
              Total Envelopes
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatMoney(envelopeSummary.baseTotal, baseCcy)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {(envelopesRes.data ?? []).length} active envelopes
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <PiggyBank className="h-4 w-4 text-warning" />
              Total Savings
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatMoney(savingsSummary.baseTotal, baseCcy)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Protected by mandatory approval rules
          </CardContent>
        </Card>
      </div>

      {Object.keys(cryptoSummary.cryptoByCurrency).length > 0 ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold">Crypto Holdings (Segregated from Fiat)</CardTitle>
            <CardDescription>Displayed in exact native asset quantities.</CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-3">
            {Object.entries(cryptoSummary.cryptoByCurrency).map(([ccy, val]) => (
              <Badge key={ccy} variant="outline" className="px-3 py-1.5 text-sm tabular-nums">
                {formatMoney(val, ccy)}
              </Badge>
            ))}
          </CardContent>
        </Card>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Ledger Activity</CardTitle>
              <CardDescription>Immutable double-entry transactions</CardDescription>
            </div>
            <Button asChild variant="ghost" size="sm">
              <Link href="/timeline">
                View all
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent>
            {recentTxs.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border p-8 text-center space-y-3">
                <p className="text-sm font-medium">No transactions recorded yet</p>
                <p className="text-xs text-muted-foreground max-w-sm mx-auto">
                  Start by adding your bank accounts or recording your opening balance and salary inside the Accounts module.
                </p>
                <Button asChild size="sm">
                  <Link href="/accounts">Add your first account</Link>
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {recentTxs.map((tx) => (
                  <div key={tx.id} className="flex items-center justify-between py-3 gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{tx.description}</p>
                      <p className="text-xs text-muted-foreground">
                        {tx.tx_type.replace(/_/g, " ")} · {formatDateTime(tx.occurred_at)}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-sm font-semibold tabular-nums">
                        {formatMoney(tx.amount, tx.currency)}
                      </p>
                      <Badge variant={tx.status === "reversed" ? "warning" : "success"} className="text-[10px]">
                        {tx.status}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <HandCoins className="h-4 w-4 text-primary" />
              Pending Actions
            </CardTitle>
            <CardDescription>Items requiring household confirmation</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <div className="flex items-center justify-between rounded-lg bg-secondary/60 px-3 py-2.5">
              <span>Savings approvals</span>
              <Badge variant={pendingWithdrawalsRes.count ? "warning" : "secondary"}>
                {pendingWithdrawalsRes.count ?? 0}
              </Badge>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-secondary/60 px-3 py-2.5">
              <span>Pending reimbursements</span>
              <Badge variant={pendingReimbRes.count ? "warning" : "secondary"}>
                {pendingReimbRes.count ?? 0}
              </Badge>
            </div>
            <div className="flex items-center justify-between rounded-lg bg-secondary/60 px-3 py-2.5">
              <span>Cash transfers awaiting receipt</span>
              <Badge variant={pendingTransfersRes.count ? "info" : "secondary"}>
                {pendingTransfersRes.count ?? 0}
              </Badge>
            </div>
            {pendingTotal === 0 ? (
              <p className="text-xs text-muted-foreground pt-1">
                Everything is settled and up to date.
              </p>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
