"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Lock, Receipt, TrendingUp, Users } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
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
import { ForeignAmount } from "@/components/finance/foreign-amount";
import { EnvelopeIcon, IconPicker } from "@/components/envelopes/envelope-icons";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { CURRENCIES, formatMoney } from "@/lib/finance/money";
import { dateInputToIso, getLocalTodayDate } from "@/lib/utils";

interface QuickOptionsPayload {
  baseCurrency: string;
  declaredCurrencies: string[];
  requireBankCharges?: boolean;
  canRecordExpense: boolean;
  canRecordIncome: boolean;
  liveRatesToBase: Record<string, number>;
  envelopes: Array<{ id: string; name: string; currency: string; balance: string }>;
  accounts: Array<{
    id: string;
    ledger_account_id: string;
    name: string;
    currency: string;
    is_cash_pool: boolean;
    balance: string;
  }>;
}

interface QuickEntryDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  mode: "expense" | "income";
  onModeChange: (mode: "expense" | "income") => void;
  householdId: string;
  userId: string;
  baseCurrency: string;
}

export function QuickEntryDialog({
  open,
  onOpenChange,
  mode,
  onModeChange,
  householdId,
  userId,
  baseCurrency,
}: QuickEntryDialogProps) {
  const router = useRouter();
  const [options, setOptions] = useState<QuickOptionsPayload | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  // Expense form state
  const [expSourceMode, setExpSourceMode] = useState<"envelope" | "account" | "foreign">("envelope");
  const [expEnvelopeId, setExpEnvelopeId] = useState("");
  const [expAccountLedgerId, setExpAccountLedgerId] = useState("");
  const [expForeignCcy, setExpForeignCcy] = useState(baseCurrency);
  const [expAmount, setExpAmount] = useState("");
  const [expDesc, setExpDesc] = useState("");
  const [expMerchant, setExpMerchant] = useState("");
  const [expCategory, setExpCategory] = useState("");
  const [expIcon, setExpIcon] = useState("receipt");
  const [showExpIcons, setShowExpIcons] = useState(false);
  const [expMethod, setExpMethod] = useState("cash");
  const [expFee, setExpFee] = useState("");

  // Income form state
  const [incKind, setIncKind] = useState<"household" | "side">("household");
  const [incAccountId, setIncAccountId] = useState("");
  const [incCurrency, setIncCurrency] = useState(baseCurrency);
  const [incAmount, setIncAmount] = useState("");
  const [incDesc, setIncDesc] = useState("");
  const [incDate, setIncDate] = useState(getLocalTodayDate);
  const [incFreq, setIncFreq] = useState("one_time");
  const [incShared, setIncShared] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoading(true);
    fetch(`/api/quick-entry/options?householdId=${encodeURIComponent(householdId)}`)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: QuickOptionsPayload | null) => {
        if (!active || !data) return;
        setOptions(data);
        setExpEnvelopeId((prev) => prev || data.envelopes[0]?.id || "");
        setExpAccountLedgerId((prev) => prev || data.accounts[0]?.ledger_account_id || "");
        setExpForeignCcy(
          data.declaredCurrencies.find((c) => c !== data.baseCurrency) ?? data.baseCurrency
        );
        if (data.envelopes.length === 0) {
          setExpSourceMode(data.accounts.length > 0 ? "account" : "foreign");
        }
        setIncAccountId((prev) => prev || data.accounts[0]?.id || "");
        setIncCurrency(data.baseCurrency);
        if (!data.canRecordIncome || data.accounts.length === 0) {
          setIncKind("side");
        }
      })
      .catch(() => {
        if (active) toast.error("Could not load accounts and envelopes.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [open, householdId]);

  const effectiveBase = options?.baseCurrency ?? baseCurrency;
  const declared = options?.declaredCurrencies ?? [effectiveBase];
  const rates = options?.liveRatesToBase ?? {};
  const envelopes = options?.envelopes ?? [];
  const accounts = options?.accounts ?? [];

  const selectedExpEnv = envelopes.find((e) => e.id === expEnvelopeId);
  const selectedExpAcc = accounts.find((a) => a.ledger_account_id === expAccountLedgerId);
  const activeExpCurrency =
    expSourceMode === "envelope"
      ? selectedExpEnv?.currency ?? effectiveBase
      : expSourceMode === "account"
        ? selectedExpAcc?.currency ?? effectiveBase
        : expForeignCcy;

  const selectedIncAcc = accounts.find((a) => a.id === incAccountId);
  const activeIncCurrency =
    incKind === "household" ? selectedIncAcc?.currency ?? effectiveBase : incCurrency;

  async function handleSubmitExpense(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Number(expAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.error("Enter a valid positive amount.");
      return;
    }

    setBusy(true);
    try {
      const requireFee = Boolean(options?.requireBankCharges);
      if (expSourceMode === "account" && requireFee && expFee.trim() === "") {
        toast.error("Enter bank charges (use 0 if no fee applies).");
        setBusy(false);
        return;
      }
      const engine = new FinancialEngine(createClient());
      const expenseId = await engine.recordExpense({
        householdId,
        envelopeId: expSourceMode === "envelope" ? expEnvelopeId || null : null,
        sourceLedgerAccountId: expSourceMode === "account" ? expAccountLedgerId || null : null,
        amount: numericAmount,
        currency: activeExpCurrency,
        description: expDesc.trim() || "Quick expense",
        merchantName: expMerchant.trim() || null,
        category: expCategory.trim() || null,
        paymentMethod: expMethod,
        feeAmount:
          expSourceMode === "account"
            ? expFee.trim() === ""
              ? requireFee
                ? null
                : 0
              : Number(expFee)
            : 0,
      });
      if (expIcon && expIcon !== "receipt") {
        await createClient().from("expenses").update({ icon: expIcon }).eq("id", expenseId);
      }
      toast.success("Expense recorded to ledger");
      setExpAmount("");
      setExpDesc("");
      setExpMerchant("");
      setExpCategory("");
      setExpIcon("receipt");
      setShowExpIcons(false);
      setExpFee("");
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record expense");
    } finally {
      setBusy(false);
    }
  }

  async function handleSubmitIncome(e: React.FormEvent) {
    e.preventDefault();
    const numericAmount = Number(incAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      toast.error("Enter a valid positive amount.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      if (incKind === "household") {
        if (!selectedIncAcc) {
          toast.error("Select a destination account.");
          return;
        }
        const engine = new FinancialEngine(supabase);
        await engine.recordIncome({
          householdId,
          destinationAccountId: selectedIncAcc.id,
          amount: numericAmount,
          currency: selectedIncAcc.currency,
          description: incDesc.trim() || "Household income",
          occurredAt: dateInputToIso(incDate),
        });
        toast.success("Household income recorded");
      } else {
        const { error } = await supabase.from("side_incomes").insert({
          household_id: householdId,
          owner_user_id: userId,
          source_name: incDesc.trim() || "Side income",
          amount: numericAmount,
          currency: incCurrency,
          frequency: incFreq,
          is_shared_with_household: incShared,
          received_at: dateInputToIso(incDate),
        });
        if (error) throw new Error(error.message);
        toast.success(incShared ? "Shared side income added" : "Private side income saved");
      }

      setIncAmount("");
      setIncDesc("");
      setIncDate(getLocalTodayDate());
      setIncShared(false);
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record income");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Quick Add</DialogTitle>
          <DialogDescription>
            Log an expense or income directly from anywhere in Vellum.
          </DialogDescription>
        </DialogHeader>

        {loading && !options ? (
          <div className="flex items-center justify-center py-8 text-sm text-muted-foreground gap-2">
            <Loader2 className="h-4 w-4 animate-spin" />
            Loading accounts &amp; envelopes...
          </div>
        ) : (
          <Tabs
            value={mode}
            onValueChange={(v) => onModeChange(v === "income" ? "income" : "expense")}
            className="space-y-4"
          >
            <TabsList className="grid w-full grid-cols-2">
              <TabsTrigger value="expense" className="gap-1.5">
                <Receipt className="h-4 w-4" />
                Expense
              </TabsTrigger>
              <TabsTrigger value="income" className="gap-1.5">
                <TrendingUp className="h-4 w-4" />
                Income
              </TabsTrigger>
            </TabsList>

            {/* Quick Expense Form */}
            <TabsContent value="expense">
              {options && !options.canRecordExpense ? (
                <p className="text-xs text-muted-foreground py-4 text-center">
                  Your current role does not have permission to record expenses.
                </p>
              ) : (
                <form onSubmit={handleSubmitExpense} className="space-y-3.5">
                  <div className="space-y-1.5">
                    <Label className="text-xs">Pay from</Label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "envelope", label: "Envelope", disabled: envelopes.length === 0 },
                          { id: "account", label: "Account", disabled: accounts.length === 0 },
                          { id: "foreign", label: "Foreign FX", disabled: false },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={opt.disabled}
                          onClick={() => setExpSourceMode(opt.id)}
                          className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                            expSourceMode === opt.id
                              ? "border-primary bg-accent/60 text-accent-foreground"
                              : "border-border hover:bg-secondary/60 text-muted-foreground"
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {expSourceMode === "envelope" && envelopes.length > 0 ? (
                    <div className="space-y-1.5">
                      <Label>Envelope</Label>
                      <Select value={expEnvelopeId} onValueChange={setExpEnvelopeId}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {envelopes.map((env) => (
                            <SelectItem key={env.id} value={env.id}>
                              {env.name} ({formatMoney(env.balance, env.currency)})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : null}

                  {expSourceMode === "account" && accounts.length > 0 ? (
                    <div className="space-y-1.5">
                      <Label>Account</Label>
                      <Select value={expAccountLedgerId} onValueChange={setExpAccountLedgerId}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {accounts.map((acc) => (
                            <SelectItem key={acc.ledger_account_id} value={acc.ledger_account_id}>
                              {acc.name} ({acc.currency})
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <p className="text-[11px] text-muted-foreground">
                        Direct from account — no envelope required.
                      </p>
                    </div>
                  ) : null}

                  {expSourceMode === "foreign" ? (
                    <div className="space-y-1.5">
                      <Label>Currency</Label>
                      <Select value={expForeignCcy} onValueChange={setExpForeignCcy}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {declared.map((code) => (
                            <SelectItem key={code} value={code}>
                              {code} — {CURRENCIES[code]?.name ?? code}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : null}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="qe-exp-amt">Amount ({activeExpCurrency})</Label>
                      <Input
                        id="qe-exp-amt"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        required
                        placeholder="0.00"
                        value={expAmount}
                        onChange={(e) => setExpAmount(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Method</Label>
                      <Select value={expMethod} onValueChange={setExpMethod}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="cash">Cash</SelectItem>
                          <SelectItem value="card">Card</SelectItem>
                          <SelectItem value="mobile_money">Mobile Money</SelectItem>
                          <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {Number(expAmount) > 0 && activeExpCurrency !== effectiveBase ? (
                    <div className="rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs flex items-center justify-between">
                      <span className="text-muted-foreground">Live equivalent</span>
                      <ForeignAmount
                        amount={expAmount}
                        currency={activeExpCurrency}
                        baseCurrency={effectiveBase}
                        ratesToBase={rates}
                        align="right"
                      />
                    </div>
                  ) : null}

                  {expSourceMode === "account" ? (
                    <div className="space-y-1.5">
                      <Label htmlFor="qe-exp-fee">
                        Bank Charges ({activeExpCurrency})
                        {options?.requireBankCharges ? (
                          <span className="text-destructive ml-1">*</span>
                        ) : null}
                      </Label>
                      <Input
                        id="qe-exp-fee"
                        type="number"
                        inputMode="decimal"
                        step="any"
                        min="0"
                        required={Boolean(options?.requireBankCharges)}
                        placeholder={options?.requireBankCharges ? "Required (0 if none)" : "0"}
                        value={expFee}
                        onChange={(e) => setExpFee(e.target.value)}
                      />
                    </div>
                  ) : null}

                  <div className="space-y-1.5">
                    <Label htmlFor="qe-exp-desc">Description</Label>
                    <Input
                      id="qe-exp-desc"
                      required
                      placeholder="e.g. Groceries run, fuel, electricity"
                      value={expDesc}
                      onChange={(e) => setExpDesc(e.target.value)}
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="qe-exp-merch">Merchant (optional)</Label>
                      <Input
                        id="qe-exp-merch"
                        placeholder="e.g. Shoppers Supermarket"
                        value={expMerchant}
                        onChange={(e) => setExpMerchant(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label htmlFor="qe-exp-cat">Category (optional)</Label>
                      <Input
                        id="qe-exp-cat"
                        placeholder="e.g. Bank fee, Fuel"
                        value={expCategory}
                        onChange={(e) => setExpCategory(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <Label className="flex items-center gap-1.5 text-xs">
                        <EnvelopeIcon name={expIcon} className="h-3.5 w-3.5 text-primary" />
                        Icon (optional)
                      </Label>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="h-6 px-2 text-xs"
                        onClick={() => setShowExpIcons((v) => !v)}
                      >
                        {showExpIcons ? "Hide" : "Pick icon"}
                      </Button>
                    </div>
                    {showExpIcons ? (
                      <IconPicker value={expIcon} onChange={setExpIcon} defaultCategory="food" />
                    ) : null}
                  </div>

                  <DialogFooter className="pt-2">
                    <Button type="submit" className="w-full" disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Record Expense
                    </Button>
                  </DialogFooter>
                </form>
              )}
            </TabsContent>

            {/* Quick Income Form */}
            <TabsContent value="income">
              <form onSubmit={handleSubmitIncome} className="space-y-3.5">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={!options?.canRecordIncome || accounts.length === 0}
                    onClick={() => setIncKind("household")}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      incKind === "household"
                        ? "border-primary bg-accent/60 text-accent-foreground"
                        : "border-border hover:bg-secondary/60 text-muted-foreground"
                    }`}
                  >
                    Household Income
                  </button>
                  <button
                    type="button"
                    onClick={() => setIncKind("side")}
                    className={`rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors cursor-pointer ${
                      incKind === "side"
                        ? "border-primary bg-accent/60 text-accent-foreground"
                        : "border-border hover:bg-secondary/60 text-muted-foreground"
                    }`}
                  >
                    Side Income
                  </button>
                </div>

                {incKind === "household" ? (
                  <div className="space-y-1.5">
                    <Label>Deposit into account</Label>
                    <Select value={incAccountId} onValueChange={setIncAccountId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {accounts.map((acc) => (
                          <SelectItem key={acc.id} value={acc.id}>
                            {acc.name} ({acc.currency})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Currency</Label>
                      <Select value={incCurrency} onValueChange={setIncCurrency}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {declared.map((code) => (
                            <SelectItem key={code} value={code}>
                              {code}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Frequency</Label>
                      <Select value={incFreq} onValueChange={setIncFreq}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="one_time">One-time</SelectItem>
                          <SelectItem value="weekly">Weekly</SelectItem>
                          <SelectItem value="biweekly">Biweekly</SelectItem>
                          <SelectItem value="monthly">Monthly</SelectItem>
                          <SelectItem value="quarterly">Quarterly</SelectItem>
                          <SelectItem value="annual">Annual</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="qe-inc-amt">Amount ({activeIncCurrency})</Label>
                    <Input
                      id="qe-inc-amt"
                      type="number"
                      inputMode="decimal"
                      step="any"
                      min="0"
                      required
                      placeholder="0.00"
                      value={incAmount}
                      onChange={(e) => setIncAmount(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="qe-inc-date">Date received</Label>
                    <Input
                      id="qe-inc-date"
                      type="date"
                      required
                      value={incDate}
                      onChange={(e) => setIncDate(e.target.value)}
                    />
                  </div>
                </div>

                {Number(incAmount) > 0 && activeIncCurrency !== effectiveBase ? (
                  <div className="rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs flex items-center justify-between">
                    <span className="text-muted-foreground">Live equivalent</span>
                    <ForeignAmount
                      amount={incAmount}
                      currency={activeIncCurrency}
                      baseCurrency={effectiveBase}
                      ratesToBase={rates}
                      align="right"
                    />
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <Label htmlFor="qe-inc-desc">
                    {incKind === "household" ? "Description" : "Source name"}
                  </Label>
                  <Input
                    id="qe-inc-desc"
                    required
                    placeholder={
                      incKind === "household" ? "e.g. Monthly salary" : "e.g. Consulting gig"
                    }
                    value={incDesc}
                    onChange={(e) => setIncDesc(e.target.value)}
                  />
                </div>

                {incKind === "side" ? (
                  <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/35 px-3 py-2.5">
                    <div className="flex items-center gap-2 text-xs">
                      {incShared ? (
                        <Users className="h-4 w-4 text-primary shrink-0" />
                      ) : (
                        <Lock className="h-4 w-4 text-muted-foreground shrink-0" />
                      )}
                      <div>
                        <p className="font-medium text-foreground">
                          {incShared ? "Shared with household" : "Private (only you)"}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          Toggle visibility anytime on /income
                        </p>
                      </div>
                    </div>
                    <Switch checked={incShared} onCheckedChange={setIncShared} />
                  </div>
                ) : null}

                <DialogFooter className="pt-2">
                  <Button type="submit" className="w-full" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {incKind === "household" ? "Post Income" : "Save Side Income"}
                  </Button>
                </DialogFooter>
              </form>
            </TabsContent>
          </Tabs>
        )}
      </DialogContent>
    </Dialog>
  );
}
