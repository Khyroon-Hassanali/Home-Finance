-- Vellum Migration 0029: Database Privilege Hardening & Hot-Path FK Indexes
-- Strictly additive/hardening — zero destructive DROP TABLE/COLUMN statements.

-- =============================================================================
-- 1. REVOKE EXCESSIVE TABLE GRANTS (TRUNCATE / REFERENCES / TRIGGER)
--    RLS does not guard TRUNCATE; only service_role/postgres should hold it.
-- =============================================================================

REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM authenticated;

-- Append-only ledger & audit tables must only be written via SECURITY DEFINER RPCs
REVOKE INSERT, UPDATE, DELETE ON public.ledger_transactions, public.ledger_entries, public.audit_logs FROM authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM anon';
    EXECUTE 'REVOKE INSERT, UPDATE, DELETE ON public.ledger_transactions, public.ledger_entries, public.audit_logs FROM anon';
  END IF;
END $$;

-- =============================================================================
-- 2. REVOKE DIRECT EXECUTE ON TRIGGER FUNCTION set_household_default_retention()
-- =============================================================================

REVOKE ALL ON FUNCTION public.set_household_default_retention() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.set_household_default_retention() FROM authenticated;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.set_household_default_retention() FROM anon';
  END IF;
END $$;

-- =============================================================================
-- 3. HOT-PATH FOREIGN-KEY B-TREE INDEXES (25 TARGETED INDEXES)
-- =============================================================================

CREATE INDEX IF NOT EXISTS idx_approval_records_household
  ON public.approval_records(household_id);
CREATE INDEX IF NOT EXISTS idx_approval_records_approver
  ON public.approval_records(approver_user_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor
  ON public.audit_logs(actor_user_id);
CREATE INDEX IF NOT EXISTS idx_cash_transfers_from_user
  ON public.cash_transfers(from_user_id);
CREATE INDEX IF NOT EXISTS idx_cash_transfers_to_user
  ON public.cash_transfers(to_user_id);
CREATE INDEX IF NOT EXISTS idx_debt_payments_debt
  ON public.debt_payments(debt_id);
CREATE INDEX IF NOT EXISTS idx_envelope_funding_schedules_hh
  ON public.envelope_funding_schedules(household_id);
CREATE INDEX IF NOT EXISTS idx_expense_splits_expense
  ON public.expense_splits(expense_id);
CREATE INDEX IF NOT EXISTS idx_expense_splits_envelope
  ON public.expense_splits(envelope_id);
CREATE INDEX IF NOT EXISTS idx_expenses_merchant
  ON public.expenses(merchant_id);
CREATE INDEX IF NOT EXISTS idx_expenses_purchased_by
  ON public.expenses(purchased_by);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_source_acct
  ON public.ledger_transactions(source_ledger_account_id);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_dest_acct
  ON public.ledger_transactions(destination_ledger_account_id);
CREATE INDEX IF NOT EXISTS idx_ledger_tx_initiated_by
  ON public.ledger_transactions(initiated_by);
CREATE INDEX IF NOT EXISTS idx_money_requests_requester
  ON public.money_requests(requester_user_id);
CREATE INDEX IF NOT EXISTS idx_money_requests_recipient
  ON public.money_requests(recipient_user_id);
CREATE INDEX IF NOT EXISTS idx_reimbursements_mission
  ON public.reimbursements(mission_id);
CREATE INDEX IF NOT EXISTS idx_reimbursements_from_env
  ON public.reimbursements(from_envelope_id);
CREATE INDEX IF NOT EXISTS idx_reimbursements_to_env
  ON public.reimbursements(to_envelope_id);
CREATE INDEX IF NOT EXISTS idx_savings_withdrawals_acct
  ON public.savings_withdrawal_requests(savings_account_id);
CREATE INDEX IF NOT EXISTS idx_scheduled_cycles_env
  ON public.scheduled_payment_cycles(envelope_id);
CREATE INDEX IF NOT EXISTS idx_spending_missions_source_env
  ON public.spending_missions(source_envelope_id);
CREATE INDEX IF NOT EXISTS idx_tx_comments_tx
  ON public.transaction_comments(transaction_id);
CREATE INDEX IF NOT EXISTS idx_notifications_household
  ON public.notifications(household_id);
CREATE INDEX IF NOT EXISTS idx_financial_discrepancies_hh
  ON public.financial_discrepancies(household_id);

DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
