import Link from "next/link";
import { Sparkles } from "lucide-react";
import { VellumLogo } from "@/components/brand/vellum-brand";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { PricingGrid } from "@/components/marketing/pricing-grid";
import { getVisitorLocaleData } from "@/lib/marketing/visitor-locale";
import { createServerSupabaseClient, isServerSupabaseConfigured } from "@/lib/supabase/server";
import { DEFAULT_PLANS, normalizePlanRow, type SubscriptionPlan } from "@/lib/saas/plans";

export default async function PricingPage() {
  let plans: SubscriptionPlan[] = DEFAULT_PLANS;

  if (isServerSupabaseConfigured()) {
    const supabase = await createServerSupabaseClient();
    const { data } = await supabase
      .from("subscription_plans")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true });
    if (data && data.length > 0) {
      plans = data.map((row) => normalizePlanRow(row as Record<string, unknown>));
    }
  }

  const visitor = await getVisitorLocaleData();

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-card/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Link href="/?home=1" className="hover:opacity-85 transition-opacity">
            <VellumLogo compact />
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button asChild variant="ghost" size="sm">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/register">Start Free Trial</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 mx-auto max-w-7xl px-4 sm:px-6 py-14 sm:py-20 space-y-12 w-full">
        <div className="text-center max-w-2xl mx-auto space-y-3">
          <Badge variant="outline" className="gap-1 border-primary/30 text-primary bg-accent/50">
            <Sparkles className="h-3 w-3" />
            14-Day Free Trial Included
          </Badge>
          <h1 className="text-4xl font-bold tracking-tight">
            Pricing built for modern households
          </h1>
          <p className="text-muted-foreground">
            Choose Starter, Pro, Family, or build a Custom plan tailored to your exact users,
            accounts, and envelopes. Every household workspace has its own independent subscription
            license and starts with a 14-day free trial.
          </p>
        </div>

        <PricingGrid plans={plans} mode="public" defaultCurrency={visitor.pricingCurrency} />

        <div className="rounded-xl border border-border bg-secondary/40 p-6 text-center space-y-2 max-w-2xl mx-auto">
          <p className="text-sm font-semibold">One subscription license per household</p>
          <p className="text-xs text-muted-foreground">
            Invited members share your household&apos;s subscription strictly inside that household.
            Creating a separate household starts a new independent license — card and local East
            African Mobile Money payments are supported from Billing.
          </p>
        </div>
      </main>

      <footer className="border-t border-border bg-card py-6 px-4 text-center text-xs text-muted-foreground space-x-4">
        <Link href="/?home=1" className="hover:text-foreground">Home</Link>
        <Link href="/terms" className="hover:text-foreground">Terms</Link>
        <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
        <Link href="/login" className="hover:text-foreground">Sign in</Link>
      </footer>
    </div>
  );
}
