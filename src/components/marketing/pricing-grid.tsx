"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Check, Info, Minus, Plus, SlidersHorizontal, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  calculateCustomPlanPrice,
  CUSTOM_PLAN_BOUNDS,
  CUSTOM_PLAN_RATES,
  DEFAULT_PLANS,
  formatMoneyAmount,
  formatPlanPrice,
  type BillingInterval,
  type CustomPlanSelection,
  type SubscriptionPlan,
} from "@/lib/saas/plans";

interface PricingGridProps {
  plans: SubscriptionPlan[];
  mode?: "public" | "billing";
  currentPlanCode?: string;
  currentStatus?: string;
  defaultCurrency?: "USD" | "TZS";
  onSelectPlan?: (
    plan: SubscriptionPlan,
    interval: BillingInterval,
    currency: "USD" | "TZS",
    customSelection?: CustomPlanSelection
  ) => void;
  busyPlanCode?: string | null;
}

const FIXED_PLAN_LABELS: Record<string, string> = {
  personal: "Starter",
  household: "Pro",
  family_plus: "Family",
};

function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function PricingGrid({
  plans,
  mode = "public",
  currentPlanCode,
  currentStatus,
  defaultCurrency = "USD",
  onSelectPlan,
  busyPlanCode,
}: PricingGridProps) {
  const [interval, setInterval] = useState<BillingInterval>("annual");
  const [currency, setCurrency] = useState<"USD" | "TZS">(defaultCurrency);
  const [customMembers, setCustomMembers] = useState<number>(CUSTOM_PLAN_BOUNDS.members.default);
  const [customAccounts, setCustomAccounts] = useState<number>(CUSTOM_PLAN_BOUNDS.accounts.default);
  const [customEnvelopes, setCustomEnvelopes] = useState<number>(
    CUSTOM_PLAN_BOUNDS.envelopes.default
  );

  const fixedPlans = useMemo(
    () => plans.filter((p) => p.code !== "custom" && p.code !== "founder_unlimited"),
    [plans]
  );

  const customPlan = useMemo(
    () =>
      plans.find((p) => p.code === "custom") ??
      DEFAULT_PLANS.find((p) => p.code === "custom")!,
    [plans]
  );

  const customQuote = useMemo(
    () =>
      calculateCustomPlanPrice({
        members: customMembers,
        accounts: customAccounts,
        envelopes: customEnvelopes,
      }),
    [customMembers, customAccounts, customEnvelopes]
  );

  const customPriceTotal =
    currency === "TZS"
      ? interval === "annual"
        ? customQuote.annualTzs
        : customQuote.monthlyTzs
      : interval === "annual"
        ? customQuote.annualUsd
        : customQuote.monthlyUsd;

  const customMonthlyEq =
    currency === "TZS"
      ? `≈ ${formatMoneyAmount(Math.round(customQuote.annualTzs / 12), "TZS")}/mo`
      : `≈ ${formatMoneyAmount(Math.round((customQuote.annualUsd / 12) * 100) / 100, "USD")}/mo`;

  const isCustomCurrent =
    mode === "billing" && currentPlanCode === "custom" && currentStatus === "active";

  return (
    <div className="space-y-8">
      {/* Controls */}
      <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
        <div className="inline-flex items-center rounded-xl border border-border bg-secondary/60 p-1">
          <button
            type="button"
            onClick={() => setInterval("monthly")}
            className={`rounded-lg px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
              interval === "monthly"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Monthly
          </button>
          <button
            type="button"
            onClick={() => setInterval("annual")}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
              interval === "annual"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground"
            }`}
          >
            Annual
            <Badge variant="success" className="px-1.5 py-0 text-[10px]">
              Save 17%
            </Badge>
          </button>
        </div>

        <div className="inline-flex items-center rounded-xl border border-border bg-secondary/60 p-1">
          {(["USD", "TZS"] as const).map((ccy) => (
            <button
              key={ccy}
              type="button"
              onClick={() => setCurrency(ccy)}
              className={`rounded-lg px-3.5 py-1.5 text-sm font-medium transition-colors cursor-pointer ${
                currency === ccy
                  ? "bg-card text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              {ccy === "USD" ? "USD ($)" : "TZS (TSh)"}
            </button>
          ))}
        </div>
      </div>

      {/* Fixed Tier Cards (Starter / Pro / Family) */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {fixedPlans.map((plan) => {
          const isCurrent =
            mode === "billing" &&
            currentPlanCode === plan.code &&
            currentStatus === "active";
          const highlights = Array.isArray(plan.features?.highlights)
            ? plan.features.highlights
            : [];
          const priceLabel = formatPlanPrice(plan, currency, interval);
          const perLabel = interval === "annual" ? "/ year" : "/ month";
          const monthlyEquivalent =
            interval === "annual"
              ? currency === "TZS"
                ? `≈ TSh ${Math.round(plan.annual_price_tzs / 12).toLocaleString("en-US")}/mo`
                : `≈ $${(plan.annual_price_usd / 12).toFixed(2)}/mo`
              : "Billed monthly · Cancel anytime";

          return (
            <Card
              key={plan.code}
              className={`relative flex flex-col justify-between transition-shadow ${
                plan.is_popular
                  ? "border-primary shadow-lg ring-1 ring-primary/30"
                  : "hover:shadow-md"
              }`}
            >
              {plan.is_popular ? (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <Badge className="gap-1 px-3 py-0.5 shadow-sm">
                    <Sparkles className="h-3 w-3" />
                    Most Popular
                  </Badge>
                </div>
              ) : null}

              <CardHeader className="space-y-2 pb-4">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-xl">{plan.name}</CardTitle>
                  {isCurrent ? <Badge variant="success">Current Plan</Badge> : null}
                </div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-primary">
                  1 household per license
                </p>
                <CardDescription className="min-h-[40px]">{plan.tagline}</CardDescription>
                <div className="pt-2">
                  <div className="flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-3xl font-bold tracking-tight">{priceLabel}</span>
                    <span className="text-sm text-muted-foreground">{perLabel}</span>
                  </div>
                  <p className="text-xs text-muted-foreground mt-1">{monthlyEquivalent}</p>
                </div>
              </CardHeader>

              <CardContent className="space-y-3 flex-1">
                <div className="grid grid-cols-3 gap-2 rounded-lg bg-secondary/60 p-2.5 text-center text-[11px] tabular-nums">
                  <div>
                    <p className="font-bold text-foreground">{plan.max_members}</p>
                    <p className="text-muted-foreground">
                      {plan.max_members === 1 ? "User" : "Users"}
                    </p>
                  </div>
                  <div>
                    <p className="font-bold text-foreground">{plan.max_accounts}</p>
                    <p className="text-muted-foreground">Accounts</p>
                  </div>
                  <div>
                    <p className="font-bold text-foreground">{plan.max_envelopes}</p>
                    <p className="text-muted-foreground">Envelopes</p>
                  </div>
                </div>

                <ul className="space-y-2.5 pt-2">
                  {highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2.5 text-sm">
                      <Check className="h-4 w-4 shrink-0 text-primary mt-0.5" />
                      <span className="text-foreground/90">{item}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>

              <CardFooter className="pt-4">
                {mode === "public" ? (
                  <Button
                    asChild
                    className="w-full"
                    variant={plan.is_popular ? "default" : "outline"}
                  >
                    <Link href={`/register?plan=${encodeURIComponent(plan.code)}`}>
                      Start 14-Day Free Trial
                    </Link>
                  </Button>
                ) : (
                  <Button
                    type="button"
                    className="w-full"
                    variant={plan.is_popular ? "default" : "outline"}
                    disabled={isCurrent || busyPlanCode === plan.code}
                    onClick={() => onSelectPlan?.(plan, interval, currency)}
                  >
                    {isCurrent
                      ? "Active Plan"
                      : busyPlanCode === plan.code
                        ? "Processing..."
                        : `Select ${plan.name}`}
                  </Button>
                )}
              </CardFooter>
            </Card>
          );
        })}
      </div>

      {/* Interactive Custom Plan Builder */}
      <Card className="border-primary/35 bg-card shadow-sm">
        <CardHeader className="pb-4 border-b border-border/70">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-primary" />
                <CardTitle className="text-xl">Custom Plan Calculator</CardTitle>
                {isCustomCurrent ? <Badge variant="success">Current Plan</Badge> : null}
              </div>
              <CardDescription>
                Select the exact number of users, accounts, and envelopes for one household
                workspace and see your subscription fee live.
              </CardDescription>
            </div>
            <Badge variant="outline" className="text-[11px]">
              1 household per license
            </Badge>
          </div>
        </CardHeader>

        <CardContent className="pt-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Controls */}
          <div className="lg:col-span-7 space-y-5">
            {(
              [
                {
                  id: "custom-users",
                  label: "Household Users",
                  hint: `${CUSTOM_PLAN_BOUNDS.members.min}–${CUSTOM_PLAN_BOUNDS.members.max} users · ${
                    currency === "TZS"
                      ? `${formatMoneyAmount(CUSTOM_PLAN_RATES.tzs.perMember, "TZS")}/user`
                      : `${formatMoneyAmount(CUSTOM_PLAN_RATES.usd.perMember, "USD")}/user`
                  }/mo`,
                  value: customMembers,
                  min: CUSTOM_PLAN_BOUNDS.members.min,
                  max: CUSTOM_PLAN_BOUNDS.members.max,
                  onChange: setCustomMembers,
                },
                {
                  id: "custom-accounts",
                  label: "Financial Accounts",
                  hint: `${CUSTOM_PLAN_BOUNDS.accounts.min}–${CUSTOM_PLAN_BOUNDS.accounts.max} accounts · ${
                    currency === "TZS"
                      ? `${formatMoneyAmount(CUSTOM_PLAN_RATES.tzs.perAccount, "TZS")}/account`
                      : `${formatMoneyAmount(CUSTOM_PLAN_RATES.usd.perAccount, "USD")}/account`
                  }/mo`,
                  value: customAccounts,
                  min: CUSTOM_PLAN_BOUNDS.accounts.min,
                  max: CUSTOM_PLAN_BOUNDS.accounts.max,
                  onChange: setCustomAccounts,
                },
                {
                  id: "custom-envelopes",
                  label: "Envelopes / Category Budgets",
                  hint: `${CUSTOM_PLAN_BOUNDS.envelopes.min}–${CUSTOM_PLAN_BOUNDS.envelopes.max} envelopes · ${
                    currency === "TZS"
                      ? `${formatMoneyAmount(CUSTOM_PLAN_RATES.tzs.perEnvelope, "TZS")}/envelope`
                      : `${formatMoneyAmount(CUSTOM_PLAN_RATES.usd.perEnvelope, "USD")}/envelope`
                  }/mo`,
                  value: customEnvelopes,
                  min: CUSTOM_PLAN_BOUNDS.envelopes.min,
                  max: CUSTOM_PLAN_BOUNDS.envelopes.max,
                  onChange: setCustomEnvelopes,
                },
              ] as const
            ).map((field) => (
              <div key={field.id} className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <Label htmlFor={field.id} className="text-sm font-semibold">
                      {field.label}
                    </Label>
                    <p className="text-[11px] text-muted-foreground">{field.hint}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="h-8 w-8"
                      aria-label={`Decrease ${field.label}`}
                      onClick={() => field.onChange(clamp(field.value - 1, field.min, field.max))}
                    >
                      <Minus className="h-3.5 w-3.5" />
                    </Button>
                    <Input
                      id={field.id}
                      type="number"
                      min={field.min}
                      max={field.max}
                      value={field.value}
                      onChange={(e) =>
                        field.onChange(clamp(Number(e.target.value), field.min, field.max))
                      }
                      className="h-8 w-16 text-center tabular-nums px-1"
                    />
                    <Button
                      type="button"
                      size="icon"
                      variant="outline"
                      className="h-8 w-8"
                      aria-label={`Increase ${field.label}`}
                      onClick={() => field.onChange(clamp(field.value + 1, field.min, field.max))}
                    >
                      <Plus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <input
                  type="range"
                  aria-label={`${field.label} slider`}
                  min={field.min}
                  max={field.max}
                  value={field.value}
                  onChange={(e) => field.onChange(Number(e.target.value))}
                  className="w-full accent-primary cursor-pointer"
                />
              </div>
            ))}
          </div>

          {/* Live Quote Breakdown */}
          <div className="lg:col-span-5 rounded-xl border border-border bg-secondary/45 p-5 space-y-4">
            <div className="space-y-1">
              <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Estimated Custom Fee
              </p>
              <div className="flex items-baseline gap-1.5 tabular-nums">
                <span className="text-3xl font-bold tracking-tight">
                  {formatMoneyAmount(customPriceTotal, currency)}
                </span>
                <span className="text-sm text-muted-foreground">
                  {interval === "annual" ? "/ year" : "/ month"}
                </span>
              </div>
              <p className="text-xs text-muted-foreground">
                {interval === "annual"
                  ? `${customMonthlyEq} · 2 months free annually`
                  : "Billed monthly · Cancel anytime"}
              </p>
            </div>

            <div className="space-y-2 border-t border-border/80 pt-3 text-xs tabular-nums">
              <div className="flex justify-between text-muted-foreground">
                <span>Platform base fee</span>
                <span>
                  {formatMoneyAmount(
                    currency === "TZS" ? customQuote.baseTzs : customQuote.baseUsd,
                    currency
                  )}
                  /mo
                </span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>
                  {customQuote.members} {customQuote.members === 1 ? "user" : "users"}
                </span>
                <span>
                  {formatMoneyAmount(
                    currency === "TZS" ? customQuote.membersTzs : customQuote.membersUsd,
                    currency
                  )}
                  /mo
                </span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>
                  {customQuote.accounts} {customQuote.accounts === 1 ? "account" : "accounts"}
                </span>
                <span>
                  {formatMoneyAmount(
                    currency === "TZS" ? customQuote.accountsTzs : customQuote.accountsUsd,
                    currency
                  )}
                  /mo
                </span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>
                  {customQuote.envelopes} {customQuote.envelopes === 1 ? "envelope" : "envelopes"}
                </span>
                <span>
                  {formatMoneyAmount(
                    currency === "TZS" ? customQuote.envelopesTzs : customQuote.envelopesUsd,
                    currency
                  )}
                  /mo
                </span>
              </div>
              {interval === "annual" ? (
                <div className="flex justify-between font-medium text-foreground border-t border-border/60 pt-2">
                  <span>Annual total (10 × monthly)</span>
                  <span>{formatMoneyAmount(customPriceTotal, currency)}/yr</span>
                </div>
              ) : null}
            </div>

            {customQuote.suggestedFixedPlanCode ? (
              <p className="rounded-lg border border-primary/25 bg-accent/50 px-3 py-2 text-[11px] text-foreground">
                Tip:{" "}
                <strong>
                  {FIXED_PLAN_LABELS[customQuote.suggestedFixedPlanCode] ??
                    customQuote.suggestedFixedPlanCode}
                </strong>{" "}
                already covers this capacity for less as a bundled plan.
              </p>
            ) : null}

            {mode === "public" ? (
              <Button asChild className="w-full">
                <Link
                  href={`/register?plan=custom&users=${customQuote.members}&accounts=${customQuote.accounts}&envelopes=${customQuote.envelopes}`}
                >
                  Start 14-Day Free Trial (Custom)
                </Link>
              </Button>
            ) : (
              <Button
                type="button"
                className="w-full"
                disabled={busyPlanCode === "custom"}
                onClick={() =>
                  onSelectPlan?.(customPlan, interval, currency, {
                    members: customQuote.members,
                    accounts: customQuote.accounts,
                    envelopes: customQuote.envelopes,
                  })
                }
              >
                {busyPlanCode === "custom"
                  ? "Processing..."
                  : `Request Custom Plan (${formatMoneyAmount(customPriceTotal, currency)}${
                      interval === "annual" ? "/yr" : "/mo"
                    })`}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Per-Household Licensing Notice */}
      <div className="flex items-start gap-2.5 rounded-xl border border-border bg-secondary/40 px-4 py-3 text-xs text-muted-foreground max-w-4xl mx-auto">
        <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
        <p>
          <strong className="text-foreground">One license per household workspace.</strong> Invited
          members share your household&apos;s subscription strictly inside that household. If any
          invited member or subscriber creates a separate household, that new household requires
          its own independent subscription license.
        </p>
      </div>
    </div>
  );
}
