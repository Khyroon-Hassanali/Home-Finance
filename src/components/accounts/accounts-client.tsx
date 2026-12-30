"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeftRight,
  Coins,
  Landmark,
  Plus,
  Receipt,
  TrendingUp,
  Loader2,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import {
  CURRENCIES,
  convertAmount,
  formatMoney,
  isCryptoCurrency,
  type ExchangeRateRecord,
} from "@/lib/finance/money";
import { ForeignAmount } from "@/components/finance/foreign-amount";
import { EnvelopeIcon, IconPicker } from "@/components/envelopes/envelope-icons";

const EntityStatementDialog = dynamic(
  () => import("@/components/finance/entity-statement-dialog").then((m) => m.EntityStatementDialog),
  { ssr: false }
);
import { getAvailableAccountTypesForCountry } from "@/lib/finance/countries";
import type { FinancialAccountType } from "@/lib/finance/types";
import { dateInputToIso, formatShortDate, getLocalTodayDate } from "@/lib/utils";

export interface AccountListItem {
  id: string;
  ledger_account_id: string;
  name: string;
  account_type: FinancialAccountType;
  currency: string;
  balance: string;
  description: string | null;
  icon?: string | null;
  is_cash_pool: boolean;
  is_archived: boolean;
  monthly_fee_enabled?: boolean;
  monthly_fee_amount?: string;
  monthly_fee_day?: number | null;
  monthly_fee_description?: string | null;
  monthly_fee_last_charged_month?: string | null;
}

interface AccountsClientProps {
  householdId: string;
  baseCurrency: string;
  countryCode?: string;
  requireBankCharges?: boolean;
  isSuperAdmin?: boolean;
  hideCrypto?: boolean;
  hideFx?: boolean;
  declaredCurrencies?: string[];
  declaredCryptos?: string[];
  liveRatesToBase?: Record<string, number>;
  canManageAccounts: boolean;
  canRecordIncome: boolean;
  canRecordExpense?: boolean;
  canTransfer: boolean;
  accounts: AccountListItem[];
  exchangeRates: Array<ExchangeRateRecord & { id: string; source: string; effective_at: string }>;
}

const ACCOUNT_TYPE_LABELS: Record<FinancialAccountType, string> = {
  bank: "Bank Account",
  cash_in_hand: "Cash in Hand",
  cash_pool: "Monthly Cash Pool",
  physical_savings: "Physical Savings",
  mobile_money: "Mobile Money",
  topup_card: "Topup Card",
  credit_card: "Credit Card",
  payment_platform: "Payment Platform (Stripe, PayPal…)",
  business_account: "Side Business Account",
  crypto: "Crypto Wallet",
  other: "Other Account",
};

export function AccountsClient({
  householdId,
  baseCurrency,
  countryCode = "TZ",
  requireBankCharges = false,
  hideCrypto = false,
  hideFx = false,
  declaredCurrencies,
  declaredCryptos,
  liveRatesToBase = {},
  canManageAccounts,
  canRecordIncome,
  canRecordExpense = false,
  canTransfer,
  accounts,
  exchangeRates,
}: AccountsClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [busy, setBusy] = useState(false);

  // Add account dialog
  const [addOpen, setAddOpen] = useState(false);
  const [accName, setAccName] = useState("");
  const [accType, setAccType] = useState<FinancialAccountType>("bank");
  const [accCurrency, setAccCurrency] = useState(baseCurrency);
  const [accOpening, setAccOpening] = useState("0");
  const [accDesc, setAccDesc] = useState("");
  const [accIcon, setAccIcon] = useState("bank");
  const [accMonthlyFeeEnabled, setAccMonthlyFeeEnabled] = useState(false);
  const [accMonthlyFeeAmount, setAccMonthlyFeeAmount] = useState("");
  const [accMonthlyFeeDay, setAccMonthlyFeeDay] = useState("1");
  const [accMonthlyFeeDesc, setAccMonthlyFeeDesc] = useState("Monthly bank maintenance fee");

  // Direct account expense dialog (no envelope required)
  const [expOpen, setExpOpen] = useState(false);
  const [expAccLedgerId, setExpAccLedgerId] = useState(accounts[0]?.ledger_account_id ?? "");
  const [expAmount, setExpAmount] = useState("");
  const [expFee, setExpFee] = useState(requireBankCharges ? "" : "0");
  const [expMethod, setExpMethod] = useState("bank_transfer");
  const [expDesc, setExpDesc] = useState("");
  const [expMerchant, setExpMerchant] = useState("");
  const [expCategory, setExpCategory] = useState("");
  const [expIcon, setExpIcon] = useState("receipt");

  // Record income dialog
  const defaultIncomeAccount =
    accounts.find((a) => !a.is_cash_pool && a.account_type !== "crypto") ??
    accounts.find((a) => a.account_type !== "crypto") ??
    accounts[0];
  const [incOpen, setIncOpen] = useState(false);
  const [incDestId, setIncDestId] = useState(defaultIncomeAccount?.id ?? "");
  const [incAmount, setIncAmount] = useState("");
  const [incDate, setIncDate] = useState(getLocalTodayDate);
  const [incDesc, setIncDesc] = useState("");

  // Transfer / FX dialog
  const [trfOpen, setTrfOpen] = useState(false);
  const [trfFromId, setTrfFromId] = useState(accounts[0]?.ledger_account_id ?? "");
  const [trfToId, setTrfToId] = useState(accounts[1]?.ledger_account_id ?? "");
  const [trfAmount, setTrfAmount] = useState("");
  const [trfRate, setTrfRate] = useState("");
  const [trfFee, setTrfFee] = useState(requireBankCharges ? "" : "0");
  const [trfDesc, setTrfDesc] = useState("");

  useEffect(() => {
    if (searchParams.get("action") === "transfer") {
      if (canTransfer && accounts.length >= 2) {
        setTrfOpen(true);
      }
      router.replace("/accounts", { scroll: false });
    }
  }, [searchParams, canTransfer, accounts.length, router]);

  // Statement & Edit Account dialog
  const [stmtAccountId, setStmtAccountId] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState("");
  const [editType, setEditType] = useState<FinancialAccountType>("bank");
  const [editDesc, setEditDesc] = useState("");
  const [editIcon, setEditIcon] = useState("bank");
  const [editMonthlyFeeEnabled, setEditMonthlyFeeEnabled] = useState(false);
  const [editMonthlyFeeAmount, setEditMonthlyFeeAmount] = useState("");
  const [editMonthlyFeeDay, setEditMonthlyFeeDay] = useState("1");
  const [editMonthlyFeeDesc, setEditMonthlyFeeDesc] = useState("Monthly bank maintenance fee");
  const [stmtRefreshKey, setStmtRefreshKey] = useState(0);

  const allowedTypes = getAvailableAccountTypesForCountry(countryCode, {
    includeCrypto: !hideCrypto,
  });
  const selectedStmtAccount = accounts.find((a) => a.id === stmtAccountId) ?? null;

  // FX rate dialog
  const [fxOpen, setFxOpen] = useState(false);
  const [fxBase, setFxBase] = useState("USD");
  const [fxQuote, setFxQuote] = useState(baseCurrency === "USD" ? "TZS" : baseCurrency);
  const [fxRate, setFxRate] = useState("");

  const fromAccount = accounts.find((a) => a.ledger_account_id === trfFromId);
  const toAccount = accounts.find((a) => a.ledger_account_id === trfToId);
  const isCrossCurrency = Boolean(fromAccount && toAccount && fromAccount.currency !== toAccount.currency);

  async function handleAddAccount(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      const newAccountId = await engine.createFinancialAccount({
        householdId,
        name: accName,
        accountType: accType,
        currency: accCurrency,
        openingBalance: Number(accOpening || 0),
        description: accDesc || null,
      });
      const parsedFee = accMonthlyFeeEnabled ? Number(accMonthlyFeeAmount || 0) : 0;
      const parsedDay = accMonthlyFeeEnabled ? Math.min(31, Math.max(1, Number(accMonthlyFeeDay || 1))) : null;
      await supabase
        .from("financial_accounts")
        .update({
          icon: accIcon || "bank",
          monthly_fee_enabled: accType !== "crypto" && accMonthlyFeeEnabled && parsedFee > 0,
          monthly_fee_amount: accType !== "crypto" && accMonthlyFeeEnabled ? Math.max(0, parsedFee) : 0,
          monthly_fee_day: accType !== "crypto" && accMonthlyFeeEnabled ? parsedDay : null,
          monthly_fee_description: accMonthlyFeeDesc.trim() || "Monthly bank maintenance fee",
        })
        .eq("id", newAccountId);
      toast.success("Account created");
      setAddOpen(false);
      setAccName("");
      setAccOpening("0");
      setAccDesc("");
      setAccIcon("bank");
      setAccMonthlyFeeEnabled(false);
      setAccMonthlyFeeAmount("");
      setAccMonthlyFeeDay("1");
      setAccMonthlyFeeDesc("Monthly bank maintenance fee");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create account");
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordIncome(e: React.FormEvent) {
    e.preventDefault();
    const dest = accounts.find((a) => a.id === incDestId);
    if (!dest) return;
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      await engine.recordIncome({
        householdId,
        destinationAccountId: dest.id,
        amount: Number(incAmount),
        currency: dest.currency,
        description: incDesc || "Salary / Income",
        occurredAt: dateInputToIso(incDate),
      });
      toast.success("Income recorded to ledger");
      setIncOpen(false);
      setIncAmount("");
      setIncDate(getLocalTodayDate());
      setIncDesc("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record income");
    } finally {
      setBusy(false);
    }
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    if (requireBankCharges && trfFee.trim() === "") {
      toast.error("Enter bank charges (use 0 if no fee applies).");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      await engine.transferAccounts({
        householdId,
        fromLedgerAccountId: trfFromId,
        toLedgerAccountId: trfToId,
        amount: Number(trfAmount),
        exchangeRate: isCrossCurrency ? Number(trfRate) : null,
        feeAmount: trfFee.trim() === "" ? (requireBankCharges ? null : 0) : Number(trfFee),
        txType: isCrossCurrency ? "fx_conversion" : "account_transfer",
        description: trfDesc || "Account transfer",
      });
      toast.success(isCrossCurrency ? "FX conversion posted" : "Transfer posted");
      setTrfOpen(false);
      setTrfAmount("");
      setTrfRate("");
      setTrfFee(requireBankCharges ? "" : "0");
      setTrfDesc("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Transfer failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleDirectExpense(e: React.FormEvent) {
    e.preventDefault();
    const acc = accounts.find((a) => a.ledger_account_id === expAccLedgerId);
    if (!acc) return;
    if (requireBankCharges && expFee.trim() === "") {
      toast.error("Enter bank charges (use 0 if no fee applies).");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      const expenseId = await engine.recordExpense({
        householdId,
        envelopeId: null,
        sourceLedgerAccountId: acc.ledger_account_id,
        amount: Number(expAmount),
        currency: acc.currency,
        description: expDesc.trim(),
        merchantName: expMerchant.trim() || null,
        category: expCategory.trim() || null,
        paymentMethod: expMethod,
        feeAmount: expFee.trim() === "" ? (requireBankCharges ? null : 0) : Number(expFee),
      });
      if (expIcon && expIcon !== "receipt") {
        await supabase.from("expenses").update({ icon: expIcon }).eq("id", expenseId);
      }
      toast.success("Direct account expense recorded (no envelope used)");
      setExpOpen(false);
      setExpAmount("");
      setExpFee(requireBankCharges ? "" : "0");
      setExpDesc("");
      setExpMerchant("");
      setExpCategory("");
      setExpIcon("receipt");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record direct expense");
    } finally {
      setBusy(false);
    }
  }

  function openEditSelectedAccount() {
    if (!selectedStmtAccount) return;
    setEditName(selectedStmtAccount.name);
    setEditType(selectedStmtAccount.account_type);
    setEditDesc(selectedStmtAccount.description ?? "");
    setEditIcon(selectedStmtAccount.icon || "bank");
    setEditMonthlyFeeEnabled(Boolean(selectedStmtAccount.monthly_fee_enabled));
    setEditMonthlyFeeAmount(
      selectedStmtAccount.monthly_fee_amount && Number(selectedStmtAccount.monthly_fee_amount) > 0
        ? String(Number(selectedStmtAccount.monthly_fee_amount))
        : ""
    );
    setEditMonthlyFeeDay(String(selectedStmtAccount.monthly_fee_day ?? 1));
    setEditMonthlyFeeDesc(selectedStmtAccount.monthly_fee_description || "Monthly bank maintenance fee");
    setEditOpen(true);
  }

  async function handleSaveAccountEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedStmtAccount) return;
    setBusy(true);
    try {
      const canHaveMonthlyFee = !selectedStmtAccount.is_cash_pool && editType !== "crypto";
      const parsedFee = editMonthlyFeeEnabled ? Number(editMonthlyFeeAmount || 0) : 0;
      const parsedDay = editMonthlyFeeEnabled ? Math.min(31, Math.max(1, Number(editMonthlyFeeDay || 1))) : null;
      const { error } = await createClient()
        .from("financial_accounts")
        .update({
          name: editName.trim(),
          account_type: selectedStmtAccount.is_cash_pool ? "cash_pool" : editType,
          description: editDesc.trim() || null,
          icon: editIcon || "bank",
          monthly_fee_enabled: canHaveMonthlyFee && editMonthlyFeeEnabled && parsedFee > 0,
          monthly_fee_amount: canHaveMonthlyFee && editMonthlyFeeEnabled ? Math.max(0, parsedFee) : 0,
          monthly_fee_day: canHaveMonthlyFee && editMonthlyFeeEnabled ? parsedDay : null,
          monthly_fee_description: editMonthlyFeeDesc.trim() || "Monthly bank maintenance fee",
          updated_at: new Date().toISOString(),
        })
        .eq("id", selectedStmtAccount.id);
      if (error) throw new Error(error.message);
      toast.success("Account updated");
      setEditOpen(false);
      setStmtRefreshKey((k) => k + 1);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update account");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteSelectedAccount() {
    if (!selectedStmtAccount) return;
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      const outcome = await engine.deleteOrArchiveAccount(householdId, selectedStmtAccount.id);
      toast.success(
        outcome === "deleted"
          ? "Account deleted"
          : "Account archived (transaction history preserved)"
      );
      setStmtAccountId(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove account");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddFxRate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.from("exchange_rates").insert({
        household_id: householdId,
        base_currency: fxBase.toUpperCase(),
        quote_currency: fxQuote.toUpperCase(),
        rate: Number(fxRate),
        source: "manual",
      });
      if (error) throw new Error(error.message);
      toast.success("Exchange rate recorded");
      setFxOpen(false);
      setFxRate("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save rate");
    } finally {
      setBusy(false);
    }
  }

  const fiatAccounts = accounts.filter((a) => !isCryptoCurrency(a.currency) && a.account_type !== "crypto");
  const cryptoAccounts = accounts.filter((a) => isCryptoCurrency(a.currency) || a.account_type === "crypto");

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Accounts &amp; Currencies</h1>
          <p className="text-sm text-muted-foreground">
            Manage bank accounts, physical cash, the Monthly Cash Pool, crypto wallets, and FX rates.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {canRecordExpense && accounts.length > 0 ? (
            <Dialog open={expOpen} onOpenChange={setExpOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <Receipt className="h-4 w-4" />
                  Record Expense
                </Button>
              </DialogTrigger>
              <DialogContent className="max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Direct Account Expense</DialogTitle>
                  <DialogDescription>
                    Pay directly from a bank, mobile money, or cash account without assigning an envelope.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleDirectExpense} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>Pay from account</Label>
                    <Select value={expAccLedgerId} onValueChange={setExpAccLedgerId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {accounts.map((a) => (
                          <SelectItem key={a.ledger_account_id} value={a.ledger_account_id}>
                            {a.name} ({formatMoney(a.balance, a.currency)})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Amount</Label>
                      <Input type="number" step="any" min="0.01" required value={expAmount} onChange={(e) => setExpAmount(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>
                        Bank Charges
                        {requireBankCharges ? <span className="text-destructive ml-1">*</span> : null}
                      </Label>
                      <Input
                        type="number"
                        step="any"
                        min="0"
                        required={requireBankCharges}
                        placeholder={requireBankCharges ? "Required (0 if none)" : "0"}
                        value={expFee}
                        onChange={(e) => setExpFee(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Payment method</Label>
                      <Select value={expMethod} onValueChange={setExpMethod}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                          <SelectItem value="card">Debit / Bank Card</SelectItem>
                          <SelectItem value="mobile_money">Mobile Money</SelectItem>
                          <SelectItem value="cash">Cash</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Category (optional)</Label>
                      <Input placeholder="Bank fees, Travel..." value={expCategory} onChange={(e) => setExpCategory(e.target.value)} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Description</Label>
                    <Input required placeholder="e.g. Monthly bank maintenance fee" value={expDesc} onChange={(e) => setExpDesc(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Merchant (optional)</Label>
                    <Input placeholder="e.g. DTB Bank" value={expMerchant} onChange={(e) => setExpMerchant(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Icon</Label>
                    <IconPicker value={expIcon} onChange={setExpIcon} defaultCategory="finance" />
                  </div>
                  <DialogFooter>
                    <Button type="submit" disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Post Direct Expense
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          ) : null}

          {canRecordIncome && accounts.length > 0 ? (
            <Dialog open={incOpen} onOpenChange={setIncOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <TrendingUp className="h-4 w-4" />
                  Record Income
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Record Income / Salary</DialogTitle>
                  <DialogDescription>Posts a balanced income entry directly to the ledger.</DialogDescription>
                </DialogHeader>
                <form onSubmit={handleRecordIncome} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>Destination account</Label>
                    <Select value={incDestId} onValueChange={setIncDestId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {accounts
                          .filter((a) => a.account_type !== "crypto")
                          .map((a) => (
                            <SelectItem key={a.id} value={a.id}>
                              {a.name} ({a.currency})
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Amount</Label>
                      <Input type="number" step="any" min="0" required value={incAmount} onChange={(e) => setIncAmount(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="acc-income-date">Date received</Label>
                      <Input id="acc-income-date" type="date" required value={incDate} onChange={(e) => setIncDate(e.target.value)} />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Description</Label>
                    <Input required placeholder="Monthly salary" value={incDesc} onChange={(e) => setIncDesc(e.target.value)} />
                  </div>
                  <DialogFooter>
                    <Button type="submit" disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Post Income
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          ) : null}

          {canTransfer && accounts.length >= 2 ? (
            <Dialog open={trfOpen} onOpenChange={setTrfOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <ArrowLeftRight className="h-4 w-4" />
                  Transfer / FX
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Transfer or Convert Currency</DialogTitle>
                  <DialogDescription>
                    Transfers are never recorded as expenses. Cross-currency moves preserve original amounts, rate, and fees.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleTransfer} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>From account</Label>
                    <Select value={trfFromId} onValueChange={setTrfFromId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {accounts.map((a) => (
                          <SelectItem key={a.ledger_account_id} value={a.ledger_account_id}>
                            {a.name} ({formatMoney(a.balance, a.currency)})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>To account</Label>
                    <Select value={trfToId} onValueChange={setTrfToId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {accounts.map((a) => (
                          <SelectItem key={a.ledger_account_id} value={a.ledger_account_id}>
                            {a.name} ({a.currency})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Amount ({fromAccount?.currency ?? ""})</Label>
                      <Input type="number" step="any" min="0" required value={trfAmount} onChange={(e) => setTrfAmount(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>
                        Bank Charges ({fromAccount?.currency ?? ""})
                        {requireBankCharges ? <span className="text-destructive ml-1">*</span> : null}
                      </Label>
                      <Input
                        type="number"
                        step="any"
                        min="0"
                        required={requireBankCharges}
                        placeholder={requireBankCharges ? "Required (0 if none)" : "0"}
                        value={trfFee}
                        onChange={(e) => setTrfFee(e.target.value)}
                      />
                    </div>
                  </div>
                  {isCrossCurrency ? (
                    <div className="space-y-1.5">
                      <Label>Exchange rate (1 {fromAccount?.currency} = ? {toAccount?.currency})</Label>
                      <Input type="number" step="any" min="0" required value={trfRate} onChange={(e) => setTrfRate(e.target.value)} />
                    </div>
                  ) : null}
                  <div className="space-y-1.5">
                    <Label>Description</Label>
                    <Input required placeholder="Withdraw salary to cash pool" value={trfDesc} onChange={(e) => setTrfDesc(e.target.value)} />
                  </div>
                  <DialogFooter>
                    <Button type="submit" disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Execute Transfer
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          ) : null}

          {canManageAccounts ? (
            <Dialog open={addOpen} onOpenChange={setAddOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-4 w-4" />
                  Add Account
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>New Financial Account</DialogTitle>
                  <DialogDescription>
                    Opening balances greater than zero post a balanced entry against opening equity.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleAddAccount} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>Account name</Label>
                    <Input required placeholder="CRDB Bank TZS" value={accName} onChange={(e) => setAccName(e.target.value)} />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Account type</Label>
                      <Select
                        value={accType}
                        onValueChange={(v) => {
                          const next = v as FinancialAccountType;
                          setAccType(next);
                          if (next === "crypto") {
                            setAccCurrency(declaredCryptos?.[0] ?? "BTC");
                            setAccIcon("crypto_btc");
                          } else if (next === "payment_platform") {
                            if (isCryptoCurrency(accCurrency)) setAccCurrency(baseCurrency);
                            setAccIcon("plat_stripe");
                          } else if (next === "business_account") {
                            if (isCryptoCurrency(accCurrency)) setAccCurrency(baseCurrency);
                            setAccIcon("plat_business");
                          } else if (next === "mobile_money") {
                            if (isCryptoCurrency(accCurrency)) setAccCurrency(baseCurrency);
                            setAccIcon("mobile");
                          } else if (isCryptoCurrency(accCurrency)) {
                            setAccCurrency(baseCurrency);
                          }
                        }}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {allowedTypes.map((t) => (
                            <SelectItem key={t} value={t}>
                              {ACCOUNT_TYPE_LABELS[t]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>{accType === "crypto" ? "Crypto asset" : "Currency"}</Label>
                      <Select value={accCurrency} onValueChange={setAccCurrency}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {(accType === "crypto"
                            ? declaredCryptos && declaredCryptos.length > 0
                              ? declaredCryptos
                              : ["BTC", "ETH", "USDT"]
                            : declaredCurrencies && declaredCurrencies.length > 0
                              ? declaredCurrencies
                              : [baseCurrency]
                          )
                            .map((code) => CURRENCIES[code] ?? { code, name: code, symbol: code, decimals: 2, isCrypto: accType === "crypto" })
                            .map((c) => (
                              <SelectItem key={c.code} value={c.code}>
                                {c.code} — {c.name}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Opening balance</Label>
                    <Input type="number" step="any" min="0" value={accOpening} onChange={(e) => setAccOpening(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Description (optional)</Label>
                    <Input value={accDesc} onChange={(e) => setAccDesc(e.target.value)} placeholder="Primary salary checking account" />
                  </div>
                  {accType !== "crypto" ? (
                    <div className="rounded-xl border border-border bg-secondary/30 p-3 space-y-3">
                      <div className="flex items-center justify-between gap-3">
                        <div>
                          <p className="text-sm font-medium leading-tight">Auto-deduct monthly charge</p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Automatically record bank maintenance fees on your chosen day.
                          </p>
                        </div>
                        <Switch
                          checked={accMonthlyFeeEnabled}
                          onCheckedChange={setAccMonthlyFeeEnabled}
                        />
                      </div>
                      {accMonthlyFeeEnabled ? (
                        <div className="space-y-2.5 pt-1 border-t border-border/70">
                          <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <Label className="text-xs">Fee amount ({accCurrency})</Label>
                              <Input
                                type="number"
                                step="any"
                                min="0.01"
                                required
                                placeholder="e.g. 5000"
                                value={accMonthlyFeeAmount}
                                onChange={(e) => setAccMonthlyFeeAmount(e.target.value)}
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-xs">Deduction day</Label>
                              <Select value={accMonthlyFeeDay} onValueChange={setAccMonthlyFeeDay}>
                                <SelectTrigger><SelectValue /></SelectTrigger>
                                <SelectContent>
                                  {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((d) => (
                                    <SelectItem key={d} value={d}>Day {d}</SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          </div>
                          <div className="space-y-1">
                            <Label className="text-xs">Charge description</Label>
                            <Input
                              value={accMonthlyFeeDesc}
                              onChange={(e) => setAccMonthlyFeeDesc(e.target.value)}
                              placeholder="Monthly bank maintenance fee"
                            />
                            <p className="text-[10px] text-muted-foreground">
                              Days 29–31 deduct on the last day of shorter months.
                            </p>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                  <div className="space-y-1.5">
                    <Label>Icon</Label>
                    <IconPicker
                      key={accType}
                      value={accIcon}
                      onChange={setAccIcon}
                      countryCode={countryCode}
                      hideCrypto={hideCrypto}
                      defaultCategory={
                        accType === "payment_platform" || accType === "business_account"
                          ? "platforms"
                          : accType === "mobile_money"
                            ? "mobile_money"
                            : accType === "crypto"
                              ? "crypto"
                              : accType === "bank"
                                ? "local_banks"
                                : "finance"
                      }
                    />
                  </div>
                  <DialogFooter>
                    <Button type="submit" disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Create Account
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          ) : null}
        </div>
      </div>

      <Tabs defaultValue="fiat">
        <TabsList>
          <TabsTrigger value="fiat">
            <Landmark className="h-4 w-4 mr-1.5" />
            Accounts ({fiatAccounts.length})
          </TabsTrigger>
          {!hideCrypto ? (
            <TabsTrigger value="crypto">
              <Coins className="h-4 w-4 mr-1.5" />
              Crypto ({cryptoAccounts.length})
            </TabsTrigger>
          ) : null}
          {!hideFx ? (
            <TabsTrigger value="rates">
              <ArrowLeftRight className="h-4 w-4 mr-1.5" />
              FX Rates ({exchangeRates.length})
            </TabsTrigger>
          ) : null}
        </TabsList>

        <TabsContent value="fiat">
          <Card>
            <CardHeader>
              <CardTitle>Accounts</CardTitle>
              <CardDescription>Click any account to view its detailed statement, transactions, or edit/delete it.</CardDescription>
            </CardHeader>
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Account</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Currency</TableHead>
                    <TableHead className="text-right">Balance</TableHead>
                    <TableHead className="text-right">{baseCurrency} Equivalent</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {fiatAccounts.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={5} className="text-center text-muted-foreground py-8">
                        No accounts yet. Add your first bank, mobile money, or cash account.
                      </TableCell>
                    </TableRow>
                  ) : (
                    fiatAccounts.map((acc) => {
                      const conv = convertAmount(acc.balance, acc.currency, baseCurrency, exchangeRates);
                      return (
                        <TableRow
                          key={acc.id}
                          onClick={() => setStmtAccountId(acc.id)}
                          className="cursor-pointer hover:bg-secondary/60 transition-colors"
                        >
                          <TableCell className="font-medium">
                            <div className="flex items-center gap-2">
                              <EnvelopeIcon name={acc.icon || (acc.is_cash_pool ? "coins" : "bank")} className="h-4 w-4 text-primary shrink-0" />
                              <div>
                                <p>{acc.name}</p>
                                {acc.description ? (
                                  <p className="text-xs text-muted-foreground font-normal">{acc.description}</p>
                                ) : null}
                                {acc.monthly_fee_enabled && Number(acc.monthly_fee_amount) > 0 && acc.monthly_fee_day ? (
                                  <p className="text-[11px] text-muted-foreground font-normal mt-0.5 tabular-nums">
                                    Auto fee: {formatMoney(acc.monthly_fee_amount ?? 0, acc.currency)} · Day {acc.monthly_fee_day}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant={acc.is_cash_pool ? "info" : "secondary"}>
                              {ACCOUNT_TYPE_LABELS[acc.account_type]}
                            </Badge>
                          </TableCell>
                          <TableCell>{acc.currency}</TableCell>
                          <TableCell className="text-right">
                            <ForeignAmount
                              amount={acc.balance}
                              currency={acc.currency}
                              baseCurrency={baseCurrency}
                              ratesToBase={liveRatesToBase}
                              align="right"
                              amountClassName="font-semibold"
                            />
                          </TableCell>
                          <TableCell className="text-right tabular-nums text-muted-foreground">
                            {conv
                              ? formatMoney(conv.converted, baseCurrency)
                              : liveRatesToBase[acc.currency.toUpperCase()]
                                ? formatMoney(
                                    Number(acc.balance) * (liveRatesToBase[acc.currency.toUpperCase()] ?? 0),
                                    baseCurrency
                                  )
                                : "Rate needed"}
                          </TableCell>
                        </TableRow>
                      );
                    })
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="crypto">
          <Card>
            <CardHeader>
              <CardTitle>Crypto Wallets &amp; Holdings</CardTitle>
              <CardDescription>
                Crypto quantities are never merged into fiat balances without an explicit conversion.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Wallet</TableHead>
                    <TableHead>Asset</TableHead>
                    <TableHead className="text-right">Quantity</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {cryptoAccounts.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={3} className="text-center text-muted-foreground py-8">
                        No crypto wallets added.
                      </TableCell>
                    </TableRow>
                  ) : (
                    cryptoAccounts.map((acc) => (
                      <TableRow
                        key={acc.id}
                        onClick={() => setStmtAccountId(acc.id)}
                        className="cursor-pointer hover:bg-secondary/60 transition-colors"
                      >
                        <TableCell className="font-medium">{acc.name}</TableCell>
                        <TableCell><Badge variant="outline">{acc.currency}</Badge></TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">
                          {formatMoney(acc.balance, acc.currency)}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="rates">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Exchange Rates</CardTitle>
                <CardDescription>Manual household conversion rates preserved historically.</CardDescription>
              </div>
              {canManageAccounts ? (
                <Dialog open={fxOpen} onOpenChange={setFxOpen}>
                  <DialogTrigger asChild>
                    <Button size="sm">
                      <Plus className="h-4 w-4" />
                      Add Rate
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Record Exchange Rate</DialogTitle>
                      <DialogDescription>Specify how many units of Quote currency equal 1 unit of Base currency.</DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleAddFxRate} className="space-y-4">
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label>Base (1 unit)</Label>
                          <Select value={fxBase} onValueChange={setFxBase}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {Object.keys(CURRENCIES).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label>Quote</Label>
                          <Select value={fxQuote} onValueChange={setFxQuote}>
                            <SelectTrigger><SelectValue /></SelectTrigger>
                            <SelectContent>
                              {Object.keys(CURRENCIES).map((c) => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <div className="space-y-1.5">
                        <Label>Rate (1 {fxBase} = ? {fxQuote})</Label>
                        <Input type="number" step="any" min="0" required value={fxRate} onChange={(e) => setFxRate(e.target.value)} />
                      </div>
                      <DialogFooter>
                        <Button type="submit" disabled={busy}>
                          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                          Save Rate
                        </Button>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              ) : null}
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Pair</TableHead>
                    <TableHead className="text-right">Rate</TableHead>
                    <TableHead>Source</TableHead>
                    <TableHead>Effective</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {exchangeRates.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={4} className="text-center text-muted-foreground py-8">
                        No exchange rates recorded yet.
                      </TableCell>
                    </TableRow>
                  ) : (
                    exchangeRates.map((r) => (
                      <TableRow key={r.id}>
                        <TableCell className="font-medium">
                          1 {r.base_currency} → {r.quote_currency}
                        </TableCell>
                        <TableCell className="text-right tabular-nums font-semibold">{r.rate}</TableCell>
                        <TableCell><Badge variant="secondary">{r.source}</Badge></TableCell>
                        <TableCell className="text-muted-foreground">{formatShortDate(r.effective_at)}</TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <EntityStatementDialog
        open={Boolean(stmtAccountId)}
        onOpenChange={(o) => {
          if (!o) setStmtAccountId(null);
        }}
        householdId={householdId}
        kind="account"
        entityId={stmtAccountId}
        refreshKey={stmtRefreshKey}
        canEdit={canManageAccounts}
        canDelete={canManageAccounts && !selectedStmtAccount?.is_cash_pool}
        deleteLabel="Delete / Archive"
        editLabel="Edit Account"
        onEdit={openEditSelectedAccount}
        onDelete={handleDeleteSelectedAccount}
        deleteBusy={busy}
      />

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Account</DialogTitle>
            <DialogDescription>Update the display name, type, or description.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveAccountEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Account name</Label>
              <Input required value={editName} onChange={(e) => setEditName(e.target.value)} />
            </div>
            {!selectedStmtAccount?.is_cash_pool ? (
              <div className="space-y-1.5">
                <Label>Account type</Label>
                <Select value={editType} onValueChange={(v) => setEditType(v as FinancialAccountType)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {allowedTypes.map((t) => (
                      <SelectItem key={t} value={t}>
                        {ACCOUNT_TYPE_LABELS[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label>Description (optional)</Label>
              <Input value={editDesc} onChange={(e) => setEditDesc(e.target.value)} />
            </div>
            {!selectedStmtAccount?.is_cash_pool && editType !== "crypto" ? (
              <div className="rounded-xl border border-border bg-secondary/30 p-3 space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium leading-tight">Auto-deduct monthly charge</p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Deduct automatically each month on your selected date.
                    </p>
                  </div>
                  <Switch
                    checked={editMonthlyFeeEnabled}
                    onCheckedChange={setEditMonthlyFeeEnabled}
                  />
                </div>
                {editMonthlyFeeEnabled ? (
                  <div className="space-y-2.5 pt-1 border-t border-border/70">
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <Label className="text-xs">Fee amount ({selectedStmtAccount?.currency ?? baseCurrency})</Label>
                        <Input
                          type="number"
                          step="any"
                          min="0.01"
                          required
                          placeholder="e.g. 5000"
                          value={editMonthlyFeeAmount}
                          onChange={(e) => setEditMonthlyFeeAmount(e.target.value)}
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-xs">Deduction day</Label>
                        <Select value={editMonthlyFeeDay} onValueChange={setEditMonthlyFeeDay}>
                          <SelectTrigger><SelectValue /></SelectTrigger>
                          <SelectContent>
                            {Array.from({ length: 31 }, (_, i) => String(i + 1)).map((d) => (
                              <SelectItem key={d} value={d}>Day {d}</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Charge description</Label>
                      <Input
                        value={editMonthlyFeeDesc}
                        onChange={(e) => setEditMonthlyFeeDesc(e.target.value)}
                        placeholder="Monthly bank maintenance fee"
                      />
                      {selectedStmtAccount?.monthly_fee_last_charged_month ? (
                        <p className="text-[10px] text-muted-foreground">
                          Last charged: {selectedStmtAccount.monthly_fee_last_charged_month}
                        </p>
                      ) : (
                        <p className="text-[10px] text-muted-foreground">
                          Days 29–31 deduct on the last day of shorter months.
                        </p>
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div className="space-y-1.5">
              <Label>Icon</Label>
              <IconPicker
                value={editIcon}
                onChange={setEditIcon}
                countryCode={countryCode}
                hideCrypto={hideCrypto}
                defaultCategory={
                  editType === "payment_platform" || editType === "business_account"
                    ? "platforms"
                    : editType === "mobile_money"
                      ? "mobile_money"
                      : editType === "crypto"
                        ? "crypto"
                        : editType === "bank"
                          ? "local_banks"
                          : "finance"
                }
              />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Save Changes
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
