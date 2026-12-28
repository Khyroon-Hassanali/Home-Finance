import Link from "next/link";
import { ShieldCheck, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { PricingGrid } from "@/components/marketing/pricing-grid";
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

  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-30 border-b border-border/70 bg-card/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Link href="/?home=1" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <span className="text-sm font-bold tracking-tight">HearthLedger</span>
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
            Pick cash envelopes, category budgets, or both. Try Household Pro free for 14 days with
            zero commitment — switch between USD and TZS, and save 17% on annual billing.
          </p>
        </div>

        <PricingGrid plans={plans} mode="public" />

        <div className="rounded-xl border border-border bg-secondary/40 p-6 text-center space-y-2 max-w-2xl mx-auto">
          <p className="text-sm font-semibold">Need custom pricing for a large family or cooperative?</p>
          <p className="text-xs text-muted-foreground">
            Create an account and send a request directly from your Billing screen — we support card
            billing and local East African Mobile Money activation.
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
