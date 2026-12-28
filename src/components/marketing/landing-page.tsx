import Link from "next/link";
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Coins,
  HandCoins,
  Lock,
  Palette,
  PiggyBank,
  ShieldCheck,
  Sparkles,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { PricingGrid } from "./pricing-grid";
import type { SubscriptionPlan } from "@/lib/saas/plans";

interface LandingPageProps {
  plans: SubscriptionPlan[];
}

const DIFFERENTIATORS = [
  {
    icon: Wallet,
    title: "Physical Cash Envelopes",
    description:
      "Manage a Monthly Cash Pool, spending envelopes, and scheduled sinking funds with rollover rules and shortfall alerts.",
  },
  {
    icon: HandCoins,
    title: "Cash Custody & Spending Missions",
    description:
      "Hand cash to a household member without marking it spent until real purchases are logged. Track unspent cash and returns.",
  },
  {
    icon: ArrowLeftRight,
    title: "Wrong-Envelope Reimbursements",
    description:
      "Bought transport using Groceries cash? HearthLedger tracks the reimbursement obligation cleanly with zero double-counted spending.",
  },
  {
    icon: PiggyBank,
    title: "Dual-Approval Shared Savings",
    description:
      "Shared savings withdrawals require independent approval — even administrators cannot approve their own withdrawal request.",
  },
  {
    icon: Coins,
    title: "Multi-Currency + Segregated Crypto",
    description:
      "Track TZS, USD, EUR, GBP, KES, UGX, and ZAR with recorded FX rates, plus BTC, ETH, and USDT completely separate from fiat.",
  },
  {
    icon: Palette,
    title: "Personalized Themes & PWA",
    description:
      "Install on Android, iPhone, or desktop. Choose from 8 curated color schemes, light/dark modes, corner styles, and layout density.",
  },
];

const FAQS = [
  {
    q: "How does the 14-day free trial work?",
    a: "Sign up with email, Google, or Microsoft. During setup, check the modules you want — cash envelopes, category budgets, or both — and unlock Household Pro free for 14 days with no credit card required.",
  },
  {
    q: "Can other households see my financial records?",
    a: "No. Every single table in PostgreSQL enforces Row Level Security scoped strictly by household_id. Your accounts, envelopes, receipts, and savings are mathematically isolated.",
  },
  {
    q: "Does HearthLedger hold or move real money?",
    a: "No. HearthLedger is a household budgeting, accounting, and financial record-keeping tool — not a bank, custodian, or money transmitter. You stay in complete control of your money.",
  },
  {
    q: "Can I pay using Mobile Money (M-Pesa / Tigo Pesa / Airtel Money)?",
    a: "Yes — pick TZS on the billing page to submit a Mobile Money or bank transfer upgrade request, or pay globally by card via Stripe once enabled.",
  },
  {
    q: "What happens when my 14-day trial ends?",
    a: "You never lose your financial data. You can still view and export your history, and simply upgrade in Billing whenever you are ready to resume adding transactions and inviting members.",
  },
];

export function LandingPage({ plans }: LandingPageProps) {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-border/70 bg-card/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-sm">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div className="leading-tight">
              <p className="text-sm font-bold tracking-tight">HearthLedger</p>
              <p className="text-[11px] text-muted-foreground hidden sm:block">Household Finance OS</p>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-muted-foreground">
            <a href="#features" className="hover:text-foreground transition-colors">Features</a>
            <a href="#security" className="hover:text-foreground transition-colors">Security</a>
            <Link href="/pricing" className="hover:text-foreground transition-colors">Pricing</Link>
            <a href="#faq" className="hover:text-foreground transition-colors">FAQ</a>
          </nav>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/register">Start Free Trial</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-border/60">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 py-16 sm:py-24 text-center space-y-8">
            <div className="inline-flex items-center gap-2 rounded-full border border-primary/25 bg-accent/60 px-4 py-1.5 text-xs font-medium text-accent-foreground">
              <Sparkles className="h-3.5 w-3.5 text-primary" />
              14-Day Free Trial · Envelopes, Budgets, or Both
            </div>

            <div className="space-y-4 max-w-4xl mx-auto">
              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold tracking-tight text-foreground leading-[1.1]">
                Household finance built around{" "}
                <span className="text-primary">your style, shared trust,</span>{" "}
                and multi-currency life.
              </h1>
              <p className="text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto">
                Choose only the modules you need during setup — physical cash envelopes, digital
                category budgets, cash custody missions, wrong-envelope reimbursements,
                dual-approval savings, and multi-currency tracking.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
              <Button asChild size="lg" className="w-full sm:w-auto px-8 h-12 text-base">
                <Link href="/register">
                  Start 14-Day Free Trial
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg" className="w-full sm:w-auto px-8 h-12 text-base">
                <Link href="/login">Sign in to Household</Link>
              </Button>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-xs text-muted-foreground pt-2">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-success" /> No credit card required
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-success" /> Private RLS household isolation
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-success" /> Installable mobile PWA
              </span>
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-success" /> Cancel anytime
              </span>
            </div>
          </div>
        </section>

        {/* Differentiators */}
        <section id="features" className="mx-auto max-w-7xl px-4 sm:px-6 py-16 sm:py-20 space-y-12">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <Badge variant="secondary">Why HearthLedger</Badge>
            <h2 className="text-3xl font-bold tracking-tight">
              Engineered like a ledger, not a spreadsheet
            </h2>
            <p className="text-muted-foreground">
              Every withdrawal, transfer, custody handoff, reimbursement, and savings approval is
              recorded as an immutable double-entry transaction.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {DIFFERENTIATORS.map(({ icon: Icon, title, description }) => (
              <Card key={title} className="hover:shadow-md transition-shadow">
                <CardHeader className="space-y-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent text-accent-foreground">
                    <Icon className="h-5 w-5" />
                  </div>
                  <CardTitle className="text-lg">{title}</CardTitle>
                  <CardDescription className="text-sm leading-relaxed">
                    {description}
                  </CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>

        {/* Security Callout */}
        <section id="security" className="border-y border-border/60 bg-secondary/40">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 py-14 sm:py-16 grid grid-cols-1 lg:grid-cols-2 gap-8 items-center">
            <div className="space-y-4">
              <Badge variant="outline" className="border-primary/30 text-primary bg-card">
                Security-First Architecture
              </Badge>
              <h2 className="text-3xl font-bold tracking-tight">
                Your household data belongs only to your household
              </h2>
              <p className="text-muted-foreground leading-relaxed">
                Built on PostgreSQL with strict Row Level Security on every table, private receipt
                storage buckets, server-verified scrypt PIN lock, and real WebAuthn biometric
                passkeys. Even inside the same household, shared savings withdrawals enforce
                non-bypassable dual approval.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                { label: "Database Isolation", detail: "PostgreSQL RLS across all tables scoped by household_id." },
                { label: "Immutable Ledger", detail: "Append-only transactions; corrections require formal reversals." },
                { label: "App Lock & Passkeys", detail: "Salted scrypt PIN + native WebAuthn biometric unlock." },
                { label: "Duplicate Protection", detail: "Atomic transactions with idempotency keys & row locking." },
              ].map((item) => (
                <Card key={item.label}>
                  <CardContent className="p-4 space-y-1">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <Lock className="h-4 w-4 text-primary" />
                      {item.label}
                    </div>
                    <p className="text-xs text-muted-foreground">{item.detail}</p>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>

        {/* Pricing */}
        <section id="pricing" className="mx-auto max-w-7xl px-4 sm:px-6 py-16 sm:py-20 space-y-12">
          <div className="text-center max-w-2xl mx-auto space-y-3">
            <Badge variant="secondary">Simple, Transparent Pricing</Badge>
            <h2 className="text-3xl font-bold tracking-tight">
              Start free for 14 days, then pick what fits your household
            </h2>
            <p className="text-muted-foreground">
              Switch between USD and TZS pricing or save 17% with annual billing. Every plan starts
              with a full 14-day trial.
            </p>
          </div>

          <PricingGrid plans={plans} mode="public" />
        </section>

        {/* FAQ */}
        <section id="faq" className="border-t border-border/60 bg-secondary/30">
          <div className="mx-auto max-w-4xl px-4 sm:px-6 py-16 sm:py-20 space-y-8">
            <h2 className="text-3xl font-bold tracking-tight text-center">
              Frequently Asked Questions
            </h2>
            <div className="space-y-4">
              {FAQS.map((item) => (
                <Card key={item.q}>
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base">{item.q}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm text-muted-foreground leading-relaxed">
                    {item.a}
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-border bg-card">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-primary" />
            <span className="font-semibold text-foreground">HearthLedger</span>
            <span>· Record-keeping &amp; budgeting software (not a bank or money transmitter).</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/pricing" className="hover:text-foreground">Pricing</Link>
            <Link href="/terms" className="hover:text-foreground">Terms</Link>
            <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
            <Link href="/login" className="hover:text-foreground">Sign in</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
