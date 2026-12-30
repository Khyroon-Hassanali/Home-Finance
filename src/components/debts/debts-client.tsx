"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Calculator,
  CheckCircle2,
  Loader2,
  Plus,
  Scale,
  Trash2,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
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
import { ForeignAmount } from "@/components/finance/foreign-amount";
import { createClient } from "@/lib/supabase/client";
import { FinancialEngine } from "@/lib/finance/engine";
import { simulateDebtPayoff } from "@/lib/finance/calculators";
import { CURRENCIES, formatMoney } from "@/lib/finance/money";

export interface DebtRowItem {
  id: string;
  direction: "owed_by_us" | "owed_to_us";
  debt_type: string;
  name: string;
  counterparty: string | null;
  currency: string;
  original_amount: string;
  current_balance: string;
  interest_rate_apr: string;
  minimum_payment: string;
  due_day: number | null;
  linked_envelope_id: string | null;
  status: "active" | "paid_off";
  notes: string | null;
}

interface DebtsClientProps {
  householdId: string;
  userId: string;
  baseCurrency: string;
  declaredCurrencies: string[];
  liveRatesToBase: Record<string, number>;
  canManage: boolean;
  debts: DebtRowItem[];
  envelopes: Array<{ id: string; name: string; currency: string }>;
  accounts: Array<{ id: string; name: string; currency: string }>;
}

const DEBT_TYPE_LABELS: Record<string, string> = {
  mortgage: "Mortgage",
  car_loan: "Car Loan",
  credit_card: "Credit Card",
  personal_loan: "Personal Loan",
  family_loan: "Family Loan",
  salary_advance: "Salary Advance",
  iou: "IOU / Informal",
  other: "Other",
};

export function DebtsClient({
  householdId,
  userId,
  baseCurrency,
  declaredCurrencies,
  liveRatesToBase,
  canManage,
  debts,
  envelopes,
  accounts,
}: DebtsClientProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [busy, setBusy] = useState(false);

  // Add Debt / IOU modal
  const [addOpen, setAddOpen] = useState(false);

  useEffect(() => {
    if (searchParams.get("action") === "new") {
      if (canManage) setAddOpen(true);
      router.replace("/debts", { scroll: false });
    }
  }, [searchParams, canManage, router]);
  const [direction, setDirection] = useState<"owed_by_us" | "owed_to_us">("owed_by_us");
  const [debtType, setDebtType] = useState("personal_loan");
  const [name, setName] = useState("");
  const [counterparty, setCounterparty] = useState("");
  const [currency, setCurrency] = useState(baseCurrency);
  const [origAmt, setOrigAmt] = useState("");
  const [currBal, setCurrBal] = useState("");
  const [apr, setApr] = useState("0");
  const [minPay, setMinPay] = useState("0");
  const [dueDay, setDueDay] = useState("");
  const [notes, setNotes] = useState("");

  // Payment modal
  const [payTarget, setPayTarget] = useState<DebtRowItem | null>(null);
  const [payAmount, setPayAmount] = useState("");
  const [payInterest, setPayInterest] = useState("0");
  const [payAccountId, setPayAccountId] = useState(accounts[0]?.id ?? "");
  const [payEnvId, setPayEnvId] = useState("__none__");
  const [payFee, setPayFee] = useState("0");

  // Simulator extra monthly payment
  const [extraMonthly, setExtraMonthly] = useState("100000");

  const toBase = (amt: number, ccy: string) => {
    if (ccy.toUpperCase() === baseCurrency.toUpperCase()) return amt;
    const rate = liveRatesToBase[ccy.toUpperCase()];
    return rate && Number.isFinite(rate) ? amt * rate : 0;
  };

  const owedByUs = debts.filter((d) => d.direction === "owed_by_us");
  const owedToUs = debts.filter((d) => d.direction === "owed_to_us");

  const activeOwedByUs = owedByUs.filter((d) => d.status === "active" && Number(d.current_balance) > 0);
  const totalOwedBase = activeOwedByUs.reduce((s, d) => s + toBase(Number(d.current_balance), d.currency), 0);
  const totalReceivableBase = owedToUs
    .filter((d) => d.status === "active")
    .reduce((s, d) => s + toBase(Number(d.current_balance), d.currency), 0);
  const totalMinBase = activeOwedByUs.reduce((s, d) => s + toBase(Number(d.minimum_payment), d.currency), 0);

  const simInputs = useMemo(
    () =>
      activeOwedByUs.map((d) => ({
        id: d.id,
        name: d.name,
        currentBalance: toBase(Number(d.current_balance), d.currency),
        interestRateApr: Number(d.interest_rate_apr),
        minimumPayment: toBase(Number(d.minimum_payment), d.currency),
      })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeOwedByUs, baseCurrency, liveRatesToBase]
  );

  const snowball = useMemo(
    () => simulateDebtPayoff(simInputs, Number(extraMonthly) || 0, "snowball"),
    [simInputs, extraMonthly]
  );
  const avalanche = useMemo(
    () => simulateDebtPayoff(simInputs, Number(extraMonthly) || 0, "avalanche"),
    [simInputs, extraMonthly]
  );

  async function handleCreateDebt(e: React.FormEvent) {
    e.preventDefault();
    const o = Number(origAmt);
    const c = currBal.trim() === "" ? o : Number(currBal);
    if (!name.trim() || !Number.isFinite(o) || o <= 0) {
      toast.error("Enter a valid name and positive amount.");
      return;
    }
    setBusy(true);
    try {
      const { error } = await createClient().from("debts_and_ious").insert({
        household_id: householdId,
        created_by: userId,
        direction,
        debt_type: debtType,
        name: name.trim(),
        counterparty: counterparty.trim() || null,
        currency,
        original_amount: o,
        current_balance: Math.max(0, c),
        interest_rate_apr: Math.max(0, Number(apr || 0)),
        minimum_payment: Math.max(0, Number(minPay || 0)),
        due_day: dueDay ? Number(dueDay) : null,
        notes: notes.trim() || null,
      });
      if (error) throw new Error(error.message);
      toast.success(direction === "owed_by_us" ? "Debt / loan added" : "IOU added");
      setAddOpen(false);
      setName("");
      setCounterparty("");
      setOrigAmt("");
      setCurrBal("");
      setApr("0");
      setMinPay("0");
      setNotes("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save debt/IOU");
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    setBusy(true);
    try {
      await new FinancialEngine(createClient()).recordDebtPayment({
        householdId,
        debtId: payTarget.id,
        amount: Number(payAmount),
        interestAmount: Number(payInterest || 0),
        sourceEnvelopeId: payEnvId && payEnvId !== "__none__" ? payEnvId : null,
        accountId: payAccountId || null,
        feeAmount: Number(payFee || 0),
      });
      toast.success(
        payTarget.direction === "owed_by_us"
          ? "Debt payment recorded on ledger"
          : "IOU repayment recorded as income"
      );
      setPayTarget(null);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Payment failed");
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteDebt(d: DebtRowItem) {
    if (!confirm(`Remove "${d.name}" from your list?`)) return;
    const { error } = await createClient().from("debts_and_ious").delete().eq("id", d.id);
    if (error) {
      toast.error(error.message);
      return;
    }
    toast.success("Removed");
    router.refresh();
  }

  function renderDebtCard(d: DebtRowItem) {
    const orig = Number(d.original_amount);
    const curr = Number(d.current_balance);
    const pctPaid = orig > 0 ? Math.min(100, Math.max(0, ((orig - curr) / orig) * 100)) : 0;

    return (
      <Card key={d.id}>
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="font-semibold text-sm">{d.name}</p>
                <Badge variant="outline" className="text-[10px]">
                  {DEBT_TYPE_LABELS[d.debt_type] ?? d.debt_type}
                </Badge>
                {d.status === "paid_off" ? (
                  <Badge variant="success" className="text-[10px] gap-1">
                    <CheckCircle2 className="h-3 w-3" /> Paid Off
                  </Badge>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                {d.counterparty ? `${d.counterparty} · ` : ""}
                {Number(d.interest_rate_apr) > 0 ? `${d.interest_rate_apr}% APR · ` : "0% interest · "}
                {Number(d.minimum_payment) > 0 ? `Min ${formatMoney(d.minimum_payment, d.currency)}/mo` : "Flexible"}
                {d.due_day ? ` · Due day ${d.due_day}` : ""}
              </p>
            </div>
            <div className="text-right">
              <ForeignAmount
                amount={d.current_balance}
                currency={d.currency}
                baseCurrency={baseCurrency}
                ratesToBase={liveRatesToBase}
                align="right"
                amountClassName="font-bold text-base"
              />
              <p className="text-[10px] text-muted-foreground tabular-nums">
                of {formatMoney(orig, d.currency)}
              </p>
            </div>
          </div>

          <div className="space-y-1">
            <Progress value={pctPaid} />
            <p className="text-[11px] text-muted-foreground">{Math.round(pctPaid)}% paid off</p>
          </div>

          {canManage ? (
            <div className="flex items-center justify-between pt-1">
              {d.status === "active" && curr > 0 ? (
                <Button
                  size="sm"
                  onClick={() => {
                    setPayTarget(d);
                    setPayAmount(
                      Number(d.minimum_payment) > 0
                        ? String(Math.min(curr, Number(d.minimum_payment)))
                        : String(curr)
                    );
                    setPayInterest("0");
                    setPayAccountId(accounts.find((a) => a.currency === d.currency)?.id ?? "");
                    setPayEnvId("__none__");
                    setPayFee("0");
                  }}
                >
                  {d.direction === "owed_by_us" ? "Record Payment" : "Log Repayment Received"}
                </Button>
              ) : (
                <span />
              )}
              <Button size="icon" variant="ghost" className="h-8 w-8 text-destructive" onClick={() => void handleDeleteDebt(d)}>
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  const interestSaved = Math.max(0, snowball.totalInterestPaid - avalanche.totalInterestPaid);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <Scale className="h-6 w-6 text-primary" />
            Debts, Loans &amp; IOUs
          </h1>
          <p className="text-sm text-muted-foreground">
            Track money you owe, money owed to you, and compare Snowball vs. Avalanche payoff strategies.
          </p>
        </div>
        {canManage ? (
          <Dialog open={addOpen} onOpenChange={setAddOpen}>
            <DialogTrigger asChild>
              <Button size="sm">
                <Plus className="h-4 w-4" />
                Add Debt / IOU
              </Button>
            </DialogTrigger>
            <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
              <DialogHeader>
                <DialogTitle>New Debt, Loan, or IOU</DialogTitle>
                <DialogDescription>Track mortgages, car loans, credit cards, or informal family IOUs.</DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreateDebt} className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={direction === "owed_by_us" ? "default" : "outline"}
                    onClick={() => setDirection("owed_by_us")}
                  >
                    <ArrowUpRight className="h-4 w-4" /> We Owe
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={direction === "owed_to_us" ? "default" : "outline"}
                    onClick={() => setDirection("owed_to_us")}
                  >
                    <ArrowDownLeft className="h-4 w-4" /> Owed to Us (IOU)
                  </Button>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Name</Label>
                    <Input required placeholder={direction === "owed_by_us" ? "Car Loan" : "Loan to Brother"} value={name} onChange={(e) => setName(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Type</Label>
                    <Select value={debtType} onValueChange={setDebtType}>
                      <SelectTrigger><SelectValue /></SelectTrigger>
                      <SelectContent>
                        {Object.entries(DEBT_TYPE_LABELS).map(([k, v]) => (
                          <SelectItem key={k} value={k}>{v}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Lender / Person</Label>
                    <Input placeholder="CRDB / Uncle Ali" value={counterparty} onChange={(e) => setCounterparty(e.target.value)} />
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
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <Label>Original Amount</Label>
                    <Input type="number" step="any" min="0.01" required value={origAmt} onChange={(e) => setOrigAmt(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Current Balance</Label>
                    <Input type="number" step="any" min="0" placeholder="Defaults to original" value={currBal} onChange={(e) => setCurrBal(e.target.value)} />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <Label>APR (%)</Label>
                    <Input type="number" step="any" min="0" value={apr} onChange={(e) => setApr(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Min / Month</Label>
                    <Input type="number" step="any" min="0" value={minPay} onChange={(e) => setMinPay(e.target.value)} />
                  </div>
                  <div className="space-y-1.5">
                    <Label>Due Day</Label>
                    <Input type="number" min={1} max={31} placeholder="1-31" value={dueDay} onChange={(e) => setDueDay(e.target.value)} />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label>Notes (optional)</Label>
                  <Input value={notes} onChange={(e) => setNotes(e.target.value)} />
                </div>

                <DialogFooter>
                  <Button type="submit" disabled={busy}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Save
                  </Button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        ) : null}
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total We Owe</CardDescription>
            <CardTitle className="text-lg sm:text-2xl tabular-nums text-destructive">
              {formatMoney(totalOwedBase, baseCurrency)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Owed to Us (IOUs)</CardDescription>
            <CardTitle className="text-lg sm:text-2xl tabular-nums text-success">
              {formatMoney(totalReceivableBase, baseCurrency)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Monthly Minimums</CardDescription>
            <CardTitle className="text-lg sm:text-2xl tabular-nums">
              {formatMoney(totalMinBase, baseCurrency)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Active Debts</CardDescription>
            <CardTitle className="text-2xl tabular-nums">{activeOwedByUs.length}</CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Tabs defaultValue="owed">
        <TabsList>
          <TabsTrigger value="owed">What We Owe ({owedByUs.length})</TabsTrigger>
          <TabsTrigger value="ious">Money Owed to Us ({owedToUs.length})</TabsTrigger>
          <TabsTrigger value="sim">
            <Calculator className="h-3.5 w-3.5 mr-1.5" />
            Payoff Simulator
          </TabsTrigger>
        </TabsList>

        <TabsContent value="owed" className="grid grid-cols-1 gap-4 md:grid-cols-2 mt-4">
          {owedByUs.length === 0 ? (
            <Card className="md:col-span-2">
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                No debts or loans recorded.
              </CardContent>
            </Card>
          ) : (
            owedByUs.map(renderDebtCard)
          )}
        </TabsContent>

        <TabsContent value="ious" className="grid grid-cols-1 gap-4 md:grid-cols-2 mt-4">
          {owedToUs.length === 0 ? (
            <Card className="md:col-span-2">
              <CardContent className="p-8 text-center text-sm text-muted-foreground">
                No personal IOUs owed to your household yet.
              </CardContent>
            </Card>
          ) : (
            owedToUs.map(renderDebtCard)
          )}
        </TabsContent>

        <TabsContent value="sim" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Snowball vs. Avalanche Simulator</CardTitle>
              <CardDescription>
                Add an extra monthly amount on top of your minimums to see how fast you can become debt-free.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="max-w-xs space-y-1.5">
                <Label>Extra monthly payment ({baseCurrency})</Label>
                <Input
                  type="number"
                  min="0"
                  step="any"
                  value={extraMonthly}
                  onChange={(e) => setExtraMonthly(e.target.value)}
                />
              </div>

              {activeOwedByUs.length === 0 ? (
                <p className="text-sm text-muted-foreground">Add at least one active debt to run the simulator.</p>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {[
                    { title: "Snowball (Smallest Balance First)", desc: "Builds quick wins & motivation", data: snowball },
                    { title: "Avalanche (Highest APR First)", desc: "Minimizes total interest paid", data: avalanche },
                  ].map((item) => (
                    <div key={item.title} className="rounded-xl border border-border p-4 space-y-3 bg-secondary/20">
                      <div>
                        <p className="font-semibold text-sm">{item.title}</p>
                        <p className="text-xs text-muted-foreground">{item.desc}</p>
                      </div>
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div className="rounded-lg bg-card border border-border p-2.5">
                          <p className="text-[11px] text-muted-foreground">Debt-Free In</p>
                          <p className="font-bold text-lg tabular-nums">{item.data.monthsToPayoff} mo</p>
                        </div>
                        <div className="rounded-lg bg-card border border-border p-2.5">
                          <p className="text-[11px] text-muted-foreground">Total Interest</p>
                          <p className="font-bold text-lg tabular-nums">
                            {formatMoney(item.data.totalInterestPaid, baseCurrency)}
                          </p>
                        </div>
                      </div>
                      <div className="space-y-1 text-xs">
                        <p className="font-semibold text-muted-foreground">Payoff Order</p>
                        {item.data.payoffOrder.map((p, i) => (
                          <div key={p.id} className="flex justify-between">
                            <span>{i + 1}. {p.name}</span>
                            <span className="tabular-nums text-muted-foreground">Month {p.payoffMonth}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {interestSaved > 0 ? (
                <p className="text-xs font-medium text-success">
                  Avalanche saves {formatMoney(interestSaved, baseCurrency)} in total interest compared to Snowball.
                </p>
              ) : null}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>

      {/* Record Payment Modal */}
      <Dialog open={Boolean(payTarget)} onOpenChange={(o) => !o && setPayTarget(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {payTarget?.direction === "owed_by_us" ? `Pay "${payTarget?.name}"` : `Receive Repayment: "${payTarget?.name}"`}
            </DialogTitle>
            <DialogDescription>
              Posts directly to your immutable ledger and reduces the remaining balance.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleRecordPayment} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Total Amount ({payTarget?.currency})</Label>
                <Input type="number" step="any" min="0.01" required value={payAmount} onChange={(e) => setPayAmount(e.target.value)} />
              </div>
              {payTarget?.direction === "owed_by_us" ? (
                <div className="space-y-1.5">
                  <Label>Interest Portion</Label>
                  <Input type="number" step="any" min="0" value={payInterest} onChange={(e) => setPayInterest(e.target.value)} />
                </div>
              ) : null}
            </div>
            <div className="space-y-1.5">
              <Label>{payTarget?.direction === "owed_by_us" ? "Pay From Account" : "Deposit Into Account"}</Label>
              <Select value={payAccountId} onValueChange={setPayAccountId}>
                <SelectTrigger><SelectValue placeholder="Choose account" /></SelectTrigger>
                <SelectContent>
                  {accounts
                    .filter((a) => a.currency === payTarget?.currency)
                    .map((a) => (
                      <SelectItem key={a.id} value={a.id}>{a.name} ({a.currency})</SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            {payTarget?.direction === "owed_by_us" ? (
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <Label>Envelope Tag (optional)</Label>
                  <Select value={payEnvId} onValueChange={setPayEnvId}>
                    <SelectTrigger><SelectValue /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">No Envelope</SelectItem>
                      {envelopes
                        .filter((e) => e.currency === payTarget?.currency)
                        .map((e) => (
                          <SelectItem key={e.id} value={e.id}>{e.name}</SelectItem>
                        ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Bank Charges</Label>
                  <Input type="number" step="any" min="0" value={payFee} onChange={(e) => setPayFee(e.target.value)} />
                </div>
              </div>
            ) : null}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setPayTarget(null)}>Cancel</Button>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                Confirm
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
