"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format, startOfDay, subDays } from "date-fns";
import { useTheme } from "next-themes";
import { ArrowRight, ChevronLeft, ChevronRight } from "lucide-react";
import {
  BarChart,
  Bar,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { formatMoney } from "@/lib/finance/money";
import { cn } from "@/lib/utils";

export interface EnvelopeChartDatum {
  id: string;
  name: string;
  balance: number;
  target: number;
}

export interface DashboardExpenseDatum {
  occurredAt: string;
  envelopeId: string | null;
  envelopeName: string;
  envelopeColor: string;
  amountBase: number;
}

type RangeKey = "today" | "3d" | "week" | "2weeks" | "month";

const RANGE_OPTIONS: Array<{ value: RangeKey; label: string; days: number }> = [
  { value: "today", label: "Today", days: 0 },
  { value: "3d", label: "Last 3 days", days: 2 },
  { value: "week", label: "This week", days: 6 },
  { value: "2weeks", label: "2 weeks", days: 13 },
  { value: "month", label: "One month", days: 29 },
];

const FALLBACK_COLORS = [
  "#0f766e",
  "#0284c7",
  "#4f46e5",
  "#d97706",
  "#059669",
  "#dc2626",
  "#7c3aed",
];

function formatCompactAxis(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "0";
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) {
    return `${sign}${Number((abs / 1_000_000_000).toFixed(1))}B`;
  }
  if (abs >= 1_000_000) {
    return `${sign}${Number((abs / 1_000_000).toFixed(1))}M`;
  }
  if (abs >= 1_000) {
    return `${sign}${Number((abs / 1_000).toFixed(1))}k`;
  }
  return `${Math.round(value)}`;
}

interface EnvelopeTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: Array<{
    dataKey?: string | number;
    value?: number | string;
    payload?: EnvelopeChartDatum;
  }>;
  baseCurrency: string;
}

function EnvelopeTooltip({ active, label, payload, baseCurrency }: EnvelopeTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const datum = payload[0]?.payload;
  const targetVal = Number(
    datum?.target ?? payload.find((p) => p.dataKey === "target")?.value ?? 0
  );
  const balanceVal = Number(
    datum?.balance ?? payload.find((p) => p.dataKey === "balance")?.value ?? 0
  );
  const title = String(datum?.name ?? label ?? "");

  return (
    <div className="min-w-[180px] rounded-[8px] border border-[#A4854D] bg-[#141517] px-3 py-2.5 shadow-xl">
      <p className="mb-1.5 text-xs font-bold text-[#F3EDE2]">{title}</p>
      <div className="space-y-1 text-xs">
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#9CA3AF]">Target</span>
          <span className="font-medium tabular-nums text-[#9CA3AF]">
            {formatMoney(targetVal, baseCurrency)}
          </span>
        </div>
        <div className="flex items-center justify-between gap-4">
          <span className="text-[#9CA3AF]">Balance</span>
          <span className="font-semibold tabular-nums text-[#A4854D]">
            {formatMoney(balanceVal, baseCurrency)}
          </span>
        </div>
      </div>
    </div>
  );
}

export function DashboardCharts({
  envelopeData,
  recentExpenses,
  baseCurrency,
}: {
  envelopeData: EnvelopeChartDatum[];
  recentExpenses: DashboardExpenseDatum[];
  baseCurrency: string;
}) {
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const isDark = resolvedTheme !== "light";
  const [activeSlide, setActiveSlide] = useState<0 | 1>(0);
  const [range, setRange] = useState<RangeKey>("month");
  const [isMobile, setIsMobile] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  const rangeMeta = RANGE_OPTIONS.find((r) => r.value === range) ?? RANGE_OPTIONS[4]!;
  const { fromIso, toIso, spendingData, rangeTotal } = useMemo(() => {
    const now = new Date();
    const start = startOfDay(subDays(now, rangeMeta.days));
    const startMs = start.getTime();
    const grouped = new Map<
      string,
      { id: string | null; name: string; value: number; color: string }
    >();
    let total = 0;

    for (const exp of recentExpenses) {
      const ts = new Date(exp.occurredAt).getTime();
      if (!Number.isFinite(ts) || ts < startMs) continue;
      total += exp.amountBase;
      const key = exp.envelopeId ?? exp.envelopeName;
      const prev = grouped.get(key) ?? {
        id: exp.envelopeId,
        name: exp.envelopeName || "Uncategorized",
        value: 0,
        color: exp.envelopeColor || FALLBACK_COLORS[grouped.size % FALLBACK_COLORS.length]!,
      };
      prev.value += exp.amountBase;
      grouped.set(key, prev);
    }

    const sorted = Array.from(grouped.values()).sort((a, b) => b.value - a.value);
    return {
      fromIso: format(start, "yyyy-MM-dd"),
      toIso: format(now, "yyyy-MM-dd"),
      spendingData: sorted,
      rangeTotal: total,
    };
  }, [recentExpenses, rangeMeta.days]);

  const spendingReportHref = `/reports?report=spending_category&from=${fromIso}&to=${toIso}`;

  function handleTouchStart(e: React.TouchEvent) {
    touchStartX.current = e.touches[0]?.clientX ?? null;
  }

  function handleTouchEnd(e: React.TouchEvent) {
    if (touchStartX.current == null) return;
    const endX = e.changedTouches[0]?.clientX ?? touchStartX.current;
    const delta = endX - touchStartX.current;
    touchStartX.current = null;
    if (Math.abs(delta) > 45) {
      setActiveSlide(delta < 0 ? 1 : 0);
    }
  }

  return (
    <div
      className="space-y-3 w-full"
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
    >
      {/* Stack Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid w-full grid-cols-2 sm:inline-flex sm:w-auto items-center rounded-lg border border-border bg-card p-1 gap-1">
          <button
            type="button"
            onClick={() => setActiveSlide(0)}
            className={cn(
              "min-h-[44px] md:min-h-0 rounded-md px-3 py-2 md:py-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer",
              activeSlide === 0
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Envelope Balances
          </button>
          <button
            type="button"
            onClick={() => setActiveSlide(1)}
            className={cn(
              "min-h-[44px] md:min-h-0 rounded-md px-3 py-2 md:py-1.5 text-xs sm:text-sm font-medium transition-colors cursor-pointer",
              activeSlide === 1
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:text-foreground"
            )}
          >
            Spending Breakdown
          </button>
        </div>

        <div className="hidden sm:flex items-center gap-2">
          <span className="text-[11px] text-muted-foreground">
            Swipe or use arrows to switch
          </span>
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-11 w-11 md:h-7 md:w-7"
              aria-label="Previous chart"
              onClick={() => setActiveSlide(activeSlide === 0 ? 1 : 0)}
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="h-11 w-11 md:h-7 md:w-7"
              aria-label="Next chart"
              onClick={() => setActiveSlide(activeSlide === 0 ? 1 : 0)}
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>
      </div>

      {/* Full-Width Stacked Card */}
      {activeSlide === 0 ? (
        <Card className="w-full dark:bg-[#1A1B1E] dark:border-[#2A2824] transition-shadow hover:shadow-md">
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Envelope Balances vs Monthly Targets</CardTitle>
              <CardDescription>
                Full-width view in {baseCurrency} · Click any bar to open that envelope
              </CardDescription>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/envelopes">
                All Envelopes <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </CardHeader>
          <CardContent
            className={cn("w-full", !(envelopeData.length > 0 && isMobile) && "h-80")}
            style={
              envelopeData.length > 0 && isMobile
                ? { height: Math.max(280, envelopeData.length * 46) }
                : undefined
            }
          >
            {envelopeData.length === 0 ? (
              <Link
                href="/envelopes"
                className="flex h-full items-center justify-center text-sm text-muted-foreground hover:text-primary"
              >
                Add envelopes to visualize allocation vs targets →
              </Link>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  layout={isMobile ? "vertical" : "horizontal"}
                  data={envelopeData}
                  margin={
                    isMobile
                      ? { top: 8, right: 16, left: 4, bottom: 8 }
                      : { top: 8, right: 16, left: 0, bottom: 32 }
                  }
                  onClick={(state) => {
                    const rawIdx = state?.activeTooltipIndex;
                    const idx =
                      typeof rawIdx === "number"
                        ? rawIdx
                        : typeof rawIdx === "string"
                          ? Number(rawIdx)
                          : -1;
                    if (Number.isInteger(idx) && envelopeData[idx]) {
                      router.push(`/envelopes/${envelopeData[idx]!.id}`);
                    }
                  }}
                >
                  <CartesianGrid
                    vertical={isMobile}
                    horizontal={!isMobile}
                    stroke={isDark ? "#262522" : "#E6DFD3"}
                    strokeDasharray="3 3"
                  />
                  {isMobile ? (
                    <>
                      <XAxis
                        type="number"
                        tickFormatter={formatCompactAxis}
                        tick={{ fontSize: 11, fill: isDark ? "#9CA3AF" : "#6E6257" }}
                        axisLine={{ stroke: isDark ? "#262522" : "#DFD7C8" }}
                        tickLine={false}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={108}
                        tick={{ fontSize: 11, fill: isDark ? "#D1CCC2" : "#4A423B" }}
                        axisLine={false}
                        tickLine={false}
                        interval={0}
                      />
                    </>
                  ) : (
                    <>
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 11, fill: isDark ? "#D1CCC2" : "#4A423B" }}
                        axisLine={{ stroke: isDark ? "#262522" : "#DFD7C8" }}
                        tickLine={false}
                        angle={-15}
                        textAnchor="end"
                        interval={0}
                      />
                      <YAxis
                        tickFormatter={formatCompactAxis}
                        tick={{ fontSize: 11, fill: isDark ? "#9CA3AF" : "#6E6257" }}
                        axisLine={false}
                        tickLine={false}
                        width={56}
                      />
                    </>
                  )}
                  <Tooltip
                    cursor={{ fill: "rgba(164, 133, 77, 0.08)" }}
                    content={<EnvelopeTooltip baseCurrency={baseCurrency} />}
                  />
                  <Bar
                    dataKey="target"
                    name="Target"
                    fill="#A4854D"
                    activeBar={{ fill: "#B8985E" }}
                    radius={isMobile ? [0, 4, 4, 0] : [4, 4, 0, 0]}
                    className="cursor-pointer"
                  />
                  <Bar
                    dataKey="balance"
                    name="Balance"
                    fill="#5EA380"
                    activeBar={{ fill: "#72B794" }}
                    radius={isMobile ? [0, 4, 4, 0] : [4, 4, 0, 0]}
                    className="cursor-pointer"
                  />
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>
      ) : (
        <Card className="w-full dark:bg-[#1A1B1E] dark:border-[#2A2824] transition-shadow hover:shadow-md">
          <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Link href={spendingReportHref} className="group">
              <CardTitle className="group-hover:text-primary transition-colors">
                Spending Breakdown ({rangeMeta.label})
              </CardTitle>
              <CardDescription>
                Total: <strong className="text-foreground tabular-nums">{formatMoney(rangeTotal, baseCurrency)}</strong>{" "}
                · Click chart or row for detailed report
              </CardDescription>
            </Link>
            <div className="flex w-full sm:w-auto items-center gap-2 shrink-0">
              <Select value={range} onValueChange={(v) => setRange(v as RangeKey)}>
                <SelectTrigger className="w-full sm:w-36 h-11 md:h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {RANGE_OPTIONS.map((opt) => (
                    <SelectItem key={opt.value} value={opt.value}>
                      {opt.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button asChild variant="outline" size="sm">
                <Link href={spendingReportHref}>
                  Report <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
          </CardHeader>
          <CardContent>
            {spendingData.length === 0 ? (
              <Link
                href={spendingReportHref}
                className="flex h-64 items-center justify-center text-sm text-muted-foreground hover:text-primary"
              >
                No expenses recorded for {rangeMeta.label.toLowerCase()}. Click to open report →
              </Link>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-center">
                <div
                  className="h-72 w-full cursor-pointer"
                  onClick={() => router.push(spendingReportHref)}
                  title="Open detailed spending breakdown report"
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={spendingData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        innerRadius={58}
                        outerRadius={98}
                        paddingAngle={2}
                      >
                        {spendingData.map((entry, idx) => (
                          <Cell
                            key={entry.name}
                            fill={entry.color || FALLBACK_COLORS[idx % FALLBACK_COLORS.length]}
                          />
                        ))}
                      </Pie>
                      <Tooltip formatter={(val: number) => formatMoney(val, baseCurrency)} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>

                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {spendingData.map((item) => {
                    const pct =
                      rangeTotal > 0 ? Math.round((item.value / rangeTotal) * 100) : 0;
                    const rowHref = spendingReportHref;
                    return (
                      <Link
                        key={item.name}
                        href={rowHref}
                        className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2.5 hover:bg-secondary/60 transition-colors"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className="h-3 w-3 rounded-full shrink-0"
                            style={{ backgroundColor: item.color }}
                          />
                          <span className="text-sm font-medium truncate">{item.name}</span>
                        </div>
                        <div className="text-right shrink-0 tabular-nums">
                          <p className="text-sm font-semibold">
                            {formatMoney(item.value, baseCurrency)}
                          </p>
                          <p className="text-[11px] text-muted-foreground">{pct}%</p>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Dot indicators */}
      <div className="flex justify-center gap-1.5">
        {[0, 1].map((idx) => (
          <button
            key={idx}
            type="button"
            aria-label={`Show chart slide ${idx + 1}`}
            onClick={() => setActiveSlide(idx as 0 | 1)}
            className={cn(
              "h-2 rounded-full transition-all cursor-pointer",
              activeSlide === idx ? "w-6 bg-primary" : "w-2 bg-border hover:bg-muted-foreground"
            )}
          />
        ))}
      </div>
    </div>
  );
}
