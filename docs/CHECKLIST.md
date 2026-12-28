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
- [x] Envelope CRUD (Monthly, Accumulation, Flexible) with custom icons, colors, and priorities
- [x] Scheduled Funding toggle, interval rules, expected balance & shortfall warnings, auto-next payment cycle (`0005_rpc_enhancements.sql`)
- [x] Monthly Cash Pool allocation workflow & early allocation confirmation
- [x] Period close & rollover automation with preview (`/envelopes`, `/envelopes/[id]`)

## Phase 6 — Cash Custody & Reconciliation (Checkpoint 2)
- [x] Spending Missions (cash advances from envelopes, NOT expenses)
- [x] Cash returns to envelope or Monthly Cash Pool
- [x] Cash transfers between household members with receipt confirmation
- [x] Wrong-envelope spending & reimbursement lifecycle (`settle` & `cancel`)
- [x] Daily cash reconciliation & discrepancy tracking with formal ledger adjustments (`/custody`)

## Phase 7 — Savings & Approvals (Checkpoint 2)
- [x] Savings accounts & goals (local, FX, physical cash)
- [x] Contributions (manual & pool/bank)
- [x] Dual approval withdrawal requests (zero admin bypass, configurable quorum in `0005`)
- [x] Separate approval vs execution workflow with audit trail (`/savings`)

## Phase 8 — Expenses & Money Requests (Checkpoint 2)
- [x] Fast mobile expense entry form & merchant tracking (`/expenses`)
- [x] Receipt upload to Supabase Storage (OCR-ready metadata)
- [x] Money requests between household members with confirmation flow (`/requests`)
- [x] Full 10-scenario automated financial test suite (`tests/finance/scenarios-full.test.ts`, 19/19 passed)
- [x] Tokenized household invitation acceptance (`/onboarding` invite tab + `rpc_accept_invitation`)

## Phase 9 — Dashboard & Reports (Checkpoint 3)
- [x] Full dashboard overview with Recharts analytics, upcoming payments, accountability & member custody (`/dashboard`)
- [x] Transaction Timeline & immutable Audit Log with multi-filtering & formal reversals (`/timeline`)
- [x] 12 live DB-backed financial reports + CSV (formula-safe) / Excel (`exceljs`) / PDF (`jspdf`) exports (`/reports`, `/api/exports/[report]`)

## Phase 10 — Notifications, Security & PWA (Checkpoint 3)
- [x] In-app Notification Centre & configurable preferences (`/notifications`)
- [x] Web Push subscription endpoint (`/api/push/subscribe`) & `CRON_SECRET`-protected reminders (`/api/cron/reminders`)
- [x] Real server-verified scrypt App PIN lock (`/api/auth/pin`) & WebAuthn/Passkey biometric unlock (`/api/auth/webauthn/*`)
- [x] PWA manifest, vector icons, service worker (`public/sw.js`) & IndexedDB offline expense Pending-Sync queue
- [x] Comprehensive Settings module (Household, Members/Invites, Security, Appearance) (`/settings`)

## Phase 11 — Testing & Security Verification (Checkpoint 3)
- [x] End-to-end automated verification of all 10 scenarios + security tests (`npx vitest run`: 23/23 passed)
- [x] Security patch: upgraded Next.js to patched `15.5.9` (CVE-2025-66478)
- [x] Static secret isolation test, `tsc --noEmit` (0 errors), `npm run lint` (0 errors/warnings), `npm run build` (26/26 routes, exit 0)

## Phase 12 — Deployment Readiness (Checkpoint 3)
- [x] `vercel.json` daily cron config & `.env.example`
- [x] `README.md`, `docs/DEPLOYMENT.md`, `docs/BACKUPS.md`, `docs/USER_GUIDE.md`
- [x] Connect live Supabase project `home-finance` (`fuwqiasfvutiuxnmdsbu`, PostgreSQL 17, `eu-west-1`)
- [x] Apply migrations `0001`–`0007` (hardening, `receipts` Storage RLS, revoked `anon`/`PUBLIC` RPC execute, `(select auth.uid())` RLS initplan optimization)
- [x] Write gitignored `.env.local` with Supabase project URL & publishable key
- [ ] Push GitHub repo, add `SUPABASE_SERVICE_ROLE_KEY` / `CRON_SECRET` / VAPID keys & deploy to Vercel (user action)
