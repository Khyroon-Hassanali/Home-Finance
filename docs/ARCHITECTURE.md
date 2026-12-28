# HearthLedger — System Architecture

## Overview

**HearthLedger** is a production-ready Household Budget & Financial Management System built around a strict **double-entry PostgreSQL ledger**, physical cash envelope budgeting, custody accountability, multi-currency segregation, and mandatory approval workflows.

## Stack

- **Frontend**: Next.js 15 (App Router), React 19, TypeScript, Tailwind CSS v4, Radix UI primitives, Lucide icons, Recharts, React Hook Form + Zod, `next-themes`.
- **Backend**: Next.js Server Actions and Route Handlers (`src/app/api/*`) delegating all financial writes to atomic PostgreSQL `SECURITY DEFINER` RPCs.
- **Database & Auth**: Supabase (PostgreSQL, Auth, Row Level Security, Storage).
- **Precision Math**: `decimal.js` on the client/server domain layer and `numeric(20, 8)` in PostgreSQL (zero floating-point arithmetic for money).
- **Local Verification**: Vitest + `@electric-sql/pglite` (in-process real PostgreSQL WASM engine) executing the exact production migrations verbatim with non-superuser `authenticated` role simulation.

## Double-Entry Ledger Specification

Every balance-moving financial operation creates an immutable `ledger_transactions` header and two or more `ledger_entries` rows where:

$$\sum \text{signed\_amount} = 0 \quad \text{per currency within every transaction}$$

Sign convention (`ledger_accounts` balances):
- **Asset / Expense accounts** (`bank`, `cash_pool`, `envelope`, `custody`, `savings`, `crypto`, `system_expense`, `system_fee`, `system_reimbursement_clearing`, `system_discrepancy`): **debit increases**, **credit decreases**.
- **System contra accounts** (`system_income`, `system_equity`, `system_fx_clearing`): balanced so every journal sums to `0` per currency (`debit = +amount`, `credit = -amount`).

### Key Transaction Patterns

| Operation | Debit (+) | Credit (-) | Notes |
| --- | --- | --- | --- |
| Opening Balance | Financial Account | `system_equity` | Only when `opening_balance > 0` |
| Income / Salary | Financial Account | `system_income` | Preserves original currency |
| Bank → Pool / Account Transfer | Destination Account | Source Account | Never counted as expense |
| FX Conversion | Dest Account (`dest_ccy`), `system_fx_clearing` (`src_ccy`), optional `system_fee` | Source Account (`src_ccy`), `system_fx_clearing` (`dest_ccy`) | Balanced per currency; rate & fee recorded |
| Envelope Allocation | Envelope | Monthly Cash Pool | Requires sufficient pool balance |
| Month-End Rollover | Monthly Cash Pool | Monthly Envelope | Only `monthly` with `return_to_pool` |
| Cash Advance (Spending Mission) | Member Custody (`user, ccy`) | Source Envelope | **NOT an expense** |
| Direct Expense | `system_expense` | Source Account/Envelope | Actual spending |
| Same-Envelope Mission Expense | `system_expense` | Member Custody | Deducts mission remaining cash |
| Wrong-Envelope Mission Expense | (1) `system_expense` (2) `system_reimbursement_clearing` | (1) Member Custody (2) Target Envelope | Opens `reimbursements` obligation back to Source Envelope |
| Reimbursement Settlement | Source Envelope | `system_reimbursement_clearing` | **NOT a second expense** |
| Cash Return | Source Envelope or Cash Pool | Member Custody | Settles mission when remaining = 0 |
| Savings Contribution | Savings Account | Source Account / Pool | Recorded transfer |
| Savings Withdrawal Execution | Destination Account | Savings Account | Only allowed when `status = 'approved'` |
| Reversal | Exact inverse entries | Exact inverse entries | Marks original `reversed` |

## Non-Bypassable Financial & Security Invariants

1. **Zero Silent Mutation**: PostgreSQL `BEFORE UPDATE OR DELETE` triggers block edits/deletes on completed `ledger_transactions`, `ledger_entries`, `approval_records`, `receipt_confirmations`, and `audit_logs`.
2. **Idempotency**: Unique index on `(household_id, idempotency_key)` prevents duplicate writes across retries or offline sync replays.
3. **Deadlock-Safe Concurrency**: `post_double_entry_tx` locks all distinct `ledger_account_id`s in ascending UUID order using `SELECT ... FOR UPDATE`.
4. **No Admin Bypass on Approvals**: `rpc_decide_savings_withdrawal` enforces `approver_user_id <> requester_user_id` and requires all required approvals (`required_approvals`, default 2 for shared savings) even for `owner`.
5. **Confirmation Before Custody Shift**: `cash_transfers` and `money_requests` only move custody balances after the recipient explicitly confirms receipt.
6. **Multi-Currency & Crypto Segregation**: Balances are stored and summed strictly per currency. Crypto assets (`BTC`, `ETH`, `USDT`) are never summed into fiat totals without an explicit recorded conversion rate.
7. **Household Isolation**: Every table has `ENABLE ROW LEVEL SECURITY` with policies scoped to `public.is_household_member(household_id)` / `public.has_household_permission(household_id, permission)`.

## PWA & Offline Pending-Sync Architecture (Phase 10)

- Service worker caches the app shell and static assets for fast mobile launch.
- Offline expense drafts are queued in IndexedDB with a client-generated UUID `idempotency_key` and clearly displayed as **Pending Sync**.
- No transaction is marked completed until accepted and persisted by PostgreSQL.
