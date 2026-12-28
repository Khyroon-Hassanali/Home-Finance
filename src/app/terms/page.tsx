import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function TermsPage() {
  return (
    <div className="min-h-screen bg-background">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex h-16 max-w-4xl items-center justify-between px-4 sm:px-6">
          <Link href="/?home=1" className="flex items-center gap-2 font-bold text-sm">
            <ShieldCheck className="h-5 w-5 text-primary" />
            HearthLedger
          </Link>
          <Button asChild variant="ghost" size="sm">
            <Link href="/?home=1">
              <ArrowLeft className="h-4 w-4" />
              Back
            </Link>
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 sm:px-6 py-12 space-y-6 text-sm leading-relaxed text-foreground/90">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight">Terms of Service</h1>
          <p className="text-xs text-muted-foreground">Effective date: December 2026</p>
        </div>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">1. Nature of the Service</h2>
          <p>
            HearthLedger is a household budgeting, cash envelope tracking, and financial
            record-keeping software-as-a-service (SaaS) platform.{" "}
            <strong>
              HearthLedger is NOT a bank, licensed financial institution, payment processor, e-money
              issuer, custodian, investment advisor, or money transmitter.
            </strong>{" "}
            All balances, envelopes, transactions, exchange rates, and approvals are user-entered
            accounting records.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">2. Accounts &amp; Household Workspaces</h2>
          <p>
            You are responsible for maintaining the confidentiality of your sign-in credentials
            (email/password, Google/Gmail OAuth, or Microsoft/Outlook OAuth) and App PIN. Household
            owners manage member roles and permissions inside their isolated workspace.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">3. 14-Day Free Trial &amp; Subscriptions</h2>
          <p>
            Every newly created household receives a 14-day free trial of Household Pro without
            requiring a credit card. After the trial expires, your household transitions to
            read-only access (your historical data remains viewable and exportable) until an active
            subscription plan is selected.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">4. Acceptable Use &amp; Data Integrity</h2>
          <p>
            You agree not to attempt to bypass Row Level Security, access other households&apos;
            records, abuse API endpoints, or upload unlawful content as receipt attachments.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">5. Disclaimer &amp; Limitation of Liability</h2>
          <p>
            HearthLedger does not provide financial, tax, or legal advice. Always verify critical
            financial figures independently with your bank or licensed advisor. The service is
            provided &ldquo;as is&rdquo; without warranties of uninterrupted availability.
          </p>
        </section>
      </main>
    </div>
  );
}
