# HearthLedger — Household Budget & Financial Management System

**HearthLedger** is a production-ready, mobile-first household financial management platform built on a **strict double-entry PostgreSQL ledger**, physical cash envelope budgeting, cash custody tracking, multi-currency accounts (with crypto segregation), scheduled sinking funds, and non-bypassable dual-approval savings.

## Core Modules

- **Accounts & Currencies (`/accounts`)**: Bank accounts, physical cash, Monthly Cash Pool, crypto wallets (BTC/ETH/USDT strictly segregated from fiat), manual FX rate history, income recording, and FX conversions with explicit fees.
- **Envelopes & Monthly Cash Pool (`/envelopes`, `/envelopes/[id]`)**: Monthly spending, accumulation (scheduled sinking funds), and flexible envelopes with custom icons, colors, priorities, rollover previews, early salary allocation confirmation, and automatic next payment cycles.
- **Cash Custody & Accountability (`/custody`)**: Spending missions (cash advances tracked separately from expenses), unspent cash returns to envelope or pool, peer-to-peer cash transfers requiring recipient confirmation, wrong-envelope reimbursements (zero duplicate spending), and daily cash reconciliation with formal discrepancy adjustments.
- **Savings & Dual Approvals (`/savings`)**: Protected household savings goals with mandatory non-self approval (even administrators cannot bypass dual approval) and strictly separated approval vs execution states.
- **Expenses & Receipts (`/expenses`)**: Fast mobile-first entry (direct, mission-backed, or account-backed) with wrong-envelope warnings, merchant tracking, Supabase Storage receipt attachments, and IndexedDB offline **Pending Sync** queueing.
- **Money Requests (`/requests`)**: Member-to-member request lifecycle (`requested` → `approved` → `sent` → `confirm_received` → `completed`).
- **Analytics Dashboard (`/dashboard`)**: Recharts visualizations, consolidated base-currency totals, original currency preservation, upcoming scheduled payments, member custody summary, and pending actions centre.
- **Ledger Timeline & Audit Log (`/timeline`)**: Filterable append-only financial history with formal offsetting reversals and immutable audit logs.
- **Reports & Exports (`/reports`)**: 12 live DB-backed reports downloadable as CSV (RFC-4180 + formula-injection safe), Excel (`.xlsx`), and PDF.
- **Notifications & Reminders (`/notifications`)**: Real event-driven inbox, Web Push opt-in, and `CRON_SECRET`-protected daily reminder endpoint (`/api/cron/reminders`).
- **Settings & Security (`/settings`)**: Household rules, member role management, tokenized invite codes, scrypt server-verified App PIN lock, and real WebAuthn/Passkey biometric unlock.

## Quick Start (Local)

```bash
npm install
cp .env.example .env.local
# Fill in NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY
# Apply supabase/migrations/0001..0005 to your Supabase PostgreSQL project
npm run dev
```

## Verification

```bash
npx vitest run      # Real PostgreSQL (PGlite) integration tests for Scenarios 1–10 + security tests
npx tsc --noEmit    # Strict TypeScript check
npm run lint        # ESLint verification
npm run build       # Production Next.js build
```

## Documentation

- [Architecture Specification](docs/ARCHITECTURE.md)
- [Database Schema & RPC Reference](docs/DATABASE.md)
- [Deployment Guide](docs/DEPLOYMENT.md)
- [Backup & Reconciliation Guide](docs/BACKUPS.md)
- [Household User Guide](docs/USER_GUIDE.md)
- [Development Checklist](docs/CHECKLIST.md)
