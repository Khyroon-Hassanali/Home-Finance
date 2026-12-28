# HearthLedger — Database Schema Reference

Authoritative SQL migrations live in `supabase/migrations/`:

1. `0001_extensions_and_enums.sql` — `pgcrypto` extension and domain enums.
2. `0002_core_schema.sql` — Normalized tables, foreign keys, `CHECK` constraints, indexes, seeded currencies (`TZS`, `USD`, `EUR`, `GBP`, `KES`, `UGX`, `ZAR`, `BTC`, `ETH`, `USDT`), and guarded Supabase Storage bucket policy for `receipts`.
3. `0003_rls_and_immutability.sql` — Security helper functions (`is_household_member`, `get_household_role`, `has_household_permission`), RLS policies on every table, and append-only immutability triggers.
4. `0004_ledger_rpc_functions.sql` — Internal double-entry posting engine (`post_double_entry_tx`) and all authenticated `SECURITY DEFINER` RPCs.

## Table Groups

### Identity & Household
- `profiles` — Linked to `auth.users(id)`.
- `households` — Base currency, budget period start day, expected salary day, shared savings approval threshold.
- `household_members` — Role (`owner`, `approver`, `member`, `viewer`), status, JSONB permission overrides.
- `household_invitations` — Tokenized invites with expiration and role assignment.
- `user_settings` — Theme, PIN hash metadata (scrypt/PBKDF2), inactivity lock timeout, WebAuthn credentials metadata.

### Currencies & Accounts
- `currencies` — Fiat and crypto definitions with decimal precision and `is_crypto` flag.
- `exchange_rates` — Historical and active FX pairs (`base_currency`, `quote_currency`, `rate`, `source`, `effective_at`).
- `ledger_accounts` — Authoritative account registry holding `cached_balance numeric(20,8)` updated atomically with every `ledger_entries` insert.
- `financial_accounts` — Bank accounts, cash in hand, household cash pool, physical savings, other accounts, crypto wallets.

### Budgeting & Envelopes
- `budget_periods` — Period window, expected vs actual funding, allocation confirmation timestamp and actor.
- `envelopes` — Monthly, accumulation, and flexible envelopes with icon, color, priority, target, rollover rule, and underfunding flag.
- `envelope_funding_schedules` — Target amount, interval, first payment date, funding start date, monthly contribution, frequency, custom rules.
- `scheduled_payment_cycles` — Individual due cycles linked to actual payment expenses when completed.

### Ledger Core
- `ledger_transactions` — Immutable header with `idempotency_key`, `tx_type`, `status`, `exchange_rate`, `fee_amount`, `related_transaction_id`, `reversed_by_transaction_id`.
- `ledger_entries` — `amount > 0`, `direction` (`debit` / `credit`), `signed_amount`, `currency`.

### Cash Custody, Expenses & Reimbursements
- `merchants` — Normalized merchant directory per household.
- `spending_missions` — Cash advance taken from an envelope and assigned to a custodian until settled.
- `expenses` — Direct, mission, and savings-backed expenses with receipt metadata (OCR-ready JSONB).
- `cash_transfers` — Pending custody handoffs requiring recipient confirmation.
- `reimbursements` — Obligations created automatically when spending from one envelope's cash advance against another envelope.
- `receipt_confirmations` — Immutable confirmation log for transfers, reimbursements, and money requests.

### Savings & Governance
- `savings_accounts` — Goals, target amount/date, currency, `is_shared`, `required_approvals`.
- `savings_withdrawal_requests` — Separate `pending_approval` → `approved` → `executed` (or `rejected`/`cancelled`) state machine.
- `approval_records` — Unique `(entity_type, entity_id, approver_user_id)` immutable decision records.

### Requests, Reconciliation & Operations
- `money_requests` — Member-to-member requests with confirmation lifecycle.
- `reconciliation_records` — Daily cash count vs ledger custody balance.
- `financial_discrepancies` — Persistent unexplained cash differences until formally resolved/adjusted.
- `attachments` — Receipt/file references in Supabase Storage.
- `notifications` & `notification_preferences` — Event-driven notifications and per-user delivery settings.
- `audit_logs` — Append-only audit trail for financial and administrative actions.

## Key RPCs (`0004_ledger_rpc_functions.sql`)
- `rpc_create_household`
- `rpc_create_financial_account`
- `rpc_record_income`
- `rpc_transfer_accounts`
- `rpc_create_envelope`
- `rpc_allocate_envelopes`
- `rpc_close_budget_period`
- `rpc_start_spending_mission`
- `rpc_record_expense`
- `rpc_return_mission_cash`
- `rpc_initiate_cash_transfer`, `rpc_confirm_cash_transfer`, `rpc_reject_cash_transfer`
- `rpc_settle_reimbursement`
- `rpc_create_savings_account`, `rpc_contribute_savings`
- `rpc_request_savings_withdrawal`, `rpc_decide_savings_withdrawal`, `rpc_execute_savings_withdrawal`
- `rpc_create_money_request`, `rpc_update_money_request_status`
- `rpc_submit_reconciliation`
- `rpc_reverse_transaction`
