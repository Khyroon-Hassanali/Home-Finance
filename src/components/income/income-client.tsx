"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Plus,
  Trash2,
  TrendingUp,
  Users,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ForeignAmount } from "@/components/finance/foreign-amount";
import type { StatementKind } from "@/components/finance/entity-statement-dialog";
import { EnvelopeIcon, IconPicker } from "@/components/envelopes/envelope-icons";

const EntityStatementDialog = dynamic(
  () => import("@/components/finance/entity-statement-dialog").then((m) => m.EntityStatementDialog),
  { ssr: false }
);
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import {
  CURRENCIES,
  formatBaseEquivalent,
  formatMoney,
} from "@/lib/finance/money";
import type { LiveFxPayload } from "@/lib/finance/live-fx";
import { dateInputToIso, formatShortDate, getLocalTodayDate } from "@/lib/utils";

interface HouseholdIncomeItem {
  id: string;
  amount: string;
  currency: string;
  description: string;
  initiated_by: string;
  destination_account_name?: string | null;
  occurred_at: string;
}

interface SideIncomeItem {
  id: string;
  owner_user_id: string;
  source_name: string;
  amount: string;
  currency: string;
  frequency: string;
  is_shared_with_household: boolean;
  received_at: string;
  notes: string | null;
  icon?: string | null;
}

interface IncomeClientProps {
  householdId: string;
  currentUserId: string;
  baseCurrency: string;
  declaredCurrencies: string[];
  canRecordHouseholdIncome: boolean;
  liveFx: LiveFxPayload;
  memberNames: Record<string, string>;
  accounts: Array<{
    id: string;
    name: string;
    currency: string;
    is_cash_pool: boolean;
    balance?: string;
  }>;
  householdIncomes: HouseholdIncomeItem[];
  sideIncomes: SideIncomeItem[];
}

const FREQUENCY_LABELS: Record<string, string> = {
  one_time: "One-time",
  weekly: "Weekly",
  biweekly: "Biweekly",
  monthly: "Monthly",
  quarterly: "Quarterly",
  annual: "Annual",
};

export function IncomeClient({
  householdId,
  currentUserId,
  baseCurrency,
  declaredCurrencies,
  canRecordHouseholdIncome,
  liveFx,
  memberNames,
  accounts,
  householdIncomes,
  sideIncomes,
}: IncomeClientProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  // Side income dialog
  const [sideOpen, setSideOpen] = useState(false);
  const [sideSource, setSideSource] = useState("");
  const [sideAmount, setSideAmount] = useState("");
  const [sideCurrency, setSideCurrency] = useState(baseCurrency);
  const [sideFreq, setSideFreq] = useState("one_time");
  const [sideDate, setSideDate] = useState(getLocalTodayDate);
  const [sideNotes, setSideNotes] = useState("");
  const [sideIcon, setSideIcon] = useState("trending_up");
  const [sideShared, setSideShared] = useState(false);
  const [sideDepositAccountId, setSideDepositAccountId] = useState("__none__");

  // Shared household income dialog
  const [hhOpen, setHhOpen] = useState(false);

  // Statement & Edit Side Income dialog
  const [stmtKind, setStmtKind] = useState<StatementKind>("income_ledger");
  const [stmtId, setStmtId] = useState<string | null>(null);
  const [stmtRefreshKey, setStmtRefreshKey] = useState(0);
  const [editSideOpen, setEditSideOpen] = useState(false);
  const [editSideSource, setEditSideSource] = useState("");
  const [editSideAmount, setEditSideAmount] = useState("");
  const [editSideCurrency, setEditSideCurrency] = useState(baseCurrency);
  const [editSideFreq, setEditSideFreq] = useState("one_time");
  const [editSideNotes, setEditSideNotes] = useState("");
  const [editSideIcon, setEditSideIcon] = useState("trending_up");
  const [editSideShared, setEditSideShared] = useState(false);

  const selectedSide =
    stmtKind === "side_income" && stmtId ? sideIncomes.find((s) => s.id === stmtId) ?? null : null;

  function openEditSide(s: SideIncomeItem) {
    setEditSideSource(s.source_name);
    setEditSideAmount(String(s.amount));
    setEditSideCurrency(s.currency);
    setEditSideFreq(s.frequency);
    setEditSideNotes(s.notes ?? "");
    setEditSideIcon(s.icon || "trending_up");
    setEditSideShared(s.is_shared_with_household);
    setEditSideOpen(true);
  }

  async function handleSaveSideEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedSide) return;
    setBusy(true);
    try {
      const { error } = await createClient()
        .from("side_incomes")
        .update({
          source_name: editSideSource.trim(),
          amount: Number(editSideAmount),
          currency: editSideCurrency,
          frequency: editSideFreq,
          notes: editSideNotes.trim() || null,
          icon: editSideIcon || "trending_up",
          is_shared_with_household: editSideShared,
          updated_at: new Date().toISOString(),
        })
        .eq("id", selectedSide.id);
      if (error) throw new Error(error.message);
      toast.success("Side income updated");
      setEditSideOpen(false);
      setStmtRefreshKey((k) => k + 1);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update side income");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteFromStatement() {
    if (!stmtId) return;
    setBusy(true);
    try {
      if (stmtKind === "income_ledger") {
        await new FinancialEngine(createClient()).reverseTransaction({
          householdId,
          transactionId: stmtId,
          reason: "Income reversed from Income screen",
        });
        toast.success("Income reversed on the ledger");
      } else {
        const { error } = await createClient().from("side_incomes").delete().eq("id", stmtId);
        if (error) throw new Error(error.message);
        toast.success("Side income deleted");
      }
      setStmtId(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to remove entry");
    } finally {
      setBusy(false);
    }
  }
  const defaultFiatAccount =
    accounts.find((a) => !a.is_cash_pool && a.currency === baseCurrency) ??
    accounts.find((a) => !a.is_cash_pool) ??
    accounts[0];
  const [hhDesc, setHhDesc] = useState("");
  const [hhAmount, setHhAmount] = useState("");
  const [hhDate, setHhDate] = useState(getLocalTodayDate);
  const [hhDestAccountId, setHhDestAccountId] = useState(defaultFiatAccount?.id ?? "__auto__");
  const [hhCurrency, setHhCurrency] = useState(defaultFiatAccount?.currency ?? baseCurrency);

  const mySideIncomes = sideIncomes.filter((s) => s.owner_user_id === currentUserId);
  const sharedSideIncomes = sideIncomes.filter((s) => s.is_shared_with_household);

  const convertToBase = (amount: string | number, ccy: string) => {
    const rate = liveFx.ratesToBase[ccy.toUpperCase()];
    if (!rate || !Number.isFinite(rate)) return 0;
    return Number(amount) * rate;
  };

  const totalSharedBase =
    householdIncomes.reduce((s, r) => s + convertToBase(r.amount, r.currency), 0) +
    sharedSideIncomes.reduce((s, r) => s + convertToBase(r.amount, r.currency), 0);

  const totalMyPrivateBase = mySideIncomes
    .filter((s) => !s.is_shared_with_household)
    .reduce((s, r) => s + convertToBase(r.amount, r.currency), 0);

  const totalMySideBase = mySideIncomes.reduce((s, r) => s + convertToBase(r.amount, r.currency), 0);

  const sidePreview = formatBaseEquivalent(
    sideAmount || 0,
    sideCurrency,
    baseCurrency,
    liveFx.ratesToBase[sideCurrency.toUpperCase()] ?? null
  );

  const hhPreview = formatBaseEquivalent(
    hhAmount || 0,
    hhCurrency,
    baseCurrency,
    liveFx.ratesToBase[hhCurrency.toUpperCase()] ?? null
  );

  async function handleAddSideIncome(e: React.FormEvent) {
    e.preventDefault();
    const numAmt = Number(sideAmount);
    if (!sideSource.trim() || !Number.isFinite(numAmt) || numAmt <= 0) {
      toast.error("Enter a valid source name and positive amount.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.from("side_incomes").insert({
        household_id: householdId,
        owner_user_id: currentUserId,
        source_name: sideSource.trim(),
        amount: numAmt,
        currency: sideCurrency,
        frequency: sideFreq,
        is_shared_with_household: sideShared,
        received_at: dateInputToIso(sideDate),
        notes: sideNotes.trim() || null,
        icon: sideIcon || "trending_up",
      });
      if (error) throw new Error(error.message);

      if (canRecordHouseholdIncome && sideDepositAccountId !== "__none__") {
        const destAcc = accounts.find((a) => a.id === sideDepositAccountId);
        if (destAcc) {
          await new FinancialEngine(supabase).recordIncome({
            householdId,
            destinationAccountId: destAcc.id,
            amount: numAmt,
            currency: destAcc.currency,
            description: sideSource.trim(),
            occurredAt: dateInputToIso(sideDate),
          });
        }
      }

      toast.success(
        sideDepositAccountId !== "__none__"
          ? "Side income recorded and deposited into your selected account."
          : sideShared
            ? "Side income added and shared with your household."
            : "Private side income recorded (visible only to you)."
      );
      setSideOpen(false);
      setSideSource("");
      setSideAmount("");
      setSideDate(getLocalTodayDate());
      setSideNotes("");
      setSideShared(false);
      setSideDepositAccountId("__none__");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save side income");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleShare(item: SideIncomeItem, nextShared: boolean) {
    try {
      const supabase = createClient();
      const { error } = await supabase
        .from("side_incomes")
        .update({
          is_shared_with_household: nextShared,
          updated_at: new Date().toISOString(),
        })
        .eq("id", item.id);
      if (error) throw new Error(error.message);
      toast.success(
        nextShared
          ? `"${item.source_name}" is now visible in Household Income.`
          : `"${item.source_name}" is now private to you.`
      );
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update visibility");
    }
  }

  async function handleDeleteSideIncome(id: string) {
    try {
      const supabase = createClient();
      const { error } = await supabase.from("side_incomes").delete().eq("id", id);
      if (error) throw new Error(error.message);
      toast.success("Side income entry removed.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete entry");
    }
  }

  async function handleRecordHouseholdIncome(e: React.FormEvent) {
    e.preventDefault();
    const numAmt = Number(hhAmount);
    if (!hhDesc.trim() || !Number.isFinite(numAmt) || numAmt <= 0) {
      toast.error("Enter a description and positive amount.");
      return;
    }

    setBusy(true);
    try {
      const supabase = createClient();
      const engine = new FinancialEngine(supabase);

      // Use the explicitly selected destination account when chosen
      let destAccountId: string | null =
        hhDestAccountId && hhDestAccountId !== "__auto__"
          ? accounts.find((a) => a.id === hhDestAccountId)?.id ?? null
          : null;
      let destCurrency = destAccountId
        ? accounts.find((a) => a.id === destAccountId)?.currency ?? hhCurrency
        : hhCurrency;

      if (!destAccountId) {
        destAccountId =
          accounts.find((a) => a.currency === hhCurrency && !a.is_cash_pool)?.id ??
          accounts.find((a) => a.currency === hhCurrency)?.id ??
          null;
      }

      if (!destAccountId) {
        destAccountId = await engine.createFinancialAccount({
          householdId,
          name: `Cash (${hhCurrency})`,
          accountType: "cash_in_hand",
          currency: hhCurrency,
          openingBalance: 0,
          description: `Auto-created account for ${hhCurrency} income.`,
        });
        destCurrency = hhCurrency;
      }

      await engine.recordIncome({
        householdId,
        destinationAccountId: destAccountId,
        amount: numAmt,
        currency: destCurrency,
        description: hhDesc.trim(),
        occurredAt: dateInputToIso(hhDate),
      });

      const destName = accounts.find((a) => a.id === destAccountId)?.name;
      toast.success(
        destName
          ? `Salary / income deposited into ${destName}.`
          : "Household income recorded in the ledger."
      );
      setHhOpen(false);
      setHhDesc("");
      setHhAmount("");
      setHhDate(getLocalTodayDate());
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to record income");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-serif font-normal tracking-wide">Income &amp; Side Income</h1>
          <p className="text-sm text-muted-foreground">
            Record shared household inflows or personal side income — you control exactly what is
            visible to other members.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Dialog open={sideOpen} onOpenChange={setSideOpen}>
            <DialogTrigger asChild>
              <Button size="sm" variant="outline">
                <Plus className="h-4 w-4" />
                Add Side Income
              </Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle className="font-serif font-normal">Add Side Income</DialogTitle>
                <DialogDescription>
                  Keep this strictly private to you, or choose to display it inside the household
                  Income section.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleAddSideIncome} className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Source name</Label>
                  <Input
                    required
                    placeholder="e.g. Consulting, Rental, Dividends"
                    value={sideSource}
                    onChange={(e) => setSideSource(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Amount</Label>
                    <Input
                      type="number"
                      step="any"
                      min="0.01"
                      required
                      placeholder="0.00"
                      value={sideAmount}
                      onChange={(e) => setSideAmount(e.target.value)}
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Currency</Label>
                    <Select value={sideCurrency} onValueChange={setSideCurrency}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {declaredCurrencies.map((c) => (
                          <SelectItem key={c} value={c}>
                            {c} — {CURRENCIES[c]?.name ?? c}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                {sidePreview && Number(sideAmount) > 0 ? (
                  <p className="font-handwriting text-[12px] text-muted-foreground -mt-2 tabular-nums">
                    ≈ {sidePreview.convertedLabel} ({sidePreview.rateLabel}) · Live rate
                  </p>
                ) : null}

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Frequency</Label>
                    <Select value={sideFreq} onValueChange={setSideFreq}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {Object.entries(FREQUENCY_LABELS).map(([k, v]) => (
                          <SelectItem key={k} value={k}>{v}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Date received</Label>
                    <Input type="date" value={sideDate} onChange={(e) => setSideDate(e.target.value)} />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Notes (optional)</Label>
                  <Input
                    placeholder="Private memo or reference"
                    value={sideNotes}
                    onChange={(e) => setSideNotes(e.target.value)}
                  />
                </div>

                {canRecordHouseholdIncome && accounts.length > 0 ? (
                  <div className="space-y-1.5">
                    <Label>Deposit into account (optional)</Label>
                    <Select
                      value={sideDepositAccountId}
                      onValueChange={(v) => {
                        setSideDepositAccountId(v);
                        if (v !== "__none__") {
                          const acc = accounts.find((a) => a.id === v);
                          if (acc) setSideCurrency(acc.currency);
                        }
                      }}
                    >
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">None — track as side income record only</SelectItem>
                        {accounts.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name} ({a.currency}
                            {a.balance != null ? ` · ${formatMoney(a.balance, a.currency)}` : ""})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                ) : null}

                <div className="space-y-1.5">
                  <Label>Icon</Label>
                  <IconPicker value={sideIcon} onChange={setSideIcon} defaultCategory="finance" />
                </div>

                <div className="flex items-center justify-between rounded-lg border border-border bg-secondary/40 p-3">
                  <div className="space-y-0.5 pr-3">
                    <p className="text-sm font-medium flex items-center gap-1.5">
                      {sideShared ? (
                        <Eye className="h-4 w-4 text-primary" />
                      ) : (
                        <EyeOff className="h-4 w-4 text-muted-foreground" />
                      )}
                      Show in Household Income
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {sideShared
                        ? "Other members in your household will see this entry."
                        : "Strictly private — enforced by database Row Level Security."}
                    </p>
                  </div>
                  <Switch checked={sideShared} onCheckedChange={setSideShared} />
                </div>

                <DialogFooter>
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Save Side Income
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>

          {canRecordHouseholdIncome ? (
            <Dialog open={hhOpen} onOpenChange={setHhOpen}>
              <DialogTrigger asChild>
                <Button size="sm">
                  <Plus className="h-4 w-4" />
                  Record Salary / Income
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle className="font-serif font-normal">Record Salary / Household Income</DialogTitle>
                  <DialogDescription>
                    Choose which bank, mobile money, or payment account receives this income.
                  </DialogDescription>
                </DialogHeader>
                <form onSubmit={handleRecordHouseholdIncome} className="space-y-4">
                  <div className="space-y-1.5">
                    <Label>Deposit into account</Label>
                    <Select
                      value={hhDestAccountId}
                      onValueChange={(v) => {
                        setHhDestAccountId(v);
                        if (v !== "__auto__") {
                          const acc = accounts.find((a) => a.id === v);
                          if (acc) setHhCurrency(acc.currency);
                        }
                      }}
                    >
                      <SelectTrigger><SelectValue placeholder="Choose account" /></SelectTrigger>
                      <SelectContent>
                        {accounts.map((a) => (
                          <SelectItem key={a.id} value={a.id}>
                            {a.name} ({a.currency}
                            {a.balance != null ? ` · ${formatMoney(a.balance, a.currency)}` : ""})
                          </SelectItem>
                        ))}
                        <SelectItem value="__auto__">
                          Auto-create cash account ({hhCurrency})
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Description</Label>
                    <Input
                      required
                      placeholder="e.g. Monthly Salary, Bonus"
                      value={hhDesc}
                      onChange={(e) => setHhDesc(e.target.value)}
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label>Amount</Label>
                      <Input
                        type="number"
                        step="any"
                        min="0.01"
                        required
                        placeholder="0.00"
                        value={hhAmount}
                        onChange={(e) => setHhAmount(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Currency</Label>
                      <Select
                        value={hhCurrency}
                        disabled={hhDestAccountId !== "__auto__"}
                        onValueChange={(nextCcy) => {
                          setHhCurrency(nextCcy);
                          const match = accounts.find((a) => a.currency === nextCcy);
                          setHhDestAccountId(match ? match.id : "__auto__");
                        }}
                      >
                        <SelectTrigger><SelectValue /></SelectTrigger>
                        <SelectContent>
                          {declaredCurrencies.map((c) => (
                            <SelectItem key={c} value={c}>
                              {c} — {CURRENCIES[c]?.name ?? c}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  {hhPreview && Number(hhAmount) > 0 ? (
                    <p className="font-handwriting text-[12px] text-muted-foreground -mt-2 tabular-nums">
                      ≈ {hhPreview.convertedLabel} ({hhPreview.rateLabel}) · Live rate
                    </p>
                  ) : null}
                  <div className="space-y-1.5">
                    <Label htmlFor="hh-income-date">Date received</Label>
                    <Input
                      id="hh-income-date"
                      type="date"
                      required
                      value={hhDate}
                      onChange={(e) => setHhDate(e.target.value)}
                    />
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
        </div>
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 md:gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Users className="h-4 w-4 text-primary" />
              Shared Household Income
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatMoney(totalSharedBase, baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {householdIncomes.length} ledger + {sharedSideIncomes.length} shared side entries
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Lock className="h-4 w-4 text-accent-foreground" />
              My Private Side Income
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatMoney(totalMyPrivateBase, baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Hidden from other household members
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-success" />
              My Total Side Income
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatMoney(totalMySideBase, baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            FX feed: {liveFx.source === "saved" ? "Household saved rates" : "Live rates active"}
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="household">
        <TabsList>
          <TabsTrigger value="household">Household Income</TabsTrigger>
          <TabsTrigger value="my_side">My Side Income ({mySideIncomes.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="household">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Shared Household Income</CardTitle>
              <CardDescription className="text-xs">
                Includes official ledger income and any side income explicitly marked visible by
                its owner.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {householdIncomes.length === 0 && sharedSideIncomes.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6 text-center">
                  No shared income entries recorded yet.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Source / Description</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Member</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {householdIncomes.map((inc) => (
                      <TableRow
                        key={`hh-${inc.id}`}
                        onClick={() => {
                          setStmtKind("income_ledger");
                          setStmtId(inc.id);
                        }}
                        className="cursor-pointer hover:bg-secondary/60 transition-colors"
                      >
                        <TableCell className="font-medium">
                          <p>{inc.description}</p>
                          {inc.destination_account_name ? (
                            <p className="text-[11px] font-normal text-muted-foreground">
                              Deposited to: {inc.destination_account_name}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell><Badge variant="secondary">Ledger Income</Badge></TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {memberNames[inc.initiated_by] ?? "Member"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatShortDate(inc.occurred_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <ForeignAmount
                            amount={inc.amount}
                            currency={inc.currency}
                            baseCurrency={baseCurrency}
                            ratesToBase={liveFx.ratesToBase}
                            align="right"
                            amountClassName="font-semibold text-success"
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                    {sharedSideIncomes.map((s) => (
                      <TableRow
                        key={`side-${s.id}`}
                        onClick={() => {
                          setStmtKind("side_income");
                          setStmtId(s.id);
                        }}
                        className="cursor-pointer hover:bg-secondary/60 transition-colors"
                      >
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
                              <EnvelopeIcon name={s.icon || "trending_up"} className="h-3.5 w-3.5" />
                            </span>
                            <div>
                              <p className="font-medium">{s.source_name}</p>
                              {s.notes ? (
                                <p className="text-xs text-muted-foreground">{s.notes}</p>
                              ) : null}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">Side · {FREQUENCY_LABELS[s.frequency] ?? s.frequency}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {memberNames[s.owner_user_id] ?? "Member"}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatShortDate(s.received_at)}
                        </TableCell>
                        <TableCell className="text-right">
                          <ForeignAmount
                            amount={s.amount}
                            currency={s.currency}
                            baseCurrency={baseCurrency}
                            ratesToBase={liveFx.ratesToBase}
                            align="right"
                            amountClassName="font-semibold text-success"
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="my_side">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">My Side Income</CardTitle>
              <CardDescription className="text-xs">
                Toggle &ldquo;Visible to household&rdquo; on any item. Private entries are hidden
                at the PostgreSQL Row Level Security level.
              </CardDescription>
            </CardHeader>
            <CardContent>
              {mySideIncomes.length === 0 ? (
                <p className="text-sm text-muted-foreground py-6 text-center">
                  You haven&apos;t added any side income entries yet.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Source</TableHead>
                      <TableHead>Frequency</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Amount</TableHead>
                      <TableHead>Visible to household</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {mySideIncomes.map((s) => (
                      <TableRow
                        key={s.id}
                        onClick={() => {
                          setStmtKind("side_income");
                          setStmtId(s.id);
                        }}
                        className="cursor-pointer hover:bg-secondary/60 transition-colors"
                      >
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-secondary text-primary">
                              <EnvelopeIcon name={s.icon || "trending_up"} className="h-3.5 w-3.5" />
                            </span>
                            <div>
                              <p className="font-medium">{s.source_name}</p>
                              {s.notes ? (
                                <p className="text-xs text-muted-foreground">{s.notes}</p>
                              ) : null}
                            </div>
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">{FREQUENCY_LABELS[s.frequency] ?? s.frequency}</Badge>
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {formatShortDate(s.received_at)}
                        </TableCell>
                        <TableCell>
                          <ForeignAmount
                            amount={s.amount}
                            currency={s.currency}
                            baseCurrency={baseCurrency}
                            ratesToBase={liveFx.ratesToBase}
                            amountClassName="font-semibold"
                          />
                        </TableCell>
                        <TableCell onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center gap-2">
                            <Switch
                              checked={s.is_shared_with_household}
                              onCheckedChange={(v) => void handleToggleShare(s, v)}
                            />
                            <span className="text-xs text-muted-foreground">
                              {s.is_shared_with_household ? "Shared" : "Private"}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="text-right" onClick={(e) => e.stopPropagation()}>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            onClick={() => void handleDeleteSideIncome(s.id)}
                          >
                            <Trash2 className="h-4 w-4 text-destructive" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      <EntityStatementDialog
        open={Boolean(stmtId)}
        onOpenChange={(o) => {
          if (!o) setStmtId(null);
        }}
        householdId={householdId}
        kind={stmtKind}
        entityId={stmtId}
        refreshKey={stmtRefreshKey}
        canEdit={Boolean(selectedSide && selectedSide.owner_user_id === currentUserId)}
        canDelete={
          stmtKind === "income_ledger"
            ? canRecordHouseholdIncome
            : Boolean(selectedSide && selectedSide.owner_user_id === currentUserId)
        }
        editLabel="Edit Side Income"
        deleteLabel={stmtKind === "income_ledger" ? "Reverse Income" : "Delete"}
        onEdit={() => {
          if (selectedSide) openEditSide(selectedSide);
        }}
        onDelete={handleDeleteFromStatement}
        deleteBusy={busy}
      />

      <Dialog open={editSideOpen} onOpenChange={setEditSideOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit Side Income</DialogTitle>
            <DialogDescription>Update source name, amount, currency, frequency, or visibility.</DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveSideEdit} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Source name</Label>
              <Input required value={editSideSource} onChange={(e) => setEditSideSource(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Amount</Label>
                <Input type="number" step="any" min="0" required value={editSideAmount} onChange={(e) => setEditSideAmount(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Currency</Label>
                <Select value={editSideCurrency} onValueChange={setEditSideCurrency}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {declaredCurrencies.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Frequency</Label>
              <Select value={editSideFreq} onValueChange={setEditSideFreq}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {Object.entries(FREQUENCY_LABELS).map(([k, v]) => (
                    <SelectItem key={k} value={k}>{v}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Notes (optional)</Label>
              <Input value={editSideNotes} onChange={(e) => setEditSideNotes(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Icon</Label>
              <IconPicker value={editSideIcon} onChange={setEditSideIcon} defaultCategory="finance" />
            </div>
            <div className="flex items-center justify-between rounded-lg border border-border p-3">
              <span className="text-sm font-medium">Visible to household</span>
              <Switch checked={editSideShared} onCheckedChange={setEditSideShared} />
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
