"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeftRight,
  CalendarClock,
  CheckCircle2,
  Coins,
  HandCoins,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
} from "lucide-react";
import { addMonths, format } from "date-fns";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Progress } from "@/components/ui/progress";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ENVELOPE_COLORS, ENVELOPE_ICONS, EnvelopeIcon } from "./envelope-icons";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { FIAT_CURRENCY_CODES, CURRENCIES, formatMoney, toDecimal } from "@/lib/finance/money";
import {
  calculateScheduledFunding,
  evaluatePeriodRollover,
  evaluatePoolFunding,
} from "@/lib/finance/calculators";
import type {
  EnvelopePriority,
  EnvelopeType,
  PaymentInterval,
  RolloverRule,
} from "@/lib/finance/types";
import {
  DEFAULT_HOUSEHOLD_MODULES,
  type HouseholdModules,
} from "@/lib/household/modules";
import { formatShortDate } from "@/lib/utils";

export interface EnvelopeListItem {
  id: string;
  ledger_account_id: string;
  name: string;
  description: string | null;
  icon: string;
  color: string;
  priority: EnvelopePriority;
  envelope_type: EnvelopeType;
  currency: string;
  monthly_target: string;
  rollover_rule: RolloverRule;
  scheduled_funding_enabled: boolean;
  available_balance: string;
  in_custody_balance: string;
  schedule: {
    target_payment_amount: string;
    payment_interval: PaymentInterval;
    custom_interval_months: number | null;
    next_payment_date: string;
    funding_start_date: string;
    monthly_contribution: string;
  } | null;
}

export interface ActiveBudgetPeriod {
  id: string;
  name: string;
  start_date: string;
  end_date: string;
  expected_funding: string;
  actual_funding: string;
  shortfall: string;
  is_early_allocation: boolean;
  allocated_at: string | null;
}

export interface CashPoolItem {
  id: string;
  ledger_account_id: string;
  currency: string;
  balance: string;
}

interface EnvelopesClientProps {
  householdId: string;
  baseCurrency: string;
  canManageEnvelopes: boolean;
  canAllocateBudget: boolean;
  canClosePeriod: boolean;
  canTransfer: boolean;
  enabledModules?: HouseholdModules;
  activePeriod: ActiveBudgetPeriod | null;
  cashPools: CashPoolItem[];
  envelopes: EnvelopeListItem[];
}

const PRIORITY_BADGE: Record<EnvelopePriority, { variant: "destructive" | "warning" | "secondary"; label: string }> = {
  essential: { variant: "destructive", label: "Essential" },
  important: { variant: "warning", label: "Important" },
  optional: { variant: "secondary", label: "Optional" },
};

export function EnvelopesClient({
  householdId,
  baseCurrency,
  canManageEnvelopes,
  canAllocateBudget,
  canClosePeriod,
  canTransfer,
  enabledModules = DEFAULT_HOUSEHOLD_MODULES,
  activePeriod,
  cashPools,
  envelopes,
}: EnvelopesClientProps) {
  const router = useRouter();
  const [filterType, setFilterType] = useState<"all" | EnvelopeType>("all");
  const [busy, setBusy] = useState(false);

  // Create envelope dialog
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [currency, setCurrency] = useState(baseCurrency);
  const [envelopeType, setEnvelopeType] = useState<EnvelopeType>("monthly");
  const [priority, setPriority] = useState<EnvelopePriority>("important");
  const [monthlyTarget, setMonthlyTarget] = useState("");
  const [rolloverRule, setRolloverRule] = useState<RolloverRule>("return_to_pool");
  const [icon, setIcon] = useState("wallet");
  const [color, setColor] = useState(ENVELOPE_COLORS[0]!);
  const [scheduledEnabled, setScheduledEnabled] = useState(false);
  const [targetPaymentAmount, setTargetPaymentAmount] = useState("");
  const [paymentInterval, setPaymentInterval] = useState<PaymentInterval>("yearly");
  const [customMonths, setCustomMonths] = useState("4");
  const [firstPaymentDate, setFirstPaymentDate] = useState(
    format(addMonths(new Date(), 12), "yyyy-MM-dd")
  );
  const [fundingStartDate, setFundingStartDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [monthlyContribution, setMonthlyContribution] = useState("");

  // Allocate dialog
  const [allocOpen, setAllocOpen] = useState(false);
  const [allocCurrency, setAllocCurrency] = useState(baseCurrency);
  const [isEarlyAlloc, setIsEarlyAlloc] = useState(false);
  const [allocAmounts, setAllocAmounts] = useState<Record<string, string>>({});

  // Close period dialog
  const [closeOpen, setCloseOpen] = useState(false);
  const defaultNextStart = activePeriod
    ? format(addMonths(new Date(activePeriod.start_date), 1), "yyyy-MM-dd")
    : format(addMonths(new Date(), 1), "yyyy-MM-dd");
  const defaultNextEnd = activePeriod
    ? format(addMonths(new Date(activePeriod.end_date), 1), "yyyy-MM-dd")
    : format(addMonths(new Date(), 2), "yyyy-MM-dd");
  const [nextPeriodName, setNextPeriodName] = useState(
    format(new Date(defaultNextStart), "MMMM yyyy")
  );
  const [nextStartDate, setNextStartDate] = useState(defaultNextStart);
  const [nextEndDate, setNextEndDate] = useState(defaultNextEnd);

  // Transfer between envelopes dialog
  const [trfOpen, setTrfOpen] = useState(false);
  const [trfFrom, setTrfFrom] = useState(envelopes[0]?.ledger_account_id ?? "");
  const [trfTo, setTrfTo] = useState(envelopes[1]?.ledger_account_id ?? "");
  const [trfAmount, setTrfAmount] = useState("");
  const [trfDesc, setTrfDesc] = useState("");

  const basePool = cashPools.find((p) => p.currency === baseCurrency);
  const poolBalance = basePool?.balance ?? "0";
  const baseEnvelopes = envelopes.filter((e) => e.currency === baseCurrency);
  const poolFunding = useMemo(
    () =>
      evaluatePoolFunding(
        poolBalance,
        baseEnvelopes.map((e) => e.monthly_target),
        baseCurrency
      ),
    [poolBalance, baseEnvelopes, baseCurrency]
  );

  const rolloverPreview = useMemo(
    () =>
      evaluatePeriodRollover(
        envelopes.map((e) => ({
          id: e.id,
          name: e.name,
          envelopeType: e.envelope_type,
          rolloverRule: e.rollover_rule,
          currency: e.currency,
          availableBalance: e.available_balance,
        }))
      ),
    [envelopes]
  );

  const selectedPool = cashPools.find((p) => p.currency === allocCurrency);
  const allocEnvelopesForCcy = envelopes.filter((e) => e.currency === allocCurrency);
  const allocTotal = allocEnvelopesForCcy.reduce(
    (acc, e) => acc.plus(toDecimal(allocAmounts[e.id] || 0)),
    toDecimal(0)
  );
  const allocPoolAvailable = toDecimal(selectedPool?.balance ?? 0);
  const allocOverPool = allocTotal.greaterThan(allocPoolAvailable);

  function openAllocateDialog() {
    const initial: Record<string, string> = {};
    for (const env of envelopes) {
      if (Number(env.monthly_target) > 0) initial[env.id] = String(Number(env.monthly_target));
    }
    setAllocAmounts(initial);
    setAllocCurrency(baseCurrency);
    setAllocOpen(true);
  }

  async function handleCreateEnvelope(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      await engine.createEnvelope({
        householdId,
        name,
        currency,
        envelopeType,
        priority,
        monthlyTarget: Number(monthlyTarget || 0),
        rolloverRule,
        icon,
        color,
        description: description || null,
        scheduledFundingEnabled: scheduledEnabled,
        targetPaymentAmount: scheduledEnabled ? Number(targetPaymentAmount) : null,
        paymentInterval,
        customIntervalMonths:
          scheduledEnabled && paymentInterval === "custom" ? Number(customMonths || 1) : null,
        firstPaymentDate: scheduledEnabled ? firstPaymentDate : null,
        fundingStartDate: scheduledEnabled ? fundingStartDate : null,
        monthlyContribution: scheduledEnabled
          ? Number(monthlyContribution || monthlyTarget || 0)
          : null,
      });
      toast.success("Envelope created");
      setCreateOpen(false);
      setName("");
      setDescription("");
      setMonthlyTarget("");
      setScheduledEnabled(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create envelope");
    } finally {
      setBusy(false);
    }
  }

  async function handleAllocate(e: React.FormEvent) {
    e.preventDefault();
    if (!activePeriod) return;
    if (allocOverPool) {
      toast.error("Allocation exceeds Monthly Cash Pool balance.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      await engine.allocateEnvelopes({
        householdId,
        budgetPeriodId: activePeriod.id,
        currency: allocCurrency,
        isEarly: isEarlyAlloc,
        allocations: allocEnvelopesForCcy
          .map((env) => ({
            envelope_id: env.id,
            amount: Number(allocAmounts[env.id] || 0),
          }))
          .filter((a) => a.amount > 0),
      });
      toast.success("Funds allocated from Monthly Cash Pool");
      setAllocOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Allocation failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleClosePeriod(e: React.FormEvent) {
    e.preventDefault();
    if (!activePeriod) return;
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      await engine.closeBudgetPeriod({
        householdId,
        budgetPeriodId: activePeriod.id,
        nextName: nextPeriodName,
        nextStartDate,
        nextEndDate,
      });
      toast.success("Period closed, eligible balances rolled back to Monthly Cash Pool");
      setCloseOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to close budget period");
    } finally {
      setBusy(false);
    }
  }

  async function handleTransfer(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      await engine.transferAccounts({
        householdId,
        fromLedgerAccountId: trfFrom,
        toLedgerAccountId: trfTo,
        amount: Number(trfAmount),
        txType: "envelope_transfer",
        description: trfDesc || "Envelope transfer",
      });
      toast.success("Envelope transfer recorded");
      setTrfOpen(false);
      setTrfAmount("");
      setTrfDesc("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Transfer failed");
    } finally {
      setBusy(false);
    }
  }

  const visibleEnvelopes =
    filterType === "all"
      ? envelopes
      : envelopes.filter((e) => e.envelope_type === filterType);

  const pageTitle =
    enabledModules.envelopes && enabledModules.budgets
      ? "Envelopes, Budgets & Cash Pool"
      : enabledModules.budgets && !enabledModules.envelopes
        ? "Budgets & Scheduled Funds"
        : "Envelopes & Monthly Cash Pool";
  const pageSubtitle =
    enabledModules.budgets && !enabledModules.envelopes
      ? "Set category spending limits, track upcoming scheduled payments, and manage monthly period rollovers."
      : "Allocate physical cash from the Monthly Cash Pool, monitor scheduled sinking funds, and manage period rollovers.";

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">{pageTitle}</h1>
          <p className="text-sm text-muted-foreground">{pageSubtitle}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {canTransfer && envelopes.length >= 2 ? (
            <Dialog open={trfOpen} onOpenChange={setTrfOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <ArrowLeftRight className="h-4 w-4" />
                  Transfer
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Transfer Between Envelopes</DialogTitle>
                  <DialogDescription>
                    Moving money between envelopes is recorded as a transfer — never as income or expense.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleTransfer} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>From envelope</Label>
                    <Select value={trfFrom} onValueChange={setTrfFrom}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {envelopes.map((e) => (
                          <SelectItem key={e.ledger_account_id} value={e.ledger_account_id}>
                            {e.name} ({formatMoney(e.available_balance, e.currency)})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>To envelope</Label>
                    <Select value={trfTo} onValueChange={setTrfTo}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {envelopes.map((e) => (
                          <SelectItem key={e.ledger_account_id} value={e.ledger_account_id}>
                            {e.name} ({e.currency})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Amount</Label>
                    <Input type="number" step="any" min="0" required value={trfAmount} onChange={(e) => setTrfAmount(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Reason</Label>
                    <Input required placeholder="Rebalance grocery surplus to utilities" value={trfDesc} onChange={(e) => setTrfDesc(e.target.value)} />
                  </div>
                  <DialogFooter>
                    <Button type="submit" disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Transfer Funds
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          ) : null}

          {canManageEnvelopes ? (
            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-4 w-4" />
                  New Envelope
                </Button>
              </DialogTrigger>
              <DialogContent className="max-w-xl">
                <DialogHeader>
                  <DialogTitle>Create Budget Envelope</DialogTitle>
                  <DialogDescription>
                    Choose monthly spending, accumulation (sinking fund), or flexible rules.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleCreateEnvelope} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Name</Label>
                      <Input required placeholder="Groceries" value={name} onChange={(e) => setName(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Currency</Label>
                      <Select value={currency} onValueChange={setCurrency}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {FIAT_CURRENCY_CODES.map((c) => (
                            <SelectItem key={c} value={c}>
                              {c} — {CURRENCIES[c]?.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <Label>Type</Label>
                      <Select
                        value={envelopeType}
                        onValueChange={(v) => {
                          const t = v as EnvelopeType;
                          setEnvelopeType(t);
                          setRolloverRule(t === "monthly" ? "return_to_pool" : "keep_in_envelope");
                        }}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="monthly">Monthly Spending</SelectItem>
                          <SelectItem value="accumulation">Accumulation</SelectItem>
                          <SelectItem value="flexible">Flexible</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Priority</Label>
                      <Select value={priority} onValueChange={(v) => setPriority(v as EnvelopePriority)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="essential">Essential</SelectItem>
                          <SelectItem value="important">Important</SelectItem>
                          <SelectItem value="optional">Optional</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-1.5">
                      <Label>Rollover Rule</Label>
                      <Select value={rolloverRule} onValueChange={(v) => setRolloverRule(v as RolloverRule)}>
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          <SelectItem value="return_to_pool">Return to Pool</SelectItem>
                          <SelectItem value="keep_in_envelope">Keep in Envelope</SelectItem>
                          <SelectItem value="custom">Custom</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Monthly funding target</Label>
                      <Input type="number" step="any" min="0" placeholder="0" value={monthlyTarget} onChange={(e) => setMonthlyTarget(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Description (optional)</Label>
                      <Input placeholder="Weekly market & pantry" value={description} onChange={(e) => setDescription(e.target.value)} />
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Icon</Label>
                    <div className="flex flex-wrap gap-1.5">
                      {ENVELOPE_ICONS.map((item) => {
                        const Icon = item.icon;
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => setIcon(item.key)}
                            className={`flex h-9 w-9 items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                              icon === item.key
                                ? "border-primary bg-accent text-accent-foreground"
                                : "border-border text-muted-foreground hover:bg-secondary"
                            }`}
                            title={item.label}
                          >
                            <Icon className="h-4 w-4" />
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label>Colour</Label>
                    <div className="flex flex-wrap gap-2">
                      {ENVELOPE_COLORS.map((hex) => (
                        <button
                          key={hex}
                          type="button"
                          onClick={() => setColor(hex)}
                          className={`h-7 w-7 rounded-full border-2 cursor-pointer transition-transform ${
                            color === hex ? "border-foreground scale-110" : "border-transparent"
                          }`}
                          style={{ backgroundColor: hex }}
                          aria-label={`Select color ${hex}`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="rounded-xl border border-border p-4 space-y-3 bg-secondary/30">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-sm font-medium">Enable Scheduled Funding</p>
                        <p className="text-xs text-muted-foreground">
                          Track target payment cycles, expected balance, and shortfalls.
                        </p>
                      </div>
                      <Switch checked={scheduledEnabled} onCheckedChange={setScheduledEnabled} />
                    </div>

                    {scheduledEnabled ? (
                      <div className="space-y-3 pt-2 border-t border-border">
                        <div className="grid grid-cols-2 gap-3">
                          <div className="space-y-1.5">
                            <Label>Target payment amount</Label>
                            <Input type="number" step="any" min="0" required value={targetPaymentAmount} onChange={(e) => setTargetPaymentAmount(e.target.value)} />
                          </div>
                          <div className="space-y-1.5">
                            <Label>Payment interval</Label>
                            <Select value={paymentInterval} onValueChange={(v) => setPaymentInterval(v as PaymentInterval)}>
                              <SelectTrigger><SelectValue /></SelectTrigger>
                              <SelectContent>
                                <SelectItem value="monthly">Monthly</SelectItem>
                                <SelectItem value="quarterly">Every 3 months</SelectItem>
                                <SelectItem value="semiannual">Every 6 months</SelectItem>
                                <SelectItem value="yearly">Yearly</SelectItem>
                                <SelectItem value="custom">Custom</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                        </div>

                        {paymentInterval === "custom" ? (
                          <div className="space-y-1.5">
                            <Label>Custom interval (months)</Label>
                            <Input type="number" min={1} value={customMonths} onChange={(e) => setCustomMonths(e.target.value)} />
                          </div>
                        ) : null}

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                          <div className="space-y-1.5">
                            <Label>First payment date</Label>
                            <Input type="date" required value={firstPaymentDate} onChange={(e) => setFirstPaymentDate(e.target.value)} />
                          </div>
                          <div className="space-y-1.5">
                            <Label>Funding start date</Label>
                            <Input type="date" required value={fundingStartDate} onChange={(e) => setFundingStartDate(e.target.value)} />
                          </div>
                          <div className="space-y-1.5">
                            <Label>Monthly contribution</Label>
                            <Input type="number" step="any" min="0" placeholder="Optional" value={monthlyContribution} onChange={(e) => setMonthlyContribution(e.target.value)} />
                          </div>
                        </div>
                      </div>
                    ) : null}
                  </div>

                  <DialogFooter>
                    <Button type="submit" disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Create Envelope
                    </Button>
                  </DialogFooter>
                </form>
              </DialogContent>
            </Dialog>
          ) : null}
        </div>
      </div>

      {/* Monthly Cash Pool & Active Period Card */}
      <Card className="border-primary/20">
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Coins className="h-5 w-5 text-primary" />
                Monthly Cash Pool
              </CardTitle>
              <CardDescription>
                {activePeriod
                  ? `Active period: ${activePeriod.name} (${formatShortDate(activePeriod.start_date)} – ${formatShortDate(activePeriod.end_date)})`
                  : "No active budget period found."}
              </CardDescription>
            </div>
            <div className="flex flex-wrap gap-2">
              {canAllocateBudget && activePeriod && envelopes.length > 0 ? (
                <Button size="sm" onClick={openAllocateDialog}>
                  <CheckCircle2 className="h-4 w-4" />
                  Allocate from Pool
                </Button>
              ) : null}
              {canClosePeriod && activePeriod ? (
                <Dialog open={closeOpen} onOpenChange={setCloseOpen}>
                  <DialogTrigger asChild>
                    <Button variant="outline" size="sm">
                      <RefreshCw className="h-4 w-4" />
                      Close Period &amp; Rollover
                    </Button>
                  </DialogTrigger>
                  <DialogContent>
                    <DialogHeader>
                      <DialogTitle>Close Budget Period</DialogTitle>
                      <DialogDescription>
                        Unused balances from monthly spending envelopes return to the Monthly Cash Pool via recorded rollover transactions. Accumulation envelopes and savings remain untouched.
                      </DialogDescription>
                    </DialogHeader>
                    <form onSubmit={handleClosePeriod} className="space-y-4">
                      <div className="rounded-lg border border-border p-3 space-y-2 text-xs">
                        <p className="font-semibold">Returning to Pool ({rolloverPreview.toReturn.length})</p>
                        {rolloverPreview.toReturn.length === 0 ? (
                          <p className="text-muted-foreground">No unused monthly balances to return.</p>
                        ) : (
                          rolloverPreview.toReturn.map((r) => (
                            <div key={r.id} className="flex justify-between">
                              <span>{r.name}</span>
                              <span className="font-semibold tabular-nums">{formatMoney(r.amount, r.currency)}</span>
                            </div>
                          ))
                        )}
                        <p className="font-semibold pt-2 border-t border-border">
                          Preserved ({rolloverPreview.preserved.length})
                        </p>
                        {rolloverPreview.preserved.length === 0 ? (
                          <p className="text-muted-foreground">None</p>
                        ) : (
                          rolloverPreview.preserved.map((p) => (
                            <div key={p.id} className="flex justify-between text-muted-foreground">
                              <span>{p.name}</span>
                              <span className="tabular-nums">{formatMoney(p.amount, p.currency)}</span>
                            </div>
                          ))
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <Label>Next period name</Label>
                        <Input required value={nextPeriodName} onChange={(e) => setNextPeriodName(e.target.value)} />
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div className="space-y-1.5">
                          <Label>Start date</Label>
                          <Input type="date" required value={nextStartDate} onChange={(e) => setNextStartDate(e.target.value)} />
                        </div>
                        <div className="space-y-1.5">
                          <Label>End date</Label>
                          <Input type="date" required value={nextEndDate} onChange={(e) => setNextEndDate(e.target.value)} />
                        </div>
                      </div>
                      <DialogFooter>
                        <Button type="submit" disabled={busy}>
                          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                          Confirm Rollover &amp; Open Next Period
                        </Button>
                      </DialogFooter>
                    </form>
                  </DialogContent>
                </Dialog>
              ) : null}
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-secondary/60 p-3">
              <p className="text-xs text-muted-foreground">Available in Pool</p>
              <p className="text-xl font-bold tabular-nums">{formatMoney(poolFunding.poolAvailable, baseCurrency)}</p>
            </div>
            <div className="rounded-lg bg-secondary/60 p-3">
              <p className="text-xs text-muted-foreground">Monthly Targets Required</p>
              <p className="text-xl font-bold tabular-nums">{formatMoney(poolFunding.totalRequired, baseCurrency)}</p>
            </div>
            <div className="rounded-lg bg-secondary/60 p-3">
              <p className="text-xs text-muted-foreground">Funding Shortfall</p>
              <p className={`text-xl font-bold tabular-nums ${poolFunding.shortfall.greaterThan(0) ? "text-warning" : "text-success"}`}>
                {formatMoney(poolFunding.shortfall, baseCurrency)}
              </p>
            </div>
          </div>

          {!poolFunding.isSufficient && poolFunding.totalRequired.greaterThan(0) ? (
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Pool funding shortfall</AlertTitle>
              <AlertDescription>
                Monthly Cash Pool is short by {formatMoney(poolFunding.shortfall, baseCurrency)} to fully fund all monthly targets. Prioritize <strong>Essential</strong> envelopes first — the system will never fabricate cash.
              </AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      {/* Allocate Dialog */}
      <Dialog open={allocOpen} onOpenChange={setAllocOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Allocate Funds from Monthly Cash Pool</DialogTitle>
            <DialogDescription>
              Verify actual cash received and allocate it across envelopes.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleAllocate} className="space-y-4">
            <div className="flex items-center justify-between rounded-lg bg-secondary/60 p-3 text-sm">
              <span>Pool available ({allocCurrency}):</span>
              <span className="font-bold tabular-nums">{formatMoney(allocPoolAvailable, allocCurrency)}</span>
            </div>

            <div className="flex items-center justify-between">
              <Label htmlFor="earlySwitch">Early salary allocation for next period?</Label>
              <Switch id="earlySwitch" checked={isEarlyAlloc} onCheckedChange={setIsEarlyAlloc} />
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {allocEnvelopesForCcy.map((env) => (
                <div key={env.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{env.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Target: {formatMoney(env.monthly_target, env.currency)}
                    </p>
                  </div>
                  <Input
                    type="number"
                    step="any"
                    min="0"
                    className="w-32 text-right tabular-nums"
                    value={allocAmounts[env.id] ?? ""}
                    onChange={(e) =>
                      setAllocAmounts((prev) => ({ ...prev, [env.id]: e.target.value }))
                    }
                  />
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between border-t border-border pt-3 text-sm">
              <span>Total allocation</span>
              <span className={`font-bold tabular-nums ${allocOverPool ? "text-destructive" : "text-primary"}`}>
                {formatMoney(allocTotal, allocCurrency)}
              </span>
            </div>

            {allocOverPool ? (
              <p className="text-xs text-destructive">
                Total exceeds available Monthly Cash Pool balance.
              </p>
            ) : null}

            <DialogFooter>
              <Button type="submit" disabled={busy || allocOverPool || allocTotal.lessThanOrEqualTo(0)}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Confirm Allocation
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Filter Tabs */}
      <Tabs value={filterType} onValueChange={(v) => setFilterType(v as "all" | EnvelopeType)}>
        <TabsList>
          <TabsTrigger value="all">All ({envelopes.length})</TabsTrigger>
          <TabsTrigger value="monthly">Monthly</TabsTrigger>
          <TabsTrigger value="accumulation">Accumulation</TabsTrigger>
          <TabsTrigger value="flexible">Flexible</TabsTrigger>
        </TabsList>
      </Tabs>

      {/* Envelope Grid */}
      {visibleEnvelopes.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center space-y-2">
            <p className="text-sm font-medium">No envelopes yet</p>
            <p className="text-xs text-muted-foreground">
              Create your first monthly spending or scheduled accumulation envelope to begin budgeting.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {visibleEnvelopes.map((env) => {
            const prio = PRIORITY_BADGE[env.priority];
            const target = Number(env.monthly_target);
            const bal = Number(env.available_balance);
            const custody = Number(env.in_custody_balance);
            const sched = env.schedule
              ? calculateScheduledFunding({
                  targetAmount: env.schedule.target_payment_amount,
                  currentBalance: env.available_balance,
                  currency: env.currency,
                  interval: env.schedule.payment_interval,
                  customIntervalMonths: env.schedule.custom_interval_months,
                  fundingStartDate: env.schedule.funding_start_date,
                  nextPaymentDate: env.schedule.next_payment_date,
                  configuredMonthlyContribution: env.schedule.monthly_contribution,
                })
              : null;

            const pct = sched
              ? Math.min(100, (bal / Math.max(1, Number(sched.targetAmount))) * 100)
              : target > 0
                ? Math.min(100, (bal / target) * 100)
                : 0;

            return (
              <Link key={env.id} href={`/envelopes/${env.id}`} className="block group">
                <Card className="h-full transition-shadow hover:shadow-md overflow-hidden">
                  <div className="h-1.5 w-full" style={{ backgroundColor: env.color }} />
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-white"
                          style={{ backgroundColor: env.color }}
                        >
                          <EnvelopeIcon name={env.icon} className="h-4 w-4" />
                        </div>
                        <div className="min-w-0">
                          <CardTitle className="truncate group-hover:text-primary transition-colors">
                            {env.name}
                          </CardTitle>
                          <p className="text-xs text-muted-foreground capitalize">
                            {env.envelope_type} · {env.rollover_rule.replace(/_/g, " ")}
                          </p>
                        </div>
                      </div>
                      <Badge variant={prio.variant}>{prio.label}</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-baseline justify-between">
                      <div>
                        <p className="text-xs text-muted-foreground">Available Balance</p>
                        <p className="text-xl font-bold tabular-nums">
                          {formatMoney(bal, env.currency)}
                        </p>
                      </div>
                      {custody > 0 ? (
                        <Badge variant="info" className="gap-1">
                          <HandCoins className="h-3 w-3" />
                          {formatMoney(custody, env.currency)} in custody
                        </Badge>
                      ) : null}
                    </div>

                    {(target > 0 || sched) ? (
                      <div className="space-y-1.5">
                        <Progress value={pct} />
                        <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                          <span>
                            {sched
                              ? `Target: ${formatMoney(sched.targetAmount, env.currency)}`
                              : `Monthly target: ${formatMoney(target, env.currency)}`}
                          </span>
                          <span>{Math.round(pct)}%</span>
                        </div>
                      </div>
                    ) : null}

                    {sched ? (
                      <div className="rounded-lg bg-secondary/60 p-2.5 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="flex items-center gap-1 text-muted-foreground">
                            <CalendarClock className="h-3.5 w-3.5" />
                            Due {formatShortDate(env.schedule!.next_payment_date)}
                          </span>
                          <Badge
                            variant={
                              sched.status === "funded"
                                ? "success"
                                : sched.status === "overdue"
                                  ? "destructive"
                                  : sched.status === "underfunded"
                                    ? "warning"
                                    : "info"
                            }
                            className="text-[10px]"
                          >
                            {sched.daysRemaining}d · {sched.status.replace("_", " ")}
                          </Badge>
                        </div>
                        {sched.fundingShortfall.greaterThan(0) ? (
                          <p className="text-warning font-medium tabular-nums">
                            Shortfall: {formatMoney(sched.fundingShortfall, env.currency)} (expected {formatMoney(sched.expectedByToday, env.currency)})
                          </p>
                        ) : null}
                      </div>
                    ) : bal < target && target > 0 ? (
                      <div className="flex items-center gap-1.5 text-xs text-warning">
                        <Lock className="h-3.5 w-3.5" />
                        Underfunded by {formatMoney(target - bal, env.currency)}
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
