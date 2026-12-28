"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import {
  formatPlanPrice,
  type BillingInterval,
  type SubscriptionPlan,
} from "@/lib/saas/plans";

interface PricingGridProps {
  plans: SubscriptionPlan[];
  mode?: "public" | "billing";
  currentPlanCode?: string;
  currentStatus?: string;
  defaultCurrency?: "USD" | "TZS";
  onSelectPlan?: (plan: SubscriptionPlan, interval: BillingInterval, currency: "USD" | "TZS") => void;
  busyPlanCode?: string | null;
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

      {/* Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {plans.map((plan) => {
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
                    <p className="text-muted-foreground">Members</p>
                  </div>
                  <div>
                    <p className="font-bold text-foreground">
                      {plan.max_accounts >= 999 ? "∞" : plan.max_accounts}
                    </p>
                    <p className="text-muted-foreground">Accounts</p>
                  </div>
                  <div>
                    <p className="font-bold text-foreground">
                      {plan.max_envelopes >= 999 ? "∞" : plan.max_envelopes}
                    </p>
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
    </div>
  );
}
