-- HearthLedger Migration 0002: Core Normalized Schema
-- Every financial record is scoped to household_id with strict constraints & indexes.

-- 1. Currencies (Global reference)
CREATE TABLE IF NOT EXISTS public.currencies (
  code text PRIMARY KEY CHECK (char_length(code) BETWEEN 2 AND 10 AND code = upper(code)),
  name text NOT NULL,
  symbol text NOT NULL,
  decimals smallint NOT NULL DEFAULT 2 CHECK (decimals BETWEEN 0 AND 12),
  is_crypto boolean NOT NULL DEFAULT false,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.currencies (code, name, symbol, decimals, is_crypto) VALUES
  ('TZS', 'Tanzanian Shilling', 'TSh', 0, false),
  ('USD', 'US Dollar', '$', 2, false),
  ('EUR', 'Euro', '€', 2, false),
  ('GBP', 'British Pound', '£', 2, false),
  ('KES', 'Kenyan Shilling', 'KSh', 2, false),
  ('UGX', 'Ugandan Shilling', 'USh', 0, false),
  ('ZAR', 'South African Rand', 'R', 2, false),
  ('BTC', 'Bitcoin', '₿', 8, true),
  ('ETH', 'Ethereum', 'Ξ', 6, true),
  ('USDT', 'Tether USD', '₮', 2, true)
ON CONFLICT (code) DO NOTHING;

-- 2. User Profiles (mirrors auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT 'Household Member',
  email text,
  avatar_url text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Households & Memberships
CREATE TABLE IF NOT EXISTS public.households (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(trim(name)) >= 2),
  base_currency text NOT NULL DEFAULT 'TZS' REFERENCES public.currencies(code),
  budget_start_day smallint NOT NULL DEFAULT 1 CHECK (budget_start_day BETWEEN 1 AND 28),
  expected_salary_day smallint NOT NULL DEFAULT 25 CHECK (expected_salary_day BETWEEN 1 AND 31),
  shared_savings_approvals smallint NOT NULL DEFAULT 2 CHECK (shared_savings_approvals >= 2),
  daily_reconciliation_time text NOT NULL DEFAULT '20:00',
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.household_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  role public.household_role NOT NULL DEFAULT 'member',
  status public.member_status NOT NULL DEFAULT 'active',
  permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  invited_by uuid REFERENCES auth.users(id),
  joined_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_household_members_user ON public.household_members(user_id, status);
CREATE INDEX IF NOT EXISTS idx_household_members_household ON public.household_members(household_id, role);

CREATE TABLE IF NOT EXISTS public.household_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  email text NOT NULL,
  role public.household_role NOT NULL DEFAULT 'member',
  token text NOT NULL UNIQUE DEFAULT encode(gen_random_bytes(24), 'hex'),
  invited_by uuid NOT NULL REFERENCES auth.users(id),
  accepted_by uuid REFERENCES auth.users(id),
  accepted_at timestamptz,
  expires_at timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_invitations_household ON public.household_invitations(household_id);

-- 4. Exchange Rates (per household, historical preserved)
CREATE TABLE IF NOT EXISTS public.exchange_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  base_currency text NOT NULL REFERENCES public.currencies(code),
  quote_currency text NOT NULL REFERENCES public.currencies(code),
  rate numeric(24, 10) NOT NULL CHECK (rate > 0),
  source text NOT NULL DEFAULT 'manual',
  effective_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (base_currency <> quote_currency)
);
CREATE INDEX IF NOT EXISTS idx_exchange_rates_pair
  ON public.exchange_rates(household_id, base_currency, quote_currency, effective_at DESC);

-- 5. Ledger Accounts (Authoritative balance buckets)
CREATE TABLE IF NOT EXISTS public.ledger_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  kind public.ledger_account_kind NOT NULL,
  currency text NOT NULL REFERENCES public.currencies(code),
  name text NOT NULL,
  owner_user_id uuid REFERENCES auth.users(id),
  cached_balance numeric(20, 8) NOT NULL DEFAULT 0,
  is_system boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ledger_accounts_household
  ON public.ledger_accounts(household_id, kind, currency);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_accounts_unique_system
  ON public.ledger_accounts(household_id, kind, currency)
  WHERE is_system = true;
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_accounts_unique_custody
  ON public.ledger_accounts(household_id, owner_user_id, currency)
  WHERE kind = 'custody' AND owner_user_id IS NOT NULL;

-- 6. Financial Accounts (Bank, Cash in Hand, Pool, Physical Savings, Crypto, Other)
CREATE TABLE IF NOT EXISTS public.financial_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  ledger_account_id uuid NOT NULL UNIQUE REFERENCES public.ledger_accounts(id),
  name text NOT NULL CHECK (char_length(trim(name)) >= 1),
  account_type public.financial_account_type NOT NULL,
  currency text NOT NULL REFERENCES public.currencies(code),
  opening_balance numeric(20, 8) NOT NULL DEFAULT 0 CHECK (opening_balance >= 0),
  custodian_user_id uuid REFERENCES auth.users(id),
  description text,
  is_cash_pool boolean NOT NULL DEFAULT false,
  is_archived boolean NOT NULL DEFAULT false,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_financial_accounts_household
  ON public.financial_accounts(household_id, account_type, is_archived);
CREATE UNIQUE INDEX IF NOT EXISTS idx_financial_accounts_cash_pool_per_currency
  ON public.financial_accounts(household_id, currency)
  WHERE is_cash_pool = true;

-- 7. Budget Periods
CREATE TABLE IF NOT EXISTS public.budget_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL,
  start_date date NOT NULL,
  end_date date NOT NULL,
  status public.budget_period_status NOT NULL DEFAULT 'active',
  expected_funding numeric(20, 8) NOT NULL DEFAULT 0 CHECK (expected_funding >= 0),
  actual_funding numeric(20, 8) NOT NULL DEFAULT 0 CHECK (actual_funding >= 0),
  shortfall numeric(20, 8) NOT NULL DEFAULT 0 CHECK (shortfall >= 0),
  is_early_allocation boolean NOT NULL DEFAULT false,
  funding_received_at timestamptz,
  allocated_at timestamptz,
  allocated_by uuid REFERENCES auth.users(id),
  closed_at timestamptz,
  closed_by uuid REFERENCES auth.users(id),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date >= start_date)
);
CREATE INDEX IF NOT EXISTS idx_budget_periods_household
  ON public.budget_periods(household_id, start_date DESC);

-- 8. Envelopes & Scheduled Funding
CREATE TABLE IF NOT EXISTS public.envelopes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  ledger_account_id uuid NOT NULL UNIQUE REFERENCES public.ledger_accounts(id),
  name text NOT NULL CHECK (char_length(trim(name)) >= 1),
  description text,
  icon text NOT NULL DEFAULT 'wallet',
  color text NOT NULL DEFAULT '#0f766e',
  priority public.envelope_priority NOT NULL DEFAULT 'important',
  envelope_type public.envelope_type NOT NULL DEFAULT 'monthly',
  currency text NOT NULL REFERENCES public.currencies(code),
  monthly_target numeric(20, 8) NOT NULL DEFAULT 0 CHECK (monthly_target >= 0),
  rollover_rule public.rollover_rule NOT NULL DEFAULT 'return_to_pool',
  scheduled_funding_enabled boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_envelopes_household
  ON public.envelopes(household_id, envelope_type, status);

CREATE TABLE IF NOT EXISTS public.envelope_funding_schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  envelope_id uuid NOT NULL UNIQUE REFERENCES public.envelopes(id) ON DELETE CASCADE,
  target_payment_amount numeric(20, 8) NOT NULL CHECK (target_payment_amount > 0),
  payment_interval public.payment_interval NOT NULL DEFAULT 'yearly',
  custom_interval_months integer CHECK (custom_interval_months IS NULL OR custom_interval_months > 0),
  first_payment_date date NOT NULL,
  next_payment_date date NOT NULL,
  funding_start_date date NOT NULL,
  monthly_contribution numeric(20, 8) NOT NULL DEFAULT 0 CHECK (monthly_contribution >= 0),
  funding_frequency text NOT NULL DEFAULT 'monthly',
  custom_schedule jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Immutable Double-Entry Ledger Core
CREATE TABLE IF NOT EXISTS public.ledger_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  tx_type public.ledger_tx_type NOT NULL,
  status public.ledger_tx_status NOT NULL DEFAULT 'completed',
  idempotency_key text,
  currency text NOT NULL REFERENCES public.currencies(code),
  amount numeric(20, 8) NOT NULL CHECK (amount > 0),
  exchange_rate numeric(24, 10),
  fee_amount numeric(20, 8) DEFAULT 0 CHECK (fee_amount IS NULL OR fee_amount >= 0),
  source_ledger_account_id uuid REFERENCES public.ledger_accounts(id),
  destination_ledger_account_id uuid REFERENCES public.ledger_accounts(id),
  initiated_by uuid NOT NULL REFERENCES auth.users(id),
  responsible_user_id uuid REFERENCES auth.users(id),
  description text NOT NULL,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  related_transaction_id uuid REFERENCES public.ledger_transactions(id),
  reversed_by_transaction_id uuid REFERENCES public.ledger_transactions(id),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_ledger_tx_idempotency
  ON public.ledger_transactions(household_id, idempotency_key)
  WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_tx_household_date
  ON public.ledger_transactions(household_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_type
  ON public.ledger_transactions(household_id, tx_type);

CREATE TABLE IF NOT EXISTS public.ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL REFERENCES public.ledger_transactions(id),
  ledger_account_id uuid NOT NULL REFERENCES public.ledger_accounts(id),
  currency text NOT NULL REFERENCES public.currencies(code),
  direction public.entry_direction NOT NULL,
  amount numeric(20, 8) NOT NULL CHECK (amount > 0),
  signed_amount numeric(20, 8) NOT NULL CHECK (
    (direction = 'debit' AND signed_amount = amount) OR
    (direction = 'credit' AND signed_amount = -amount)
  ),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_tx ON public.ledger_entries(transaction_id);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_account ON public.ledger_entries(ledger_account_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_entries_household ON public.ledger_entries(household_id);

-- 10. Merchants, Spending Missions & Expenses
CREATE TABLE IF NOT EXISTS public.merchants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) >= 1),
  category text,
  location text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, name)
);

CREATE TABLE IF NOT EXISTS public.spending_missions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  source_envelope_id uuid NOT NULL REFERENCES public.envelopes(id),
  custodian_user_id uuid NOT NULL REFERENCES auth.users(id),
  custody_ledger_account_id uuid NOT NULL REFERENCES public.ledger_accounts(id),
  withdrawal_transaction_id uuid NOT NULL REFERENCES public.ledger_transactions(id),
  currency text NOT NULL REFERENCES public.currencies(code),
  amount_withdrawn numeric(20, 8) NOT NULL CHECK (amount_withdrawn > 0),
  amount_spent numeric(20, 8) NOT NULL DEFAULT 0 CHECK (amount_spent >= 0),
  amount_returned numeric(20, 8) NOT NULL DEFAULT 0 CHECK (amount_returned >= 0),
  amount_transferred_out numeric(20, 8) NOT NULL DEFAULT 0 CHECK (amount_transferred_out >= 0),
  purpose text NOT NULL,
  expected_completion_date date,
  status public.mission_status NOT NULL DEFAULT 'open',
  settled_at timestamptz,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_missions_household ON public.spending_missions(household_id, status);
CREATE INDEX IF NOT EXISTS idx_missions_custodian ON public.spending_missions(custodian_user_id, status);

CREATE TABLE IF NOT EXISTS public.expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL UNIQUE REFERENCES public.ledger_transactions(id),
  envelope_id uuid REFERENCES public.envelopes(id),
  mission_id uuid REFERENCES public.spending_missions(id),
  merchant_id uuid REFERENCES public.merchants(id),
  merchant_name text,
  category text,
  amount numeric(20, 8) NOT NULL CHECK (amount > 0),
  currency text NOT NULL REFERENCES public.currencies(code),
  payment_method text NOT NULL DEFAULT 'cash',
  purchased_by uuid NOT NULL REFERENCES auth.users(id),
  cash_owner_user_id uuid REFERENCES auth.users(id),
  description text NOT NULL,
  item_details jsonb,
  receipt_path text,
  ocr_data jsonb,
  is_recurring boolean NOT NULL DEFAULT false,
  is_wrong_envelope boolean NOT NULL DEFAULT false,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_expenses_household_date ON public.expenses(household_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_envelope ON public.expenses(envelope_id);
CREATE INDEX IF NOT EXISTS idx_expenses_mission ON public.expenses(mission_id);

CREATE TABLE IF NOT EXISTS public.scheduled_payment_cycles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  envelope_id uuid NOT NULL REFERENCES public.envelopes(id) ON DELETE CASCADE,
  schedule_id uuid NOT NULL REFERENCES public.envelope_funding_schedules(id) ON DELETE CASCADE,
  due_date date NOT NULL,
  target_amount numeric(20, 8) NOT NULL CHECK (target_amount > 0),
  currency text NOT NULL REFERENCES public.currencies(code),
  status text NOT NULL DEFAULT 'upcoming' CHECK (status IN ('upcoming', 'completed', 'overdue', 'skipped')),
  paid_expense_id uuid REFERENCES public.expenses(id),
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_payment_cycles_household ON public.scheduled_payment_cycles(household_id, due_date);

-- 11. Cash Transfers, Reimbursements & Receipt Confirmations
CREATE TABLE IF NOT EXISTS public.cash_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  from_user_id uuid NOT NULL REFERENCES auth.users(id),
  to_user_id uuid NOT NULL REFERENCES auth.users(id),
  mission_id uuid REFERENCES public.spending_missions(id),
  currency text NOT NULL REFERENCES public.currencies(code),
  amount numeric(20, 8) NOT NULL CHECK (amount > 0),
  purpose text NOT NULL,
  status public.cash_transfer_status NOT NULL DEFAULT 'pending',
  ledger_transaction_id uuid REFERENCES public.ledger_transactions(id),
  confirmed_at timestamptz,
  rejected_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_user_id <> to_user_id)
);
CREATE INDEX IF NOT EXISTS idx_cash_transfers_household ON public.cash_transfers(household_id, status);

CREATE TABLE IF NOT EXISTS public.reimbursements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  mission_id uuid REFERENCES public.spending_missions(id),
  expense_id uuid REFERENCES public.expenses(id),
  from_envelope_id uuid NOT NULL REFERENCES public.envelopes(id),
  to_envelope_id uuid NOT NULL REFERENCES public.envelopes(id),
  responsible_user_id uuid NOT NULL REFERENCES auth.users(id),
  currency text NOT NULL REFERENCES public.currencies(code),
  amount numeric(20, 8) NOT NULL CHECK (amount > 0),
  status public.reimbursement_status NOT NULL DEFAULT 'pending',
  earmark_transaction_id uuid REFERENCES public.ledger_transactions(id),
  settlement_transaction_id uuid REFERENCES public.ledger_transactions(id),
  notes text,
  settled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_envelope_id <> to_envelope_id)
);
CREATE INDEX IF NOT EXISTS idx_reimbursements_household ON public.reimbursements(household_id, status);

CREATE TABLE IF NOT EXISTS public.receipt_confirmations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  confirmed_by uuid NOT NULL REFERENCES auth.users(id),
  amount numeric(20, 8) NOT NULL CHECK (amount > 0),
  currency text NOT NULL REFERENCES public.currencies(code),
  notes text,
  confirmed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_receipt_confirmations_entity ON public.receipt_confirmations(entity_type, entity_id);

-- 12. Savings & Dual Approval Workflows
CREATE TABLE IF NOT EXISTS public.savings_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  ledger_account_id uuid NOT NULL UNIQUE REFERENCES public.ledger_accounts(id),
  name text NOT NULL CHECK (char_length(trim(name)) >= 1),
  savings_type public.savings_type NOT NULL DEFAULT 'emergency',
  currency text NOT NULL REFERENCES public.currencies(code),
  target_amount numeric(20, 8) CHECK (target_amount IS NULL OR target_amount > 0),
  target_date date,
  description text,
  is_shared boolean NOT NULL DEFAULT true,
  required_approvals smallint NOT NULL DEFAULT 2 CHECK (required_approvals >= 1),
  associated_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_savings_accounts_household ON public.savings_accounts(household_id, status);

CREATE TABLE IF NOT EXISTS public.savings_withdrawal_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  savings_account_id uuid NOT NULL REFERENCES public.savings_accounts(id),
  destination_ledger_account_id uuid NOT NULL REFERENCES public.ledger_accounts(id),
  requested_by uuid NOT NULL REFERENCES auth.users(id),
  currency text NOT NULL REFERENCES public.currencies(code),
  amount numeric(20, 8) NOT NULL CHECK (amount > 0),
  purpose text NOT NULL,
  required_approvals smallint NOT NULL CHECK (required_approvals >= 1),
  approval_count smallint NOT NULL DEFAULT 0,
  status public.withdrawal_status NOT NULL DEFAULT 'pending_approval',
  executed_transaction_id uuid REFERENCES public.ledger_transactions(id),
  executed_by uuid REFERENCES auth.users(id),
  executed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_withdrawal_requests_household
  ON public.savings_withdrawal_requests(household_id, status);

CREATE TABLE IF NOT EXISTS public.approval_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  approver_user_id uuid NOT NULL REFERENCES auth.users(id),
  decision public.approval_decision NOT NULL,
  comment text,
  decided_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, entity_id, approver_user_id)
);
CREATE INDEX IF NOT EXISTS idx_approval_records_entity ON public.approval_records(entity_type, entity_id);

-- 13. Money Requests
CREATE TABLE IF NOT EXISTS public.money_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  requester_user_id uuid NOT NULL REFERENCES auth.users(id),
  recipient_user_id uuid NOT NULL REFERENCES auth.users(id),
  envelope_id uuid REFERENCES public.envelopes(id),
  source_ledger_account_id uuid REFERENCES public.ledger_accounts(id),
  currency text NOT NULL REFERENCES public.currencies(code),
  amount numeric(20, 8) NOT NULL CHECK (amount > 0),
  purpose text NOT NULL,
  due_date date,
  assign_to_custody boolean NOT NULL DEFAULT true,
  status public.money_request_status NOT NULL DEFAULT 'requested',
  ledger_transaction_id uuid REFERENCES public.ledger_transactions(id),
  approved_by uuid REFERENCES auth.users(id),
  sent_at timestamptz,
  received_at timestamptz,
  completed_at timestamptz,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (requester_user_id <> recipient_user_id)
);
CREATE INDEX IF NOT EXISTS idx_money_requests_household ON public.money_requests(household_id, status);

-- 14. Daily Cash Reconciliation & Discrepancies
CREATE TABLE IF NOT EXISTS public.reconciliation_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id),
  currency text NOT NULL REFERENCES public.currencies(code),
  calculated_balance numeric(20, 8) NOT NULL,
  reported_balance numeric(20, 8) NOT NULL,
  difference numeric(20, 8) NOT NULL,
  explanation text,
  status public.reconciliation_status NOT NULL DEFAULT 'matched',
  reconciled_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_reconciliations_household ON public.reconciliation_records(household_id, reconciled_at DESC);

CREATE TABLE IF NOT EXISTS public.financial_discrepancies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  reconciliation_id uuid REFERENCES public.reconciliation_records(id),
  user_id uuid NOT NULL REFERENCES auth.users(id),
  currency text NOT NULL REFERENCES public.currencies(code),
  amount numeric(20, 8) NOT NULL,
  explanation text,
  status public.discrepancy_status NOT NULL DEFAULT 'open',
  adjustment_transaction_id uuid REFERENCES public.ledger_transactions(id),
  resolved_by uuid REFERENCES auth.users(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 15. Attachments, Notifications, Preferences, Audit Logs & User Settings
CREATE TABLE IF NOT EXISTS public.attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  storage_path text NOT NULL,
  file_name text NOT NULL,
  mime_type text,
  size_bytes bigint,
  uploaded_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_attachments_entity ON public.attachments(household_id, entity_type, entity_id);

CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  action_url text,
  entity_type text,
  entity_id uuid,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON public.notifications(user_id, is_read, created_at DESC);

CREATE TABLE IF NOT EXISTS public.notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  in_app_enabled boolean NOT NULL DEFAULT true,
  push_enabled boolean NOT NULL DEFAULT false,
  email_enabled boolean NOT NULL DEFAULT false,
  daily_reconciliation_reminder boolean NOT NULL DEFAULT true,
  weekly_summary boolean NOT NULL DEFAULT true,
  push_subscription jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, user_id)
);

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  actor_user_id uuid NOT NULL REFERENCES auth.users(id),
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id uuid,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_household ON public.audit_logs(household_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.user_settings (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
  pin_hash text,
  pin_salt text,
  pin_failed_attempts smallint NOT NULL DEFAULT 0,
  pin_locked_until timestamptz,
  auto_lock_minutes smallint NOT NULL DEFAULT 5 CHECK (auto_lock_minutes BETWEEN 0 AND 120),
  lock_on_background boolean NOT NULL DEFAULT false,
  webauthn_credentials jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 16. Guarded Supabase Storage bucket for receipts (skipped gracefully on bare PostgreSQL / PGlite)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.schemata WHERE schema_name = 'storage') THEN
    INSERT INTO storage.buckets (id, name, public)
    VALUES ('receipts', 'receipts', false)
    ON CONFLICT (id) DO NOTHING;
  END IF;
END $$;
