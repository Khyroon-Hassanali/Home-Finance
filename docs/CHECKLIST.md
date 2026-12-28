# HearthLedger — Project Development Checklist

Status legend: `[x]` completed & verified, `[/]` in progress, `[ ]` pending, `[!]` blocked.

## Phase 1 — Architecture & Planning
- [x] Review workspace and local CLI environment
- [x] Architecture proposal (`docs/ARCHITECTURE.md`)
- [x] Database schema design (`docs/DATABASE.md`)
- [x] Financial ledger rules & non-bypassable invariants
- [x] User permission model (`owner`, `approver`, `member`, `viewer`)
- [x] Initialize Git repository, `.gitignore`, `.env.example`

## Phase 2 — Project Foundation
- [x] Next.js 15 + React 19 + TypeScript + Tailwind CSS v4 setup
- [x] Install dependencies (`@supabase/supabase-js`, `@supabase/ssr`, `decimal.js`, `zod`, `recharts`, Radix UI, `@electric-sql/pglite`, `vitest`, etc.)
- [x] Shared UI component primitives (`src/components/ui/*`)
- [x] Responsive AppShell layout (sidebar, mobile bottom nav, top bar, theme toggle)
- [x] Supabase clients (`client.ts`, `server.ts`, `middleware.ts`) & route protection
- [x] Permission helpers (`src/lib/auth/permissions.ts`)
- [x] Domain money/FX utilities & calculators (`src/lib/finance/*`)

## Phase 3 — Authentication & Database
- [x] Migration `0001_extensions_and_enums.sql`
- [x] Migration `0002_core_schema.sql`
- [x] Migration `0003_rls_and_immutability.sql`
- [x] Migration `0004_ledger_rpc_functions.sql`
- [x] Auth pages (`/login`, `/register`, `/reset-password`, `/auth/callback`)
- [x] Household onboarding (`/onboarding`)

## Phase 4 — Core Financial Engine
- [x] Financial engine service wrapper (`src/lib/finance/engine.ts`)
- [x] Dashboard overview shell connected to real DB queries (`/dashboard`)
- [x] Bank Accounts, Cash Pool, Crypto Wallets, FX Rates & Transfers UI (`/accounts`)
- [x] Health endpoint (`/api/health`)
- [x] PGlite integration tests (`ledger-core.test.ts`, `household-security.test.ts`, `calculators.test.ts`) — 13/13 passed
- [x] Verify `vitest run` (13/13), `tsc --noEmit` (0 errors), `npm run build` (exit 0)

## Phase 5 — Envelope Budgeting (Checkpoint 2)
- [ ] Envelope CRUD (Monthly, Accumulation, Flexible)
- [ ] Scheduled Funding toggle, interval rules, expected balance & shortfall warnings
- [ ] Monthly Cash Pool allocation workflow & early allocation confirmation
- [ ] Period close & rollover automation

## Phase 6 — Cash Custody & Reconciliation (Checkpoint 2)
- [ ] Spending Missions (cash advances from envelopes)
- [ ] Cash returns to envelope or Monthly Cash Pool
- [ ] Cash transfers between household members with receipt confirmation
- [ ] Wrong-envelope spending & reimbursement lifecycle
- [ ] Daily cash reconciliation & discrepancy tracking

## Phase 7 — Savings & Approvals (Checkpoint 2)
- [ ] Savings accounts & goals (local, FX, physical cash)
- [ ] Contributions (manual & pool/bank)
- [ ] Dual approval withdrawal requests (zero admin bypass)
- [ ] Separate approval vs execution workflow

## Phase 8 — Expenses & Money Requests (Checkpoint 2)
- [ ] Fast mobile expense entry form & merchant tracking
- [ ] Receipt upload to Supabase Storage (OCR-ready metadata)
- [ ] Money requests between household members with confirmation flow
- [ ] Full 10-scenario automated financial test suite

## Phase 9 — Dashboard & Reports (Checkpoint 3)
- [ ] Full dashboard overview with Recharts analytics
- [ ] Transaction Timeline & immutable Audit Log with filtering
- [ ] 12 financial reports + CSV / Excel / PDF exports

## Phase 10 — Notifications, Security & PWA (Checkpoint 3)
- [ ] In-app Notification Centre & configurable preferences
- [ ] Web Push notifications & scheduled cron reminders endpoint
- [ ] Real server-verified App PIN lock & WebAuthn/Passkey unlock
- [ ] PWA manifest, icons, service worker & IndexedDB offline pending-sync queue
- [ ] Comprehensive Settings module

## Phase 11 — Testing & Security Verification (Checkpoint 3)
- [ ] End-to-end verification of all 10 scenarios + responsive checks
- [ ] Security audit (RLS, env exposure, input validation, rate limits)

## Phase 12 — Deployment Readiness (Checkpoint 3)
- [ ] GitHub / Vercel deployment guide & `vercel.json`
- [ ] Supabase production setup & backup instructions
- [ ] Final user guide & technical handover docs
