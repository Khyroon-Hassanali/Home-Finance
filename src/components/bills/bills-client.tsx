"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Loader2,
  Pause,
  Pencil,
  Play,
  Plus,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { differenceInCalendarDays, format } from "date-fns";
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
import { EnvelopeIcon, IconPicker } from "@/components/envelopes/envelope-icons";
import { ForeignAmount } from "@/components/finance/foreign-amount";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { normalizeBillMonthlyAmount, type BillFrequency } from "@/lib/finance/calculators";
import { CURRENCIES, formatMoney } from "@/lib/finance/money";
import { formatShortDate } from "@/lib/utils";

export interface RecurringBillItem {
  id: string;
  name: string;
  merchant_name: string | null;
  category: string | null;
  icon: string;
  currency: string;
  expected_amount: string;
  last_paid_amount: string | null;
  last_paid_at: string | null;
  frequency: BillFrequency;
  next_due_date: string;
  auto_pay: boolean;
  envelope_id: string | null;
  envelope_name: string | null;
  source_ledger_account_id: string | null;
  source_account_name: string | null;
  payment_method: string;
  reminder_days_before: number;
  status: "active" | "paused";
  notes: string | null;
}

interface BillsClientProps {
  householdId: string;
  userId: string;
  baseCurrency: string;
  declaredCurrencies: string[];
  liveRatesToBase: Record<string, number>;
  requireBankCharges: boolean;
  canManage: boolean;
  canPay: boolean;
  bills: RecurringBillItem[];
  envelopes: Array<{ id: string; name: string; currency: string }>;
  accounts: Array<{ ledger_account_id: string; name: string; currency: string }>;
}

const FREQ_LABELS: Record<BillFrequency, string> = {
  weekly: "Weekly",
  biweekly: "Every 2 Weeks",
  monthly: "Monthly",
  quarterly: "Quarterly",
  semiannual: "Every 6 Months",
  yearly: "Yearly",
};

export function BillsClient({
  householdId,
  userId,
  baseCurrency,
  declaredCurrencies,
  liveRatesToBase,
  requireBankCharges,
  canManage,
  canPay,
  bills,
  envelopes,
  accounts,
}: BillsClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [busy, setBusy] = useState(false);

  // Create / Edit Dialog
  const [formOpen, setFormOpen] = useState(false);

  useEffect(() => {
    if (searchParams.get("action") === "new") {
      if (canManage) setFormOpen(true);
      router.replace("/bills", { scroll: false });
    }
  }, [searchParams, canManage, router]);
  const [editingBill, setEditingBill] = useState<RecurringBillItem | null>(null);
  const [name, setName] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [category, setCategory] = useState("Bills");
  const [icon, setIcon] = useState("schedule");
  const [currency, setCurrency] = useState(baseCurrency);
  const [expectedAmount, setExpectedAmount] = useState("");
  const [frequency, setFrequency] = useState<BillFrequency>("monthly");
  const [nextDueDate, setNextDueDate] = useState(() => format(new Date(), "yyyy-MM-dd"));
  const [autoPay, setAutoPay] = useState(false);
  const [fundMode, setFundMode] = useState<"envelope" | "account">(
    envelopes.length > 0 ? "envelope" : "account"
  );
  const [envelopeId, setEnvelopeId] = useState(envelopes[0]?.id ?? "");
  const [accountId, setAccountId] = useState(accounts[0]?.ledger_account_id ?? "");
  const [paymentMethod, setPaymentMethod] = useState("bank_transfer");
  const [notes, setNotes] = useState("");

  // Mark Paid Dialog
  const [payingBill, setPayingBill] = useState<RecurringBillItem | null>(null);
  const [paidAmount, setPaidAmount] = useState("");
  const [paidFee, setPaidFee] = useState("0");

  const activeBills = bills.filter((b) => b.status === "active");
  const pausedBills = bills.filter((b) => b.status === "paused");

  const toBase = (amt: number, ccy: string): number => {
    if (ccy.toUpperCase() === baseCurrency.toUpperCase()) return amt;
    const rate = liveRatesToBase[ccy.toUpperCase()];
    return rate && Number.isFinite(rate) ? amt * rate : 0;
  };

  const monthlyBurnBase = useMemo(() => {
    return activeBills.reduce((sum, b) => {
      const m = normalizeBillMonthlyAmount(b.expected_amount, b.frequency);
      if (b.currency.toUpperCase() === baseCurrency.toUpperCase()) return sum + m;
      const rate = liveRatesToBase[b.currency.toUpperCase()];
      return sum + (rate && Number.isFinite(rate) ? m * rate : 0);
    }, 0);
  }, [activeBills, baseCurrency, liveRatesToBase]);

  const today = new Date();

  const dueSoonCount = activeBills.filter((b) => {
    const days = differenceInCalendarDays(new Date(b.next_due_date), today);
    return days >= 0 && days <= 7;
  }).length;

  const overdueCount = activeBills.filter((b) => {
    return differenceInCalendarDays(new Date(b.next_due_date), today) < 0;
  }).length;

  const priceHikeCount = activeBills.filter((b) => {
    if (!b.last_paid_amount) return false;
    return Number(b.last_paid_amount) > Number(b.expected_amount) * 1.02;
  }).length;

  // Group active bills by month for Calendar View
  const calendarGroups = useMemo(() => {
    const groups = new Map<string, RecurringBillItem[]>();
    for (const b of activeBills) {
      const key = b.next_due_date.slice(0, 7);
      const list = groups.get(key) ?? [];
      list.push(b);
      groups.set(key, list);
    }
    return Array.from(groups.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [activeBills]);

  function openCreate() {
    setEditingBill(null);
    setName("");
    setMerchantName("");
    setCategory("Bills");
    setIcon("schedule");
    setCurrency(baseCurrency);
    setExpectedAmount("");
    setFrequency("monthly");
    setNextDueDate(format(new Date(), "yyyy-MM-dd"));
    setAutoPay(false);
    setFundMode(envelopes.length > 0 ? "envelope" : "account");
    setEnvelopeId(envelopes[0]?.id ?? "");
    setAccountId(accounts[0]?.ledger_account_id ?? "");
    setPaymentMethod("bank_transfer");
    setNotes("");
    setFormOpen(true);
  }

  function openEdit(b: RecurringBillItem) {
    setEditingBill(b);
    setName(b.name);
    setMerchantName(b.merchant_name ?? "");
    setCategory(b.category ?? "Bills");
    setIcon(b.icon || "schedule");
    setCurrency(b.currency);
    setExpectedAmount(String(Number(b.expected_amount)));
    setFrequency(b.frequency);
    setNextDueDate(b.next_due_date);
    setAutoPay(b.auto_pay);
    setFundMode(b.envelope_id ? "envelope" : "account");
    setEnvelopeId(b.envelope_id ?? envelopes[0]?.id ?? "");
    setAccountId(b.source_ledger_account_id ?? accounts[0]?.ledger_account_id ?? "");
    setPaymentMethod(b.payment_method);
    setNotes(b.notes ?? "");
    setFormOpen(true);
  }

  async function handleSaveBill(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(expectedAmount);
    if (!name.trim() || !Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a bill name and positive expected amount.");
      return;
    }
    setBusy(true);
    try {
      const supabase = createClient();
      const payload = {
        name: name.trim(),
        merchant_name: merchantName.trim() || null,
        category: category.trim() || "Bills",
        icon: icon || "schedule",
        currency,
        expected_amount: amt,
        frequency,
        next_due_date: nextDueDate,
        auto_pay: autoPay,
        envelope_id: fundMode === "envelope" ? envelopeId || null : null,
        source_ledger_account_id: fundMode === "account" ? accountId || null : null,
        payment_method: paymentMethod,
        notes: notes.trim() || null,
        updated_at: new Date().toISOString(),
      };

      if (editingBill) {
        const { error } = await supabase
          .from("recurring_bills")
          .update(payload)
          .eq("id", editingBill.id);
        if (error) throw new Error(error.message);
        toast.success("Recurring bill updated");
      } else {
        const { error } = await supabase.from("recurring_bills").insert({
          household_id: householdId,
          created_by: userId,
          ...payload,
        });
        if (error) throw new Error(error.message);
        toast.success("Recurring bill added");
      }
      setFormOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save recurring bill");
    } finally {
      setBusy(false);
    }
  }

  async function handlePayBill(e: React.FormEvent) {
    e.preventDefault();
    if (!payingBill) return;
    if (payingBill.source_ledger_account_id && !payingBill.envelope_id && requireBankCharges && paidFee.trim() === "") {
      toast.error("Enter bank charges (use 0 if none apply).");
      return;
    }
    setBusy(true);
    try {
      const engine = new FinancialEngine(createClient());
      await engine.payRecurringBill({
        householdId,
        billId: payingBill.id,
        actualAmount: Number(paidAmount),
        feeAmount: Number(paidFee || 0),
      });
      const increased = Number(paidAmount) > Number(payingBill.last_paid_amount ?? payingBill.expected_amount) * 1.02;
      toast.success(
        increased
          ? "Bill paid & price-hike alert sent to household!"
          : "Bill paid & advanced to next due date"
      );
      setPayingBill(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to mark bill paid");
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleStatus(b: RecurringBillItem) {
    setBusy(true);
    try {
      const nextStatus = b.status === "active" ? "paused" : "active";
      const { error } = await createClient()
        .from("recurring_bills")
        .update({ status: nextStatus, updated_at: new Date().toISOString() })
        .eq("id", b.id);
      if (error) throw new Error(error.message);
      toast.success(nextStatus === "paused" ? "Bill paused" : "Bill resumed");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update bill");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(b: RecurringBillItem) {
    if (!confirm(`Delete recurring bill "${b.name}"?`)) return;
    setBusy(true);
    try {
      const { error } = await createClient()
        .from("recurring_bills")
        .delete()
        .eq("id", b.id);
      if (error) throw new Error(error.message);
      toast.success("Recurring bill removed");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete bill");
    } finally {
      setBusy(false);
    }
  }

  function renderBillCard(b: RecurringBillItem) {
    const days = differenceInCalendarDays(new Date(b.next_due_date), today);
    const hasPriceHike =
      b.last_paid_amount != null && Number(b.last_paid_amount) > Number(b.expected_amount) * 1.02;

    return (
      <Card key={b.id} className="hover:shadow-md transition-shadow">
        <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <EnvelopeIcon name={b.icon} className="h-5 w-5" />
            </div>
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="font-semibold text-sm truncate">{b.name}</p>
                <Badge variant="outline" className="text-[10px]">
                  {FREQ_LABELS[b.frequency]}
                </Badge>
                {b.auto_pay ? (
                  <Badge variant="secondary" className="text-[10px]">
                    Auto-pay
                  </Badge>
                ) : null}
                {hasPriceHike ? (
                  <Badge variant="destructive" className="text-[10px] gap-1">
                    <TrendingUp className="h-3 w-3" />
                    Price hike
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                Due {formatShortDate(b.next_due_date)}
                {b.envelope_name
                  ? ` · From ${b.envelope_name}`
                  : b.source_account_name
                    ? ` · Direct from ${b.source_account_name}`
                    : " · Default account"}
                {b.last_paid_at ? ` · Last paid ${formatShortDate(b.last_paid_at)}` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between sm:justify-end gap-2 shrink-0">
            <div className="text-left sm:text-right mr-1">
              <ForeignAmount
                amount={b.expected_amount}
                currency={b.currency}
                baseCurrency={baseCurrency}
                ratesToBase={liveRatesToBase}
                align="right"
                amountClassName="font-bold text-sm"
              />
              {b.status === "active" ? (
                <Badge
                  variant={days < 0 ? "destructive" : days <= 7 ? "warning" : "success"}
                  className="text-[10px] mt-0.5"
                >
                  {days < 0 ? `${Math.abs(days)}d overdue` : days === 0 ? "Due today" : `In ${days}d`}
                </Badge>
              ) : (
                <Badge variant="secondary" className="text-[10px] mt-0.5">
                  Paused
                </Badge>
              )}
            </div>

            {canPay && b.status === "active" ? (
              <Button
                size="sm"
                onClick={() => {
                  setPayingBill(b);
                  setPaidAmount(String(Number(b.expected_amount)));
                  setPaidFee(requireBankCharges ? "" : "0");
                }}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Mark Paid
              </Button>
            ) : null}

            {canManage ? (
              <div className="flex items-center gap-0.5">
                <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => openEdit(b)} title="Edit">
                  <Pencil className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8"
                  onClick={() => void handleToggleStatus(b)}
                  title={b.status === "active" ? "Pause" : "Resume"}
                >
                  {b.status === "active" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  className="h-8 w-8 text-destructive"
                  onClick={() => void handleDelete(b)}
                  title="Delete"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Recurring Bills &amp; Subscriptions</h1>
          <p className="text-sm text-muted-foreground">
            Track monthly fixed burn, mark bills paid in one click, and get alerted on subscription price hikes.
          </p>
        </div>

        {canManage ? (
          <Dialog open={formOpen} onOpenChange={setFormOpen}>
            <DialogTrigger asChild>
              <Button size="sm" onClick={openCreate}>
                <Plus className="h-4 w-4" />
                Add Recurring Bill
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>{editingBill ? "Edit Recurring Bill" : "New Recurring Bill"}</DialogTitle>
                <DialogDescription>
                  Track WiFi, Netflix, insurance, rent, or any recurring household payment.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleSaveBill} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Bill / Subscription Name</Label>
                    <Input required placeholder="WiFi Fiber" value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Merchant (optional)</Label>
                    <Input placeholder="TTCL / Zuku" value={merchantName} onChange={(e) => setMerchantName(e.target.value)} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label>Expected Amount</Label>
                    <Input type="number" step="any" min="0.01" required value={expectedAmount} onChange={(e) => setExpectedAmount(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Currency</Label>
                    <Select value={currency} onValueChange={setCurrency}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {declaredCurrencies.map((c) => (
                          <SelectItem key={c} value={c}>{c} — {CURRENCIES[c]?.name ?? c}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-1.5">
                    <Label>Frequency</Label>
                    <Select value={frequency} onValueChange={(v) => setFrequency(v as BillFrequency)}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {Object.entries(FREQ_LABELS).map(([k, v]) => (
                          <SelectItem key={k} value={k}>{v}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Next Due Date</Label>
                    <Input type="date" required value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Payment Method</Label>
                    <Select value={paymentMethod} onValueChange={setPaymentMethod}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="bank_transfer">Bank Transfer</SelectItem>
                        <SelectItem value="mobile_money">Mobile Money</SelectItem>
                        <SelectItem value="card">Card</SelectItem>
                        <SelectItem value="cash">Cash</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-2 rounded-lg border border-border bg-secondary/30 p-3">
                  <Label className="text-xs">Funding Source</Label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant={fundMode === "envelope" ? "default" : "outline"}
                      disabled={envelopes.length === 0}
                      onClick={() => setFundMode("envelope")}
                    >
                      Envelope
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant={fundMode === "account" ? "default" : "outline"}
                      disabled={accounts.length === 0}
                      onClick={() => setFundMode("account")}
                    >
                      Direct Account
                    </Button>
                  </div>
                  {fundMode === "envelope" && envelopes.length > 0 ? (
                    <Select value={envelopeId} onValueChange={setEnvelopeId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {envelopes.map((e) => (
                          <SelectItem key={e.id} value={e.id}>{e.name} ({e.currency})</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : accounts.length > 0 ? (
                    <Select value={accountId} onValueChange={setAccountId}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {accounts.map((a) => (
                          <SelectItem key={a.ledger_account_id} value={a.ledger_account_id}>
                            {a.name} ({a.currency})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <Label>Icon</Label>
                  <IconPicker value={icon} onChange={setIcon} defaultCategory="home" />
                </div>

                <div className="flex items-center justify-between rounded-lg border border-border p-3">
                  <div>
                    <p className="text-sm font-medium">Auto-pay enabled</p>
                    <p className="text-xs text-muted-foreground">Marks this bill as automatically debited by your provider.</p>
                  </div>
                  <Switch checked={autoPay} onCheckedChange={setAutoPay} />
                </div>

                <div className="space-y-1.5">
                  <Label>Notes (optional)</Label>
                  <Input placeholder="Account number or meter ID" value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>

                <DialogFooter>
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    {editingBill ? "Save Changes" : "Add Bill"}
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>

      {/* KPI Summary */}
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Monthly Fixed Burn</CardDescription>
            <CardTitle className="text-lg sm:text-2xl tabular-nums">
              {formatMoney(monthlyBurnBase, baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {activeBills.length} active bill(s) normalized/mo
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Due Within 7 Days</CardDescription>
            <CardTitle className="text-2xl tabular-nums text-warning">{dueSoonCount}</CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Overdue Bills</CardDescription>
            <CardTitle className={`text-2xl tabular-nums ${overdueCount > 0 ? "text-destructive" : "text-success"}`}>
              {overdueCount}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <AlertTriangle className="h-3.5 w-3.5 text-destructive" />
              Price Hikes
            </CardDescription>
            <CardTitle className={`text-2xl tabular-nums ${priceHikeCount > 0 ? "text-destructive" : ""}`}>
              {priceHikeCount}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Tabs defaultValue="list">
        <TabsList>
          <TabsTrigger value="list">Active ({activeBills.length})</TabsTrigger>
          <TabsTrigger value="calendar">
            <CalendarClock className="h-3.5 w-3.5 mr-1.5" />
            Calendar View
          </TabsTrigger>
          <TabsTrigger value="paused">Paused ({pausedBills.length})</TabsTrigger>
        </TabsList>

        <TabsContent value="list" className="space-y-3 mt-4">
          {activeBills.length === 0 ? (
            <Card>
              <CardContent className="p-10 text-center space-y-2">
                <p className="text-sm font-medium">No recurring bills tracked yet</p>
                <p className="text-xs text-muted-foreground">
                  Add subscriptions, utilities, insurance, or rent to track your fixed monthly burn and catch price hikes.
                </p>
              </CardContent>
            </Card>
          ) : (
            activeBills.map(renderBillCard)
          )}
        </TabsContent>

        <TabsContent value="calendar" className="space-y-4 mt-4">
          {calendarGroups.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                No upcoming due dates yet.
              </CardContent>
            </Card>
          ) : (
            calendarGroups.map(([monthKey, items]) => {
              const monthTotal = items.reduce((s, b) => s + toBase(Number(b.expected_amount), b.currency), 0);
              const label = format(new Date(`${monthKey}-01T12:00:00Z`), "MMMM yyyy");
              return (
                <Card key={monthKey}>
                  <CardHeader className="pb-3 flex flex-row items-center justify-between">
                    <div>
                      <CardTitle className="text-base">{label}</CardTitle>
                      <CardDescription>{items.length} scheduled bill(s)</CardDescription>
                    </div>
                    <Badge variant="outline" className="tabular-nums">
                      {formatMoney(monthTotal, baseCurrency)}
                    </Badge>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    {items.map((b) => (
                      <div key={b.id} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="text-xs font-mono text-muted-foreground w-14 shrink-0">
                            {format(new Date(b.next_due_date), "MMM d")}
                          </span>
                          <EnvelopeIcon name={b.icon} className="h-4 w-4 text-primary shrink-0" />
                          <span className="font-medium truncate">{b.name}</span>
                        </div>
                        <span className="font-semibold tabular-nums shrink-0">
                          {formatMoney(b.expected_amount, b.currency)}
                        </span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              );
            })
          )}
        </TabsContent>

        <TabsContent value="paused" className="space-y-3 mt-4">
          {pausedBills.length === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                No paused bills.
              </CardContent>
            </Card>
          ) : (
            pausedBills.map(renderBillCard)
          )}
        </TabsContent>
      </Tabs>

      {/* Mark Paid Dialog */}
      <Dialog open={Boolean(payingBill)} onOpenChange={(o) => !o && setPayingBill(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Mark &ldquo;{payingBill?.name}&rdquo; as Paid</DialogTitle>
            <DialogDescription>
              Posts an expense to the ledger and automatically advances the next due date. If the amount increased by over 2%, the household receives a price-hike alert.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handlePayBill} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Actual Amount ({payingBill?.currency})</Label>
                <Input type="number" step="any" min="0.01" required value={paidAmount} onChange={(e) => setPaidAmount(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Bank Charges ({payingBill?.currency})</Label>
                <Input type="number" step="any" min="0" value={paidFee} onChange={(e) => setPaidFee(e.target.value)} />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPayingBill(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Confirm Payment
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
