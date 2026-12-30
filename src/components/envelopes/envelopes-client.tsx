"use client";

import { useEffect, useState, useMemo } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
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
  RotateCcw,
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
import { ENVELOPE_COLORS, EnvelopeIcon, IconPicker } from "./envelope-icons";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { FIAT_CURRENCY_CODES, CURRENCIES, formatMoney, toDecimal } from "@/lib/finance/money";
import {
  calculateScheduledFunding,
  computeSmartAllocation,
  evaluatePeriodPoolFunding,
  evaluatePeriodRollover,
  type SmartAllocationMode,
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
  allocated_this_period: string;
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

export interface RecentAllocationItem {
  id: string;
  amount: string;
  currency: string;
  description: string;
  occurred_at: string;
  initiated_by_name: string;
  envelope_count: number;
}

interface EnvelopesClientProps {
  householdId: string;
  baseCurrency: string;
  canManageEnvelopes: boolean;
  canAllocateBudget: boolean;
  canClosePeriod: boolean;
  canTransfer: boolean;
  canReverse?: boolean;
  enabledModules?: HouseholdModules;
  activePeriod: ActiveBudgetPeriod | null;
  cashPools: CashPoolItem[];
  envelopes: EnvelopeListItem[];
  recentAllocations?: RecentAllocationItem[];
  lastPeriodAllocations?: Record<string, number>;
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
  canReverse = false,
  enabledModules = DEFAULT_HOUSEHOLD_MODULES,
  activePeriod,
  cashPools,
  envelopes,
  recentAllocations = [],
  lastPeriodAllocations = {},
}: EnvelopesClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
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
  const [openingBalance, setOpeningBalance] = useState("");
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

  useEffect(() => {
    if (searchParams.get("action") === "transfer") {
      if (envelopes.length >= 2 && canTransfer) {
        setTrfOpen(true);
      } else if (canAllocateBudget || canManageEnvelopes) {
        setAllocOpen(true);
      }
      router.replace("/envelopes", { scroll: false });
    }
  }, [searchParams, envelopes.length, canTransfer, canAllocateBudget, canManageEnvelopes, router]);

  // Add existing physical cash modal
  const [existingOpen, setExistingOpen] = useState(false);
  const [existingEnvId, setExistingEnvId] = useState(
    envelopes.find((e) => e.envelope_type === "accumulation")?.id ?? envelopes[0]?.id ?? ""
  );
  const [existingAmount, setExistingAmount] = useState("");
  const [existingNote, setExistingNote] = useState("");
  const [existingDate, setExistingDate] = useState(format(new Date(), "yyyy-MM-dd"));

  // Revert allocation modal
  const [revertAlloc, setRevertAlloc] = useState<RecentAllocationItem | null>(null);
  const [revertReason, setRevertReason] = useState("Incorrect allocation");

  const basePool = cashPools.find((p) => p.currency === baseCurrency);
  const poolBalance = basePool?.balance ?? "0";
  const baseEnvelopes = envelopes.filter((e) => e.currency === baseCurrency);
  const poolFunding = useMemo(
    () =>
      evaluatePeriodPoolFunding(
        poolBalance,
        baseEnvelopes.map((e) => ({
          monthlyTarget: e.monthly_target,
          allocatedThisPeriod: e.allocated_this_period,
        })),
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
    const initial = computeSmartAllocation(
      poolBalance,
      envelopes
        .filter((e) => e.currency === baseCurrency)
        .map((e) => ({
          id: e.id,
          name: e.name,
          priority: e.priority,
          monthlyTarget: e.monthly_target,
          allocatedThisPeriod: e.allocated_this_period,
        })),
      "remaining",
      lastPeriodAllocations,
      baseCurrency
    );
    setAllocAmounts(initial);
    setAllocCurrency(baseCurrency);
    setAllocOpen(true);
  }

  function applyAutoFill(mode: SmartAllocationMode) {
    const filled = computeSmartAllocation(
      selectedPool?.balance ?? "0",
      allocEnvelopesForCcy.map((e) => ({
        id: e.id,
        name: e.name,
        priority: e.priority,
        monthlyTarget: e.monthly_target,
        allocatedThisPeriod: e.allocated_this_period,
      })),
      mode,
      lastPeriodAllocations,
      allocCurrency
    );
    setAllocAmounts(filled);
    toast.success(
      mode === "priority"
        ? "Auto-filled Essential envelopes first"
        : mode === "last_period"
          ? "Copied last month's allocation (capped to pool)"
          : "Auto-filled remaining targets"
    );
  }

  async function handleCreateEnvelope(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);
      const newEnvelopeId = await engine.createEnvelope({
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

      const openingAmt = Number(openingBalance || 0);
      if (openingAmt > 0) {
        await engine.recordEnvelopeOpeningBalance({
          householdId,
          envelopeId: newEnvelopeId,
          amount: openingAmt,
          description: `Existing physical cash balance for ${name.trim()}`,
        });
      }

      toast.success(
        openingAmt > 0
          ? "Envelope created with existing cash balance"
          : "Envelope created"
      );
      setCreateOpen(false);
      setName("");
      setDescription("");
      setMonthlyTarget("");
      setOpeningBalance("");
      setScheduledEnabled(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create envelope");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddExistingCash(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(existingAmount);
    if (!existingEnvId || !Number.isFinite(amt) || amt <= 0) {
      toast.error("Select an envelope and enter a positive cash amount.");
      return;
    }
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.recordEnvelopeOpeningBalance({
        householdId,
        envelopeId: existingEnvId,
        amount: amt,
        description: existingNote.trim() || undefined,
        occurredAt: new Date(`${existingDate}T12:00:00Z`).toISOString(),
      });
      toast.success("Existing cash balance recorded (pool & bank accounts untouched)");
      setExistingOpen(false);
      setExistingAmount("");
      setExistingNote("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record existing balance");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevertAllocation(e: React.FormEvent) {
    e.preventDefault();
    if (!revertAlloc) return;
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.reverseTransaction({
        householdId,
        transactionId: revertAlloc.id,
        reason: revertReason.trim() || "Reverted envelope allocation",
      });
      toast.success("Allocation reverted — funds returned to Monthly Cash Pool");
      setRevertAlloc(null);
      setRevertReason("Incorrect allocation");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to revert allocation");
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

          {canManageEnvelopes && envelopes.length > 0 ? (
            <Dialog open={existingOpen} onOpenChange={setExistingOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <HandCoins className="h-4 w-4" />
                  Add Existing Cash
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Add Existing Physical Cash</DialogTitle>
                  <DialogDescription>
                    Record money already sitting inside a physical envelope (especially accumulation envelopes). Posts against Opening Balance equity — does not touch your bank accounts or Monthly Cash Pool.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleAddExistingCash} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>Envelope</Label>
                    <Select value={existingEnvId} onValueChange={setExistingEnvId}>
                      <SelectTrigger><SelectValue placeholder="Choose envelope" /></SelectTrigger>
                      <SelectContent>
                        {envelopes.map((env) => (
                          <SelectItem key={env.id} value={env.id}>
                            {env.name} ({env.envelope_type} · {formatMoney(env.available_balance, env.currency)})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Existing amount</Label>
                      <Input
                        type="number"
                        step="any"
                        min="0.01"
                        required
                        placeholder="0"
                        value={existingAmount}
                        onChange={(e) => setExistingAmount(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>As-of date</Label>
                      <Input
                        type="date"
                        required
                        value={existingDate}
                        onChange={(e) => setExistingDate(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Note (optional)</Label>
                    <Input
                      placeholder="e.g. Carried over from physical rent envelope"
                      value={existingNote}
                      onChange={(e) => setExistingNote(e.target.value)}
                    />
                  </div>
                  <DialogFooter>
                    <Button type="submit" disabled={busy}>
                      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                      Save Existing Balance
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
              <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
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

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <Label>Monthly funding target</Label>
                      <Input type="number" step="any" min="0" placeholder="0" value={monthlyTarget} onChange={(e) => setMonthlyTarget(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Existing / opening cash</Label>
                      <Input type="number" step="any" min="0" placeholder="0" value={openingBalance} onChange={(e) => setOpeningBalance(e.target.value)} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Description (optional)</Label>
                      <Input placeholder="Weekly market & pantry" value={description} onChange={(e) => setDescription(e.target.value)} />
                    </div>
                  </div>
                  <p className="text-[11px] text-muted-foreground -mt-2">
                    Existing / opening cash records money already saved in a physical envelope without deducting your bank accounts or Cash Pool.
                  </p>

                  <div className="space-y-2">
                    <Label>Icon</Label>
                    <IconPicker value={icon} onChange={setIcon} accentColor={color} />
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
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg bg-secondary/60 p-3">
              <p className="text-xs text-muted-foreground">Available in Pool</p>
              <p className="text-xl font-bold tabular-nums">{formatMoney(poolFunding.poolAvailable, baseCurrency)}</p>
            </div>
            <div className="rounded-lg bg-secondary/60 p-3">
              <p className="text-xs text-muted-foreground">Allocated This Period</p>
              <p className="text-xl font-bold tabular-nums text-primary">
                {formatMoney(poolFunding.totalAllocatedThisPeriod, baseCurrency)}
              </p>
              <p className="text-[11px] text-muted-foreground tabular-nums">
                of {formatMoney(poolFunding.totalTargets, baseCurrency)} targets
              </p>
            </div>
            <div className="rounded-lg bg-secondary/60 p-3">
              <p className="text-xs text-muted-foreground">Remaining to Allocate</p>
              <p className="text-xl font-bold tabular-nums">{formatMoney(poolFunding.remainingToAllocate, baseCurrency)}</p>
            </div>
            <div className="rounded-lg bg-secondary/60 p-3">
              <p className="text-xs text-muted-foreground">Funding Shortfall</p>
              <p className={`text-xl font-bold tabular-nums ${poolFunding.shortfall.greaterThan(0) ? "text-warning" : "text-success"}`}>
                {formatMoney(poolFunding.shortfall, baseCurrency)}
              </p>
            </div>
          </div>

          {poolFunding.shortfall.greaterThan(0) ? (
            <Alert variant="warning">
              <AlertTriangle className="h-4 w-4" />
              <AlertTitle>Pool funding shortfall</AlertTitle>
              <AlertDescription>
                Monthly Cash Pool is short by {formatMoney(poolFunding.shortfall, baseCurrency)} to cover the remaining unallocated targets ({formatMoney(poolFunding.remainingToAllocate, baseCurrency)}). Prioritize <strong>Essential</strong> envelopes first — the system will never fabricate cash.
              </AlertDescription>
            </Alert>
          ) : null}

          {recentAllocations.length > 0 ? (
            <div className="rounded-lg border border-border bg-secondary/20 p-3 space-y-2">
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                Recent Allocations (This Period)
              </p>
              <div className="divide-y divide-border/60">
                {recentAllocations.map((alloc) => (
                  <div key={alloc.id} className="flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0 text-xs">
                    <div className="min-w-0">
                      <p className="font-medium text-foreground truncate">{alloc.description}</p>
                      <p className="text-muted-foreground">
                        {formatShortDate(alloc.occurred_at)} · by {alloc.initiated_by_name}
                        {alloc.envelope_count > 0 ? ` · ${alloc.envelope_count} envelope(s)` : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-semibold tabular-nums">
                        {formatMoney(alloc.amount, alloc.currency)}
                      </span>
                      {canReverse ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-xs"
                          onClick={() => setRevertAlloc(alloc)}
                        >
                          <RotateCcw className="h-3 w-3" />
                          Revert
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* Revert Allocation Confirmation Dialog */}
      <Dialog open={Boolean(revertAlloc)} onOpenChange={(o) => !o && setRevertAlloc(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Revert Envelope Allocation</DialogTitle>
            <DialogDescription>
              Posts an exact reversing entry returning{" "}
              <strong>{revertAlloc ? formatMoney(revertAlloc.amount, revertAlloc.currency) : ""}</strong>{" "}
              back to the Monthly Cash Pool and updating this period&apos;s allocated total.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRevertAllocation} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Reason</Label>
              <Input
                required
                value={revertReason}
                onChange={(e) => setRevertReason(e.target.value)}
                placeholder="Allocated wrong amount"
              />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setRevertAlloc(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="destructive" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Confirm Revert
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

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

            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-muted-foreground mr-1">Auto-Fill:</span>
              <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => applyAutoFill("remaining")}>
                Fill Remaining
              </Button>
              <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => applyAutoFill("priority")}>
                Essential First
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2 text-[11px]"
                disabled={Object.keys(lastPeriodAllocations).length === 0}
                onClick={() => applyAutoFill("last_period")}
              >
                Copy Last Month
              </Button>
              <Button type="button" size="sm" variant="ghost" className="h-7 px-2 text-[11px]" onClick={() => setAllocAmounts({})}>
                Clear
              </Button>
            </div>

            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {allocEnvelopesForCcy.map((env) => (
                <div key={env.id} className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{env.name}</p>
                    <p className="text-xs text-muted-foreground">
                      Allocated: {formatMoney(env.allocated_this_period, env.currency)} · Target: {formatMoney(env.monthly_target, env.currency)}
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

            const fundedThisPeriod = Math.max(Number(env.allocated_this_period), bal);
            const pct = sched
              ? Math.min(100, (bal / Math.max(1, Number(sched.targetAmount))) * 100)
              : target > 0
                ? Math.min(100, (fundedThisPeriod / target) * 100)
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
                    ) : target > 0 && fundedThisPeriod < target ? (
                      <div className="flex items-center gap-1.5 text-xs text-warning">
                        <Lock className="h-3.5 w-3.5" />
                        Underfunded by {formatMoney(target - fundedThisPeriod, env.currency)}
                      </div>
                    ) : target > 0 ? (
                      <div className="flex items-center gap-1.5 text-xs text-success">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Allocated {formatMoney(fundedThisPeriod, env.currency)} / {formatMoney(target, env.currency)}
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
