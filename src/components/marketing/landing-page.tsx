import Link from "next/link";
import {
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Coins,
  EyeOff,
  HandCoins,
  Lock,
  PiggyBank,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { VellumLogo } from "@/components/brand/vellum-brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { PricingGrid } from "./pricing-grid";
import type { SubscriptionPlan } from "@/lib/saas/plans";
import type { VisitorSampleFolio } from "@/lib/marketing/visitor-locale";

interface LandingPageProps {
  plans: SubscriptionPlan[];
  sampleFolio?: VisitorSampleFolio;
}

const HIGHLIGHTS = [
  {
    icon: SlidersHorizontal,
    title: "Modular by Design",
    description:
      "Select Cash Envelopes, Category Budgets, or both during setup — enable only the instruments your household requires.",
  },
  {
    icon: EyeOff,
    title: "Private & Shared Side Income",
    description:
      "Record personal side income privately by default, or reveal individual streams inside the shared household view at will.",
  },
  {
    icon: Coins,
    title: "Live Multi-Currency Ledger",
    description:
      "Declare your working currencies in Settings. Every foreign amount carries its live base-currency equivalent directly beneath.",
  },
  {
    icon: HandCoins,
    title: "Cash Custody & Missions",
    description:
      "Trace physical cash issued to family members separately from actual expenditure, including unspent returns and handoffs.",
  },
  {
    icon: ArrowLeftRight,
    title: "Wrong-Envelope Reimbursements",
    description:
      "When cash drawn for one category covers another, Vellum records the reimbursement obligation without double-counting spend.",
  },
  {
    icon: PiggyBank,
    title: "Dual-Approval Shared Savings",
    description:
      "Protected reserves require independent co-approval prior to execution — even administrators cannot approve their own request.",
  },
];

const FAQS = [
  {
    q: "Can we choose between envelopes and budgets?",
    a: "Yes. Initial setup presents independent checkboxes for Cash Envelopes, Category Budgets, Cash Custody, Savings Approvals, Money Requests, Multi-Currency/Crypto, and Daily Reconciliation. Combine them freely and revise anytime in Settings.",
  },
  {
    q: "Are private side incomes genuinely invisible to other family members?",
    a: "Yes. Privacy is enforced inside PostgreSQL using Row Level Security. Entries marked private can be queried, edited, and removed solely by their owner.",
  },
  {
    q: "How are foreign currency exchange rates handled?",
    a: "Declare the currencies your home transacts in under Settings. Vellum retrieves live exchange rates to your base currency and displays the converted figure and rate to two decimal places directly beneath each foreign amount.",
  },
  {
    q: "Does Vellum hold or transmit money?",
    a: "No. Vellum is private record-keeping and stewardship software — not a bank, custodian, or money transmitter. Every figure remains strictly under your household's control.",
  },
  {
    q: "Can an invited household member create their own separate household under my subscription?",
    a: "No. Every household workspace requires its own independent subscription license. Members you invite share your plan strictly within your household — if they create another household, that new workspace begins its own 14-day trial and requires a separate license.",
  },
  {
    q: "How does the 14-day trial begin?",
    a: "Create an account with email and password, or continue with Google or Microsoft. New households receive 14 days of Pro with no payment card required.",
  },
];

export function LandingPage({ plans, sampleFolio }: LandingPageProps) {
  const defaultPricingCcy = sampleFolio?.pricingCurrency ?? "USD";
  const reserveForeign = sampleFolio?.reserve.foreignFormatted ?? "$ 2,450.00";
  const reserveLocal = sampleFolio?.reserve.localEquivalentLine;
  const groceriesSpent = sampleFolio?.groceriesSpent ?? "$ 30.00";
  const custodyRem = sampleFolio?.custodyRemaining ?? "$ 9.00";
  const sideForeign = sampleFolio?.sideIncome.foreignFormatted ?? "€ 420.00";
  const sideLocal = sampleFolio?.sideIncome.localEquivalentLine;
  const localBadge = sampleFolio?.localCurrency ?? "USD";
  return (
    <div className="min-h-screen flex flex-col bg-background">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-border bg-card/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Link href="/" className="hover:opacity-85 transition-opacity">
            <VellumLogo compact />
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-xs font-semibold uppercase tracking-[0.10em] text-muted-foreground">
            <Link href="/features" className="hover:text-foreground transition-colors">
              Features
            </Link>
            <Link href="/demo" className="hover:text-foreground transition-colors">
              Live Demo
            </Link>
            <a href="#security" className="hover:text-foreground transition-colors">
              Security
            </a>
            <Link href="/pricing" className="hover:text-foreground transition-colors">
              Pricing
            </Link>
            <a href="#faq" className="hover:text-foreground transition-colors">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/register">Begin 14-Day Trial</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="border-b border-border">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A4854D]">
                The Private Ledger for Your Home
              </p>

              <h1 className="font-serif text-4xl sm:text-5xl lg:text-[54px] font-normal tracking-tight text-foreground leading-[1.12]">
                Calm stewardship for shared households, cash envelopes, and multi-currency wealth.
              </h1>

              <p className="font-serif text-base sm:text-lg text-muted-foreground leading-relaxed max-w-2xl">
                Reframe household finance from everyday clutter into deliberate order. Choose cash
                envelopes, category budgets, or both — keep side income private or shared — and
                track every balance in its original currency with live conversion beneath.
              </p>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 pt-2">
                <Button asChild size="lg" className="px-7 h-11">
                  <Link href="/register">
                    Start 14-Day Trial
                    <ArrowRight className="h-4 w-4" />
                  </Link>
                </Button>
                <Button asChild variant="outline" size="lg" className="px-7 h-11">
                  <Link href="/demo">Try Live Demo</Link>
                </Button>
                <Button asChild variant="ghost" size="lg" className="px-5 h-11">
                  <Link href="/features">Explore Features</Link>
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-muted-foreground pt-2">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#A4854D]" /> No card required
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#A4854D]" /> Database-isolated households
                </span>
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#A4854D]" /> Installable mobile PWA
                </span>
              </div>
            </div>

            {/* Editorial Private Study Preview Card */}
            <div className="lg:col-span-5">
              <div className="rounded-lg border border-border bg-card shadow-sm overflow-hidden">
                <div className="flex items-center justify-between border-b border-border bg-secondary/60 px-5 py-3">
                  <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">
                    Sample Study Folio
                  </span>
                  <span className="text-[11px] text-[#A4854D] font-medium">All obligations covered</span>
                </div>
                <div className="p-5 space-y-5">
                  <div className="flex items-baseline justify-between border-b border-border pb-4">
                    <div>
                      <p className="text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
                        Foreign Reserve Account
                      </p>
                      <p className="text-2xl font-semibold tabular-nums text-foreground mt-0.5">
                        {reserveForeign}
                      </p>
                      {reserveLocal ? (
                        <p className="font-handwriting text-[11px] text-muted-foreground tabular-nums mt-0.5">
                          {reserveLocal}
                        </p>
                      ) : null}
                    </div>
                    <Wallet className="h-5 w-5 text-[#A4854D]" />
                  </div>

                  <div className="space-y-3 text-sm">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-medium text-foreground">Groceries Cash Mission</p>
                        <p className="text-xs text-muted-foreground">
                          {custodyRem} remaining in custody ({localBadge})
                        </p>
                      </div>
                      <span className="tabular-nums font-medium">{groceriesSpent}</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-border/70 pt-3">
                      <div>
                        <p className="font-medium text-foreground">Advisory Side Income</p>
                        <p className="text-xs text-muted-foreground">Private — owner only</p>
                      </div>
                      <div className="text-right">
                        <p className="tabular-nums font-medium">{sideForeign}</p>
                        {sideLocal ? (
                          <p className="font-handwriting text-[11px] text-muted-foreground tabular-nums">
                            {sideLocal}
                          </p>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex items-center justify-between border-t border-border/70 pt-3">
                      <div>
                        <p className="font-medium text-foreground">Family Reserve Withdrawal</p>
                        <p className="text-xs text-muted-foreground">Awaiting 2nd approval</p>
                      </div>
                      <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#A4854D]">
                        Pending
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Overview of Core Capabilities */}
        <section id="features" className="mx-auto max-w-7xl px-4 sm:px-6 py-16 sm:py-20 space-y-12">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-border pb-6">
            <div className="space-y-2 max-w-2xl">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#A4854D]">
                Capabilities
              </p>
              <h2 className="font-serif text-3xl font-normal tracking-tight">
                Clarity over clutter. Order without effort.
              </h2>
            </div>
            <Button asChild variant="outline" size="sm">
              <Link href="/features">
                View Complete Feature Guide
                <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {HIGHLIGHTS.map(({ icon: Icon, title, description }) => (
              <Card key={title} className="bg-card border-border hover:border-[#A4854D]/60 transition-colors">
                <CardHeader className="space-y-3">
                  <Icon className="h-5 w-5 text-[#A4854D]" />
                  <CardTitle className="text-base font-semibold tracking-tight">{title}</CardTitle>
                  <CardDescription className="text-sm leading-relaxed font-serif">
                    {description}
                  </CardDescription>
                </CardHeader>
              </Card>
            ))}
          </div>
        </section>

        {/* Security Section */}
        <section id="security" className="border-y border-border bg-secondary/50">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 py-16 grid grid-cols-1 lg:grid-cols-2 gap-10 items-center">
            <div className="space-y-4">
              <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#A4854D]">
                Architecture &amp; Discretion
              </p>
              <h2 className="font-serif text-3xl font-normal tracking-tight">
                Every household resides in its own sealed ledger.
              </h2>
              <p className="font-serif text-muted-foreground leading-relaxed">
                PostgreSQL Row Level Security governs all accounts, envelopes, receipts, and
                private side incomes. Completed ledger entries are append-only — adjustments are
                posted strictly through balanced reversals.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {[
                { label: "Row Level Isolation", detail: "Strict household_id boundaries enforced at database level." },
                { label: "Immutable Double-Entry", detail: "No silent edits or deleted financial history." },
                { label: "scrypt PIN & Passkeys", detail: "Real WebAuthn biometrics and server-hashed PIN lock." },
                { label: "Private Side Income", detail: "Unshared entries are hidden even from household owners." },
              ].map((item) => (
                <Card key={item.label} className="bg-card">
                  <CardContent className="p-4 space-y-1">
                    <div className="flex items-center gap-2 text-sm font-semibold">
                      <Lock className="h-4 w-4 text-[#A4854D]" />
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
          <div className="text-center max-w-2xl mx-auto space-y-2.5">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#A4854D]">
              Membership Plans
            </p>
            <h2 className="font-serif text-3xl font-normal tracking-tight">
              Composed pricing for homes of every scale
            </h2>
            <p className="text-sm text-muted-foreground">
              Choose Starter, Pro, Family, or build a Custom plan. Every household workspace
              requires its own independent license and opens with a 14-day Pro trial — switch
              between USD and TZS, or save 17% on annual billing.
            </p>
          </div>

          <PricingGrid plans={plans} mode="public" defaultCurrency={defaultPricingCcy} />
        </section>

        {/* FAQ */}
        <section id="faq" className="border-t border-border bg-secondary/40">
          <div className="mx-auto max-w-4xl px-4 sm:px-6 py-16 space-y-8">
            <h2 className="font-serif text-3xl font-normal tracking-tight text-center">
              Questions &amp; Answers
            </h2>
            <div className="space-y-4">
              {FAQS.map((item) => (
                <Card key={item.q} className="bg-card">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-base font-semibold">{item.q}</CardTitle>
                  </CardHeader>
                  <CardContent className="text-sm font-serif text-muted-foreground leading-relaxed">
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
          <div className="flex items-center gap-3">
            <VellumLogo compact />
            <span className="hidden sm:inline text-border">|</span>
            <span>Private budgeting software — not a bank or money transmitter.</span>
          </div>
          <div className="flex items-center gap-5">
            <Link href="/features" className="hover:text-foreground">Features</Link>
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
