"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Receipt,
  RotateCcw,
  Scale,
  Sparkles,
  Split,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMoney } from "@/lib/finance/money";
import { simulateDebtPayoff, type DebtItemInput } from "@/lib/finance/calculators";

interface DemoEnvelope {
  id: string;
  name: string;
  priority: "essential" | "important" | "optional";
  color: string;
  target: number;
  balance: number;
  spent: number;
}

interface DemoTx {
  id: string;
  label: string;
  amount: number;
  targetName: string;
  timestamp: string;
}

function getScale(currency: string): number {
  const highUnit = new Set(["TZS", "KES", "UGX", "NGN", "RWF", "JPY", "IDR", "INR"]);
  if (currency === "TZS") return 1000;
  if (highUnit.has(currency)) return 100;
  return 1;
}

function buildInitialState(currency: string) {
  const s = getScale(currency);
  const pool = 1500 * s;
  const envelopes: DemoEnvelope[] = [
    {
      id: "groceries",
      name: "Groceries",
      priority: "essential",
      color: "#0f766e",
      target: 500 * s,
      balance: 320 * s,
      spent: 180 * s,
    },
    {
      id: "transport",
      name: "Transport & Fuel",
      priority: "essential",
      color: "#2563eb",
      target: 200 * s,
      balance: 140 * s,
      spent: 60 * s,
    },
    {
      id: "rent",
      name: "Rent Sinking Fund",
      priority: "essential",
      color: "#A4854D",
      target: 800 * s,
      balance: 500 * s,
      spent: 0,
    },
    {
      id: "fun",
      name: "Family Dining & Fun",
      priority: "optional",
      color: "#7c3aed",
      target: 180 * s,
      balance: 120 * s,
      spent: 60 * s,
    },
  ];
  const debts: DebtItemInput[] = [
    {
      id: "card",
      name: "Credit Card",
      currentBalance: 1200 * s,
      interestRateApr: 21.5,
      minimumPayment: 65 * s,
    },
    {
      id: "appliance",
      name: "Home Solar Plan",
      currentBalance: 650 * s,
      interestRateApr: 9.0,
      minimumPayment: 45 * s,
    },
    {
      id: "car",
      name: "Family Car Loan",
      currentBalance: 4200 * s,
      interestRateApr: 13.5,
      minimumPayment: 160 * s,
    },
  ];
  return { scale: s, pool, envelopes, debts };
}

export function DemoSandbox({ localCurrency }: { localCurrency: string }) {
  const initial = useMemo(() => buildInitialState(localCurrency), [localCurrency]);
  const [pool, setPool] = useState(initial.pool);
  const [envelopes, setEnvelopes] = useState<DemoEnvelope[]>(initial.envelopes);
  const [txs, setTxs] = useState<DemoTx[]>([
    {
      id: "seed-1",
      label: "Weekly Supermarket",
      amount: 120 * initial.scale,
      targetName: "Groceries",
      timestamp: "Sample entry",
    },
    {
      id: "seed-2",
      label: "City Fuel Top-up",
      amount: 60 * initial.scale,
      targetName: "Transport & Fuel",
      timestamp: "Sample entry",
    },
  ]);

  // Quick Expense / Split state
  const [expDesc, setExpDesc] = useState("Weekend Market & Taxi");
  const [expAmt, setExpAmt] = useState(String(50 * initial.scale));
  const [expEnvId, setExpEnvId] = useState("groceries");
  const [isSplit, setIsSplit] = useState(false);
  const [splitEnvId2, setSplitEnvId2] = useState("transport");

  // Debt Payoff state
  const [extraMonthly, setExtraMonthly] = useState(150 * initial.scale);

  const snowball = useMemo(
    () => simulateDebtPayoff(initial.debts, extraMonthly, "snowball"),
    [initial.debts, extraMonthly]
  );
  const avalanche = useMemo(
    () => simulateDebtPayoff(initial.debts, extraMonthly, "avalanche"),
    [initial.debts, extraMonthly]
  );

  const interestSaved = Math.max(0, snowball.totalInterestPaid - avalanche.totalInterestPaid);

  function resetAll() {
    const fresh = buildInitialState(localCurrency);
    setPool(fresh.pool);
    setEnvelopes(fresh.envelopes);
    setExtraMonthly(150 * fresh.scale);
    setTxs([
      {
        id: "seed-1",
        label: "Weekly Supermarket",
        amount: 120 * fresh.scale,
        targetName: "Groceries",
        timestamp: "Sample entry",
      },
      {
        id: "seed-2",
        label: "City Fuel Top-up",
        amount: 60 * fresh.scale,
        targetName: "Transport & Fuel",
        timestamp: "Sample entry",
      },
    ]);
    toast.success("Sample sandbox reset");
  }

  function allocateTenPercent(envId: string) {
    const targetEnv = envelopes.find((e) => e.id === envId);
    if (!targetEnv) return;
    const chunk = Math.round(targetEnv.target * 0.1);
    const amount = Math.min(chunk, pool);
    if (amount <= 0) {
      toast.info("Monthly Cash Pool is empty — reset sandbox to top up.");
      return;
    }
    setPool((p) => p - amount);
    setEnvelopes((prev) =>
      prev.map((e) => (e.id === envId ? { ...e, balance: e.balance + amount } : e))
    );
    toast.success(`Allocated ${formatMoney(amount, localCurrency)} to ${targetEnv.name}`);
  }

  function autoFillRemaining() {
    let remaining = pool;
    if (remaining <= 0) {
      toast.info("Monthly Cash Pool is already allocated.");
      return;
    }
    const next = envelopes.map((e) => {
      const gap = Math.max(0, e.target - e.balance);
      const fill = Math.min(gap, remaining);
      remaining -= fill;
      return fill > 0 ? { ...e, balance: e.balance + fill } : e;
    });
    const used = pool - remaining;
    setEnvelopes(next);
    setPool(remaining);
    toast.success(
      used > 0
        ? `Auto-filled ${formatMoney(used, localCurrency)} across underfunded envelopes`
        : "Every envelope is already at target!"
    );
  }

  function recordDemoExpense(e: React.FormEvent) {
    e.preventDefault();
    const amt = Number(expAmt);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast.error("Enter a positive sample amount.");
      return;
    }
    const label = expDesc.trim() || "Sample Expense";
    if (isSplit && splitEnvId2 !== expEnvId) {
      const half1 = Math.round((amt / 2) * 100) / 100;
      const half2 = Math.round((amt - half1) * 100) / 100;
      const env1 = envelopes.find((x) => x.id === expEnvId);
      const env2 = envelopes.find((x) => x.id === splitEnvId2);
      setEnvelopes((prev) =>
        prev.map((item) => {
          if (item.id === expEnvId) {
            return { ...item, balance: item.balance - half1, spent: item.spent + half1 };
          }
          if (item.id === splitEnvId2) {
            return { ...item, balance: item.balance - half2, spent: item.spent + half2 };
          }
          return item;
        })
      );
      setTxs((prev) => [
        {
          id: `demo-${Date.now()}`,
          label: `${label} (Split 50/50)`,
          amount: amt,
          targetName: `${env1?.name ?? ""} + ${env2?.name ?? ""}`,
          timestamp: "Just now",
        },
        ...prev,
      ]);
      toast.success("Split sample expense logged!");
      return;
    }

    const env = envelopes.find((x) => x.id === expEnvId);
    setEnvelopes((prev) =>
      prev.map((item) =>
        item.id === expEnvId
          ? { ...item, balance: item.balance - amt, spent: item.spent + amt }
          : item
      )
    );
    setTxs((prev) => [
      {
        id: `demo-${Date.now()}`,
        label,
        amount: amt,
        targetName: env?.name ?? "Envelope",
        timestamp: "Just now",
      },
      ...prev,
    ]);
    toast.success(`Logged ${formatMoney(amt, localCurrency)} from ${env?.name}`);
  }

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-primary/25 bg-accent/35 p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <Badge variant="outline" className="mb-1.5 bg-card">
            <Sparkles className="h-3 w-3 mr-1 text-primary" />
            Interactive Sample Sandbox · Sample Data Only
          </Badge>
          <h1 className="font-serif text-2xl sm:text-3xl font-normal tracking-tight">
            Test Vellum&apos;s household ledger right here — zero signup required.
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Amounts are localized in <strong>{localCurrency}</strong>. Changes stay strictly in your browser tab.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button variant="outline" size="sm" onClick={resetAll}>
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </Button>
          <Button asChild size="sm">
            <Link href="/register">
              Start 14-Day Trial
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>
      </div>

      <Tabs defaultValue="envelopes" className="space-y-5">
        <TabsList className="grid w-full grid-cols-3 max-w-xl">
          <TabsTrigger value="envelopes" className="gap-1.5">
            <Wallet className="h-3.5 w-3.5" />
            Envelopes
          </TabsTrigger>
          <TabsTrigger value="expenses" className="gap-1.5">
            <Receipt className="h-3.5 w-3.5" />
            Expense &amp; Split
          </TabsTrigger>
          <TabsTrigger value="debts" className="gap-1.5">
            <Scale className="h-3.5 w-3.5" />
            Debt Simulator
          </TabsTrigger>
        </TabsList>

        <TabsContent value="envelopes" className="space-y-4">
          <Card>
            <CardContent className="pt-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs uppercase tracking-wider text-muted-foreground font-semibold">
                  Monthly Cash Pool (Unallocated)
                </p>
                <p className="text-3xl font-bold tabular-nums mt-0.5">
                  {formatMoney(pool, localCurrency)}
                </p>
              </div>
              <Button onClick={autoFillRemaining} disabled={pool <= 0}>
                <Sparkles className="h-4 w-4" />
                Auto-Fill Remaining Gaps
              </Button>
            </CardContent>
          </Card>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {envelopes.map((env) => {
              const pct = env.target > 0 ? Math.min(100, Math.max(0, (env.balance / env.target) * 100)) : 0;
              const gap = Math.max(0, env.target - env.balance);
              return (
                <Card key={env.id}>
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-base flex items-center gap-2">
                        <span
                          className="inline-block h-3 w-3 rounded-full"
                          style={{ backgroundColor: env.color }}
                        />
                        {env.name}
                      </CardTitle>
                      <Badge variant="outline" className="capitalize text-[10px]">
                        {env.priority}
                      </Badge>
                    </div>
                    <CardDescription className="tabular-nums">
                      Target: {formatMoney(env.target, localCurrency)} · Spent: {formatMoney(env.spent, localCurrency)}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    <div className="flex items-baseline justify-between">
                      <span className="text-2xl font-bold tabular-nums">
                        {formatMoney(env.balance, localCurrency)}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {gap > 0 ? `Short ${formatMoney(gap, localCurrency)}` : "Fully funded"}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                      <div
                        className="h-full transition-all duration-300"
                        style={{ width: `${pct}%`, backgroundColor: env.color }}
                      />
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="w-full"
                      disabled={pool <= 0}
                      onClick={() => allocateTenPercent(env.id)}
                    >
                      Allocate +10% ({formatMoney(Math.round(env.target * 0.1), localCurrency)})
                    </Button>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </TabsContent>

        <TabsContent value="expenses" className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Log a Sample Expense or Split</CardTitle>
              <CardDescription>
                Watch your envelope balances and spending progress update instantaneously.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={recordDemoExpense} className="space-y-4">
                <div className="space-y-1.5">
                  <Label>Description</Label>
                  <Input value={expDesc} onChange={(e) => setExpDesc(e.target.value)} />
                </div>
                <div className="space-y-1.5">
                  <Label>Amount ({localCurrency})</Label>
                  <Input
                    type="number"
                    min="1"
                    step="any"
                    value={expAmt}
                    onChange={(e) => setExpAmt(e.target.value)}
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label>{isSplit ? "First Envelope (50%)" : "Envelope"}</Label>
                    <Select value={expEnvId} onValueChange={setExpEnvId}>
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {envelopes.map((e) => (
                          <SelectItem key={e.id} value={e.id}>
                            {e.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  {isSplit ? (
                    <div className="space-y-1.5">
                      <Label>Second Envelope (50%)</Label>
                      <Select value={splitEnvId2} onValueChange={setSplitEnvId2}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {envelopes.map((e) => (
                            <SelectItem key={e.id} value={e.id}>
                              {e.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setIsSplit((v) => !v)}
                  >
                    <Split className="h-3.5 w-3.5" />
                    {isSplit ? "Single Envelope" : "Split 50/50 Across Two"}
                  </Button>
                  <Button type="submit">Log Sample Expense</Button>
                </div>
              </form>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Recent Sandbox Activity</CardTitle>
              <CardDescription>{txs.length} sample entries</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {txs.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium truncate">{t.label}</p>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {t.targetName} · {t.timestamp}
                    </p>
                  </div>
                  <span className="font-semibold tabular-nums shrink-0 ml-2">
                    -{formatMoney(t.amount, localCurrency)}
                  </span>
                </div>
              ))}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="debts" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Snowball vs. Avalanche Payoff Simulator</CardTitle>
              <CardDescription>
                Powered by Vellum&apos;s real payoff engine. Drag the slider to see how extra monthly payments accelerate debt freedom.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <Label>Extra Monthly Payment</Label>
                  <span className="font-bold tabular-nums text-primary">
                    {formatMoney(extraMonthly, localCurrency)} / mo
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={600 * initial.scale}
                  step={25 * initial.scale}
                  value={extraMonthly}
                  onChange={(e) => setExtraMonthly(Number(e.target.value))}
                  className="w-full accent-primary cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="rounded-xl border border-border p-4 space-y-2">
                  <Badge variant="outline">Snowball (Smallest First)</Badge>
                  <p className="text-2xl font-bold tabular-nums">
                    {snowball.monthsToPayoff} months
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Total interest: {formatMoney(snowball.totalInterestPaid, localCurrency)}
                  </p>
                </div>
                <div className="rounded-xl border border-primary/40 bg-accent/25 p-4 space-y-2">
                  <Badge>Avalanche (Highest APR First)</Badge>
                  <p className="text-2xl font-bold tabular-nums">
                    {avalanche.monthsToPayoff} months
                  </p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    Total interest: {formatMoney(avalanche.totalInterestPaid, localCurrency)}
                  </p>
                  {interestSaved > 0 ? (
                    <p className="text-xs font-semibold text-primary tabular-nums">
                      Saves {formatMoney(interestSaved, localCurrency)} vs. Snowball
                    </p>
                  ) : null}
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
