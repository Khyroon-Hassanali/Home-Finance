"use client";

import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ShieldCheck, Sparkles, TrendingUp } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatMoney } from "@/lib/finance/money";

export interface NetWorthPoint {
  month: string;
  netWorth: number;
  assets: number;
  liabilities: number;
}

export interface WealthAndWrappedProps {
  baseCurrency: string;
  currentNetWorth: number;
  totalAssets: number;
  totalLiabilities: number;
  totalReceivables: number;
  projected30Days: number;
  projected90Days: number;
  netMonthlyCashFlow: number;
  history: NetWorthPoint[];
  wrapped: {
    monthLabel: string;
    income: number;
    spend: number;
    prevSpend: number;
    savingsRatePct: number;
    emergencyRunwayMonths: number;
    ageOfMoneyDays: number;
    topCategory: string;
    topMerchant: string;
  };
}

export function WealthAndWrapped({
  baseCurrency,
  currentNetWorth,
  totalAssets,
  totalLiabilities,
  totalReceivables,
  projected30Days,
  projected90Days,
  netMonthlyCashFlow,
  history,
  wrapped,
}: WealthAndWrappedProps) {
  const spendDeltaPct =
    wrapped.prevSpend > 0
      ? Math.round(((wrapped.spend - wrapped.prevSpend) / wrapped.prevSpend) * 100)
      : 0;

  return (
    <Tabs defaultValue="networth" className="space-y-4">
      <TabsList>
        <TabsTrigger value="networth" className="gap-1.5">
          <TrendingUp className="h-3.5 w-3.5" />
          Net Worth &amp; Forecast
        </TabsTrigger>
        <TabsTrigger value="wrapped" className="gap-1.5">
          <Sparkles className="h-3.5 w-3.5" />
          Monthly Wrapped
        </TabsTrigger>
      </TabsList>

      <TabsContent value="networth" className="space-y-4">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Net Worth</CardDescription>
              <CardTitle className="text-xl sm:text-2xl tabular-nums text-primary">
                {formatMoney(currentNetWorth, baseCurrency)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Assets − Liabilities
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Total Assets &amp; IOUs</CardDescription>
              <CardTitle className="text-xl sm:text-2xl tabular-nums">
                {formatMoney(totalAssets, baseCurrency)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Includes {formatMoney(totalReceivables, baseCurrency)} owed to us
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>30-Day Cash Forecast</CardDescription>
              <CardTitle className="text-xl sm:text-2xl tabular-nums">
                {formatMoney(projected30Days, baseCurrency)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {netMonthlyCashFlow >= 0 ? "+" : ""}
              {formatMoney(netMonthlyCashFlow, baseCurrency)}/mo net
            </CardContent>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>90-Day Cash Forecast</CardDescription>
              <CardTitle className="text-xl sm:text-2xl tabular-nums">
                {formatMoney(projected90Days, baseCurrency)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Liabilities: {formatMoney(totalLiabilities, baseCurrency)}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Net Worth Over Time</CardTitle>
            <CardDescription>
              Automatically snapshotted monthly whenever you open Reports.
            </CardDescription>
          </CardHeader>
          <CardContent className="h-60">
            {history.length === 0 ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                Your first monthly snapshot has been recorded.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history}>
                  <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                  <XAxis dataKey="month" fontSize={12} />
                  <YAxis fontSize={11} width={72} />
                  <Tooltip formatter={(val: number) => formatMoney(val, baseCurrency)} />
                  <Area
                    type="monotone"
                    dataKey="netWorth"
                    name="Net Worth"
                    stroke="#0f766e"
                    fill="#0f766e"
                    fillOpacity={0.18}
                    strokeWidth={2}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      </TabsContent>

      <TabsContent value="wrapped">
        <Card className="border-primary/25 bg-gradient-to-br from-card to-accent/25">
          <CardHeader>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 font-serif text-xl">
                  <Sparkles className="h-5 w-5 text-primary" />
                  {wrapped.monthLabel} — Household Wrapped
                </CardTitle>
                <CardDescription>
                  Your household financial health &amp; spending review at a glance.
                </CardDescription>
              </div>
              <Badge variant={wrapped.savingsRatePct >= 20 ? "success" : "secondary"} className="text-sm px-3 py-1">
                {wrapped.savingsRatePct}% Savings Rate
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-4 md:grid-cols-3">
            <div className="rounded-xl bg-card/90 border border-border p-3.5">
              <p className="text-xs text-muted-foreground">Income (30d)</p>
              <p className="text-lg font-bold tabular-nums text-success">
                {formatMoney(wrapped.income, baseCurrency)}
              </p>
            </div>
            <div className="rounded-xl bg-card/90 border border-border p-3.5">
              <p className="text-xs text-muted-foreground">Spending (30d)</p>
              <p className="text-lg font-bold tabular-nums">
                {formatMoney(wrapped.spend, baseCurrency)}
              </p>
              {wrapped.prevSpend > 0 ? (
                <p className={`text-[11px] font-medium ${spendDeltaPct > 0 ? "text-destructive" : "text-success"}`}>
                  {spendDeltaPct > 0 ? `+${spendDeltaPct}%` : `${spendDeltaPct}%`} vs prior 30d
                </p>
              ) : null}
            </div>
            <div className="rounded-xl bg-card/90 border border-border p-3.5">
              <p className="text-xs text-muted-foreground flex items-center gap-1">
                <ShieldCheck className="h-3.5 w-3.5 text-primary" />
                Emergency Runway
              </p>
              <p className="text-lg font-bold tabular-nums">
                {wrapped.emergencyRunwayMonths} months
              </p>
            </div>
            <div className="rounded-xl bg-card/90 border border-border p-3.5">
              <p className="text-xs text-muted-foreground">Age of Money</p>
              <p className="text-lg font-bold tabular-nums">{wrapped.ageOfMoneyDays} days</p>
            </div>
            <div className="rounded-xl bg-card/90 border border-border p-3.5">
              <p className="text-xs text-muted-foreground">Top Category</p>
              <p className="text-sm font-semibold truncate">{wrapped.topCategory || "—"}</p>
            </div>
            <div className="rounded-xl bg-card/90 border border-border p-3.5">
              <p className="text-xs text-muted-foreground">Top Merchant</p>
              <p className="text-sm font-semibold truncate">{wrapped.topMerchant || "—"}</p>
            </div>
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  );
}
