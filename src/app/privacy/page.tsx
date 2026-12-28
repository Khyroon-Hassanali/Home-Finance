import Link from "next/link";
import { ArrowLeft, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";

export default function PrivacyPage() {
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
          <h1 className="text-3xl font-bold tracking-tight">Privacy Policy</h1>
          <p className="text-xs text-muted-foreground">Effective date: December 2026</p>
        </div>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">1. Information We Collect</h2>
          <p>
            We store only the information needed to operate your household workspace: account
            profile (name, email, optional avatar from Google or Microsoft OAuth), household records
            you explicitly enter (accounts, envelopes, ledger transactions, receipts), theme
            preferences, and subscription metadata.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">2. Strict Household Isolation</h2>
          <p>
            Every financial record in HearthLedger is isolated inside PostgreSQL using Row Level
            Security (RLS) policies scoped by <code>household_id</code>. Receipt attachments are
            stored in private, household-scoped buckets. Other customers cannot access your data.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">3. Security Controls</h2>
          <p>
            App Lock PINs are salted and hashed with scrypt on the server and never stored in
            plaintext. Optional biometric passkeys use WebAuthn cryptographic verification. We never
            store payment card numbers on our servers.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">4. No Data Selling</h2>
          <p>
            We do not sell, rent, or trade your personal or household financial data to advertisers
            or data brokers.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-lg font-semibold">5. Data Export &amp; Deletion</h2>
          <p>
            You may export your financial reports (CSV, Excel, PDF) at any time from the Reports
            section. To request permanent account or household deletion, contact your workspace
            administrator or submit a support request through Billing.
          </p>
        </section>
      </main>
    </div>
  );
}
