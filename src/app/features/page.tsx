import Link from "next/link";
import {
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  Check,
  Coins,
  EyeOff,
  HandCoins,
  Lock,
  Palette,
  PiggyBank,
  Scale,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { VellumLogo } from "@/components/brand/vellum-brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const FEATURE_SECTIONS = [
  {
    eyebrow: "01 · Planning Style",
    icon: SlidersHorizontal,
    title: "Modular Setup: Envelopes, Budgets, or Both",
    summary:
      "No two households manage money identically. During onboarding — and anytime in Settings — select the exact modules you wish to run via independent checkboxes.",
    bullets: [
      "Cash Envelopes & Monthly Cash Pool for withdrawn salary cash",
      "Category Budgets & Scheduled Sinking Funds (rent, school fees, insurance)",
      "Quick presets for Cash Envelopes, Digital Budgets, or Full Suite",
      "Sidebar and dashboard adapt automatically to your chosen modules",
    ],
  },
  {
    eyebrow: "02 · Discreet Earnings",
    icon: EyeOff,
    title: "Side Income with Owner-Controlled Privacy",
    summary:
      "Each member may record personal side income streams — consulting, rentals, dividends, or freelance engagements — and decide individually whether to share each entry.",
    bullets: [
      "Private by default — invisible to every other household member",
      "Enforced inside PostgreSQL Row Level Security, not merely the UI",
      "One-click toggle to reveal or conceal any entry in Household Income",
      "Supports any declared household currency with live base conversion",
    ],
  },
  {
    eyebrow: "03 · Global Households",
    icon: Coins,
    title: "Declared Foreign Currencies & Live FX Rates",
    summary:
      "Declare your working currencies in Settings (TZS, USD, EUR, GBP, KES, UGX, ZAR, AED, CAD, AUD, CHF, INR, JPY, CNY, RWF, NGN) while keeping BTC, ETH, and USDT segregated.",
    bullets: [
      "Record income and direct expenses in any declared foreign currency",
      "Live exchange rates retrieved automatically to your base currency",
      "Small italic equivalent & rate shown to two decimal places beneath foreign figures",
      "Fallback to household-saved rates ensures offline reliability",
    ],
  },
  {
    eyebrow: "04 · Physical Cash",
    icon: HandCoins,
    title: "Cash Custody & Spending Missions",
    summary:
      "Issuing cash to a family member is not an expense. Vellum tracks custody separately until actual receipts are recorded and remaining change is returned.",
    bullets: [
      "Tracks amount withdrawn, spent, transferred out, and still held",
      "Peer-to-peer cash handoffs remain pending until recipient confirmation",
      "Returns unused cash back to the original envelope or Monthly Cash Pool",
    ],
  },
  {
    eyebrow: "05 · Accountability",
    icon: ArrowLeftRight,
    title: "Wrong-Envelope Reimbursements",
    summary:
      "When cash taken from Groceries pays for Transport, Vellum records the expense against Transport and tracks the reimbursement obligation back to Groceries automatically.",
    bullets: [
      "Zero double-counted spending across household analytics",
      "Clear pending, awaiting confirmation, completed, and cancelled states",
      "Complete linked transaction audit trail",
    ],
  },
  {
    eyebrow: "06 · Protected Reserves",
    icon: PiggyBank,
    title: "Dual-Approval Shared Savings",
    summary:
      "Keep long-term reserves safe from unilateral withdrawals. Shared savings goals enforce mandatory multi-party approval before any funds move.",
    bullets: [
      "Requesters cannot approve their own withdrawal — even as administrator",
      "Approval and execution are distinct, auditable ledger states",
      "Rejections leave savings balances entirely untouched",
    ],
  },
  {
    eyebrow: "07 · Daily Order",
    icon: Scale,
    title: "Daily Cash Reconciliation & Discrepancies",
    summary:
      "Compare counted physical cash against ledger expectations at a scheduled daily time. Unexplained variances are logged transparently until formally resolved.",
    bullets: [
      "Never silently overwrites missing or excess cash",
      "Owner explanations preserved alongside adjustment transactions",
    ],
  },
  {
    eyebrow: "08 · Reporting & Records",
    icon: BarChart3,
    title: "Immutable Double-Entry Ledger & Exports",
    summary:
      "Every balance movement posts as a balanced debit/credit transaction protected by idempotency keys and append-only database triggers.",
    bullets: [
      "12 analytical reports with CSV, Excel, and PDF export",
      "Filterable ledger timeline and audit log",
      "Formal reversals instead of silent edits or deletions",
    ],
  },
  {
    eyebrow: "09 · Security & Craft",
    icon: Palette,
    title: "Vellum Themes, PIN Lock & WebAuthn Passkeys",
    summary:
      "Anchored in Vellum Paper, Parchment Cream, Deep Walnut, Brushed Brass, and Obsidian Ink — alongside eight additional selectable palettes and real device security.",
    bullets: [
      "Custom color schemes, light/dark modes, corner styles, and density",
      "Server-verified salted scrypt App PIN lock",
      "Native WebAuthn biometric passkey unlock on supported devices",
      "Installable mobile PWA with safe offline expense draft queue",
    ],
  },
];

export default function FeaturesPage() {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <header className="sticky top-0 z-40 border-b border-border bg-card/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6">
          <Link href="/?home=1" className="hover:opacity-85 transition-opacity">
            <VellumLogo compact />
          </Link>
          <div className="flex items-center gap-2">
            <ThemeToggle />
            <Button asChild variant="ghost" size="sm" className="hidden sm:inline-flex">
              <Link href="/pricing">Pricing</Link>
            </Button>
            <Button asChild variant="ghost" size="sm">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/register">Start 14-Day Trial</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        <section className="border-b border-border bg-secondary/40">
          <div className="mx-auto max-w-4xl px-4 sm:px-6 py-16 sm:py-20 text-center space-y-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#A4854D]">
              Complete Feature Guide
            </p>
            <h1 className="font-serif text-4xl sm:text-5xl font-normal tracking-tight">
              Every instrument inside Vellum
            </h1>
            <p className="font-serif text-base sm:text-lg text-muted-foreground max-w-2xl mx-auto">
              Discreet, modular household stewardship engineered on a real double-entry PostgreSQL
              ledger — tailored to cash-heavy, digital, and cross-border homes alike.
            </p>
            <div className="flex justify-center gap-3 pt-2">
              <Button asChild size="lg">
                <Link href="/register">
                  Open Your 14-Day Trial
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link href="/pricing">Compare Plans</Link>
              </Button>
            </div>
          </div>
        </section>

        <section className="mx-auto max-w-7xl px-4 sm:px-6 py-16 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {FEATURE_SECTIONS.map(({ eyebrow, icon: Icon, title, summary, bullets }) => (
            <Card key={title} className="bg-card flex flex-col">
              <CardHeader className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#A4854D]">
                    {eyebrow}
                  </span>
                  <Icon className="h-4 w-4 text-[#A4854D]" />
                </div>
                <CardTitle className="font-serif text-xl font-normal leading-snug">
                  {title}
                </CardTitle>
                <CardDescription className="text-sm leading-relaxed">
                  {summary}
                </CardDescription>
              </CardHeader>
              <CardContent className="pt-0 mt-auto">
                <ul className="space-y-2 border-t border-border pt-4">
                  {bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2 text-xs text-foreground/90">
                      <Check className="h-3.5 w-3.5 text-[#A4854D] shrink-0 mt-0.5" />
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </CardContent>
            </Card>
          ))}
        </section>

        <section className="border-t border-border bg-secondary/40">
          <div className="mx-auto max-w-4xl px-4 sm:px-6 py-14 text-center space-y-4">
            <div className="flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
              <Lock className="h-3.5 w-3.5 text-[#A4854D]" />
              <Wallet className="h-3.5 w-3.5 text-[#A4854D]" />
              Quietly Assured Stewardship
            </div>
            <h2 className="font-serif text-3xl font-normal">
              Ready to bring order to your household ledger?
            </h2>
            <p className="text-sm text-muted-foreground">
              Start free for 14 days. Choose your modules, declare your currencies, and invite your
              household when ready.
            </p>
            <Button asChild size="lg">
              <Link href="/register">Start 14-Day Trial</Link>
            </Button>
          </div>
        </section>
      </main>

      <footer className="border-t border-border bg-card py-6 px-4 text-center text-xs text-muted-foreground space-x-4">
        <Link href="/?home=1" className="hover:text-foreground">Home</Link>
        <Link href="/pricing" className="hover:text-foreground">Pricing</Link>
        <Link href="/terms" className="hover:text-foreground">Terms</Link>
        <Link href="/privacy" className="hover:text-foreground">Privacy</Link>
      </footer>
    </div>
  );
}
