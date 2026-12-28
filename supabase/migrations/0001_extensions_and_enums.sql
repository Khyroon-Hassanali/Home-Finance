-- HearthLedger Migration 0001: Extensions and Domain Enums
-- Authoritative PostgreSQL schema compatible with Supabase & PGlite

CREATE EXTENSION IF NOT EXISTS pgcrypto;

DO $$ BEGIN
  CREATE TYPE public.household_role AS ENUM ('owner', 'approver', 'member', 'viewer');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.member_status AS ENUM ('active', 'invited', 'suspended');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ledger_account_kind AS ENUM (
    'bank',
    'cash_pool',
    'envelope',
    'custody',
    'savings',
    'crypto',
    'system_income',
    'system_expense',
    'system_equity',
    'system_fx_clearing',
    'system_fee',
    'system_reimbursement_clearing',
    'system_discrepancy'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.financial_account_type AS ENUM (
    'bank',
    'cash_in_hand',
    'cash_pool',
    'physical_savings',
    'other',
    'crypto'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.envelope_type AS ENUM ('monthly', 'accumulation', 'flexible');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.envelope_priority AS ENUM ('essential', 'important', 'optional');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.rollover_rule AS ENUM ('return_to_pool', 'keep_in_envelope', 'custom');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.payment_interval AS ENUM ('monthly', 'quarterly', 'semiannual', 'yearly', 'custom');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.budget_period_status AS ENUM ('planned', 'active', 'closed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ledger_tx_type AS ENUM (
    'opening_balance',
    'income',
    'bank_withdrawal',
    'account_transfer',
    'fx_conversion',
    'envelope_allocation',
    'envelope_transfer',
    'envelope_rollover',
    'cash_advance',
    'expense',
    'cash_return',
    'cash_transfer',
    'reimbursement_earmark',
    'reimbursement_settlement',
    'savings_contribution',
    'savings_withdrawal',
    'money_request_transfer',
    'discrepancy_adjustment',
    'reversal',
    'adjustment'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ledger_tx_status AS ENUM ('pending', 'completed', 'reversed', 'failed');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.entry_direction AS ENUM ('debit', 'credit');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.mission_status AS ENUM ('open', 'partially_settled', 'settled', 'discrepancy');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.cash_transfer_status AS ENUM ('pending', 'completed', 'rejected', 'cancelled');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.reimbursement_status AS ENUM (
    'pending',
    'awaiting_cash_transfer',
    'awaiting_confirmation',
    'completed',
    'rejected',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.savings_type AS ENUM (
    'emergency',
    'holiday',
    'education',
    'investment',
    'retirement',
    'major_purchase',
    'fx_savings',
    'physical_cash',
    'other'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.withdrawal_status AS ENUM (
    'pending_approval',
    'approved',
    'rejected',
    'executed',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.approval_decision AS ENUM ('approved', 'rejected');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.money_request_status AS ENUM (
    'requested',
    'approved',
    'rejected',
    'sent',
    'received',
    'completed',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.reconciliation_status AS ENUM ('matched', 'discrepancy_open', 'resolved');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.discrepancy_status AS ENUM ('open', 'investigating', 'adjusted', 'resolved');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
