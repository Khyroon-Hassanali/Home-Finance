-- HearthLedger Migration 0003: Row Level Security, Permission Helpers & Immutability Triggers

-- =============================================================================
-- SECURITY HELPER FUNCTIONS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_household_member(p_household_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.household_members hm
    WHERE hm.household_id = p_household_id
      AND hm.user_id = auth.uid()
      AND hm.status = 'active'
  );
$$;

CREATE OR REPLACE FUNCTION public.get_household_role(p_household_id uuid)
RETURNS public.household_role
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT hm.role
  FROM public.household_members hm
  WHERE hm.household_id = p_household_id
    AND hm.user_id = auth.uid()
    AND hm.status = 'active'
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.has_household_permission(
  p_household_id uuid,
  p_permission text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.household_role;
  v_perms jsonb;
BEGIN
  SELECT hm.role, hm.permissions
  INTO v_role, v_perms
  FROM public.household_members hm
  WHERE hm.household_id = p_household_id
    AND hm.user_id = auth.uid()
    AND hm.status = 'active'
  LIMIT 1;

  IF v_role IS NULL THEN
    RETURN false;
  END IF;

  -- Explicit per-member JSONB override takes precedence (except non-bypassable RPC checks)
  IF v_perms ? p_permission THEN
    RETURN COALESCE((v_perms ->> p_permission)::boolean, false);
  END IF;

  IF v_role = 'owner' THEN
    RETURN true;
  END IF;

  IF v_role = 'approver' THEN
    RETURN p_permission = ANY (ARRAY[
      'manage_accounts',
      'transfer_funds',
      'allocate_budget',
      'start_mission',
      'record_expense',
      'transfer_cash',
      'settle_reimbursement',
      'request_savings_withdrawal',
      'approve_savings_withdrawal',
      'execute_savings_withdrawal',
      'create_money_request',
      'approve_money_request',
      'submit_reconciliation',
      'resolve_discrepancy',
      'view_reports'
    ]);
  END IF;

  IF v_role = 'member' THEN
    RETURN p_permission = ANY (ARRAY[
      'start_mission',
      'record_expense',
      'transfer_cash',
      'settle_reimbursement',
      'request_savings_withdrawal',
      'create_money_request',
      'submit_reconciliation',
      'view_reports'
    ]);
  END IF;

  -- viewer
  RETURN p_permission = 'view_reports';
END;
$$;

-- =============================================================================
-- APPEND-ONLY IMMUTABILITY TRIGGERS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.prevent_ledger_tx_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Completed ledger transactions cannot be deleted. Use rpc_reverse_transaction instead.';
  END IF;

  -- Only allow marking a completed transaction as reversed when linking reversed_by_transaction_id
  IF OLD.status = 'completed'
     AND NEW.status = 'reversed'
     AND OLD.reversed_by_transaction_id IS NULL
     AND NEW.reversed_by_transaction_id IS NOT NULL
     AND NEW.amount = OLD.amount
     AND NEW.currency = OLD.currency
     AND NEW.tx_type = OLD.tx_type
     AND NEW.household_id = OLD.household_id
     AND NEW.occurred_at = OLD.occurred_at
     AND NEW.description = OLD.description
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Ledger transactions are immutable. Post a reversal or adjustment transaction instead.';
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_ledger_tx ON public.ledger_transactions;
CREATE TRIGGER trg_immutable_ledger_tx
  BEFORE UPDATE OR DELETE ON public.ledger_transactions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_ledger_tx_mutation();

CREATE OR REPLACE FUNCTION public.prevent_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only and cannot be modified or deleted.', TG_TABLE_NAME;
END;
$$;

DROP TRIGGER IF EXISTS trg_immutable_ledger_entries ON public.ledger_entries;
CREATE TRIGGER trg_immutable_ledger_entries
  BEFORE UPDATE OR DELETE ON public.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_immutable_audit_logs ON public.audit_logs;
CREATE TRIGGER trg_immutable_audit_logs
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_immutable_approval_records ON public.approval_records;
CREATE TRIGGER trg_immutable_approval_records
  BEFORE UPDATE OR DELETE ON public.approval_records
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

DROP TRIGGER IF EXISTS trg_immutable_receipt_confirmations ON public.receipt_confirmations;
CREATE TRIGGER trg_immutable_receipt_confirmations
  BEFORE UPDATE OR DELETE ON public.receipt_confirmations
  FOR EACH ROW EXECUTE FUNCTION public.prevent_append_only_mutation();

-- =============================================================================
-- ENABLE ROW LEVEL SECURITY ON ALL TABLES
-- =============================================================================

ALTER TABLE public.currencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.households ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exchange_rates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.envelopes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.envelope_funding_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.scheduled_payment_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.merchants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spending_missions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cash_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reimbursements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.receipt_confirmations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.savings_withdrawal_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.approval_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.money_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reconciliation_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financial_discrepancies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.attachments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_settings ENABLE ROW LEVEL SECURITY;

-- Currencies: readable by authenticated users
DROP POLICY IF EXISTS currencies_select ON public.currencies;
CREATE POLICY currencies_select ON public.currencies FOR SELECT USING (true);

-- Profiles: own profile + co-household members
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT USING (
  id = auth.uid()
  OR EXISTS (
    SELECT 1 FROM public.household_members m1
    JOIN public.household_members m2 ON m1.household_id = m2.household_id
    WHERE m1.user_id = auth.uid() AND m1.status = 'active'
      AND m2.user_id = profiles.id AND m2.status = 'active'
  )
);
DROP POLICY IF EXISTS profiles_insert_self ON public.profiles;
CREATE POLICY profiles_insert_self ON public.profiles FOR INSERT WITH CHECK (id = auth.uid());
DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self ON public.profiles FOR UPDATE USING (id = auth.uid()) WITH CHECK (id = auth.uid());

-- User settings: strictly private per user
DROP POLICY IF EXISTS user_settings_all_self ON public.user_settings;
CREATE POLICY user_settings_all_self ON public.user_settings FOR ALL USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Households
DROP POLICY IF EXISTS households_select ON public.households;
CREATE POLICY households_select ON public.households FOR SELECT USING (public.is_household_member(id));
DROP POLICY IF EXISTS households_update ON public.households;
CREATE POLICY households_update ON public.households FOR UPDATE
  USING (public.has_household_permission(id, 'manage_household'))
  WITH CHECK (public.has_household_permission(id, 'manage_household'));

-- Household members
DROP POLICY IF EXISTS household_members_select ON public.household_members;
CREATE POLICY household_members_select ON public.household_members FOR SELECT
  USING (user_id = auth.uid() OR public.is_household_member(household_id));
DROP POLICY IF EXISTS household_members_manage ON public.household_members;
CREATE POLICY household_members_manage ON public.household_members FOR UPDATE
  USING (public.has_household_permission(household_id, 'manage_members'))
  WITH CHECK (public.has_household_permission(household_id, 'manage_members'));
DROP POLICY IF EXISTS household_members_delete ON public.household_members;
CREATE POLICY household_members_delete ON public.household_members FOR DELETE
  USING (public.has_household_permission(household_id, 'manage_members'));

-- Household invitations
DROP POLICY IF EXISTS invitations_select ON public.household_invitations;
CREATE POLICY invitations_select ON public.household_invitations FOR SELECT
  USING (public.is_household_member(household_id));
DROP POLICY IF EXISTS invitations_insert ON public.household_invitations;
CREATE POLICY invitations_insert ON public.household_invitations FOR INSERT
  WITH CHECK (public.has_household_permission(household_id, 'manage_members'));
DROP POLICY IF EXISTS invitations_delete ON public.household_invitations;
CREATE POLICY invitations_delete ON public.household_invitations FOR DELETE
  USING (public.has_household_permission(household_id, 'manage_members'));

-- Exchange rates
DROP POLICY IF EXISTS exchange_rates_select ON public.exchange_rates;
CREATE POLICY exchange_rates_select ON public.exchange_rates FOR SELECT
  USING (public.is_household_member(household_id));
DROP POLICY IF EXISTS exchange_rates_insert ON public.exchange_rates;
CREATE POLICY exchange_rates_insert ON public.exchange_rates FOR INSERT
  WITH CHECK (public.has_household_permission(household_id, 'manage_accounts'));

-- Read-only to clients (mutated exclusively via validated SECURITY DEFINER RPCs)
DROP POLICY IF EXISTS ledger_accounts_select ON public.ledger_accounts;
CREATE POLICY ledger_accounts_select ON public.ledger_accounts FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS financial_accounts_select ON public.financial_accounts;
CREATE POLICY financial_accounts_select ON public.financial_accounts FOR SELECT
  USING (public.is_household_member(household_id));
DROP POLICY IF EXISTS financial_accounts_update ON public.financial_accounts;
CREATE POLICY financial_accounts_update ON public.financial_accounts FOR UPDATE
  USING (public.has_household_permission(household_id, 'manage_accounts'))
  WITH CHECK (public.has_household_permission(household_id, 'manage_accounts'));

DROP POLICY IF EXISTS budget_periods_select ON public.budget_periods;
CREATE POLICY budget_periods_select ON public.budget_periods FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS envelopes_select ON public.envelopes;
CREATE POLICY envelopes_select ON public.envelopes FOR SELECT
  USING (public.is_household_member(household_id));
DROP POLICY IF EXISTS envelopes_update ON public.envelopes;
CREATE POLICY envelopes_update ON public.envelopes FOR UPDATE
  USING (public.has_household_permission(household_id, 'manage_envelopes'))
  WITH CHECK (public.has_household_permission(household_id, 'manage_envelopes'));

DROP POLICY IF EXISTS funding_schedules_select ON public.envelope_funding_schedules;
CREATE POLICY funding_schedules_select ON public.envelope_funding_schedules FOR SELECT
  USING (public.is_household_member(household_id));
DROP POLICY IF EXISTS funding_schedules_manage ON public.envelope_funding_schedules;
CREATE POLICY funding_schedules_manage ON public.envelope_funding_schedules FOR UPDATE
  USING (public.has_household_permission(household_id, 'manage_envelopes'))
  WITH CHECK (public.has_household_permission(household_id, 'manage_envelopes'));

DROP POLICY IF EXISTS payment_cycles_select ON public.scheduled_payment_cycles;
CREATE POLICY payment_cycles_select ON public.scheduled_payment_cycles FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS ledger_tx_select ON public.ledger_transactions;
CREATE POLICY ledger_tx_select ON public.ledger_transactions FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS ledger_entries_select ON public.ledger_entries;
CREATE POLICY ledger_entries_select ON public.ledger_entries FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS merchants_select ON public.merchants;
CREATE POLICY merchants_select ON public.merchants FOR SELECT
  USING (public.is_household_member(household_id));
DROP POLICY IF EXISTS merchants_insert ON public.merchants;
CREATE POLICY merchants_insert ON public.merchants FOR INSERT
  WITH CHECK (public.has_household_permission(household_id, 'record_expense'));

DROP POLICY IF EXISTS missions_select ON public.spending_missions;
CREATE POLICY missions_select ON public.spending_missions FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS expenses_select ON public.expenses;
CREATE POLICY expenses_select ON public.expenses FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS cash_transfers_select ON public.cash_transfers;
CREATE POLICY cash_transfers_select ON public.cash_transfers FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS reimbursements_select ON public.reimbursements;
CREATE POLICY reimbursements_select ON public.reimbursements FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS receipt_confirmations_select ON public.receipt_confirmations;
CREATE POLICY receipt_confirmations_select ON public.receipt_confirmations FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS savings_accounts_select ON public.savings_accounts;
CREATE POLICY savings_accounts_select ON public.savings_accounts FOR SELECT
  USING (public.is_household_member(household_id));
DROP POLICY IF EXISTS savings_accounts_update ON public.savings_accounts;
CREATE POLICY savings_accounts_update ON public.savings_accounts FOR UPDATE
  USING (public.has_household_permission(household_id, 'manage_savings'))
  WITH CHECK (public.has_household_permission(household_id, 'manage_savings'));

DROP POLICY IF EXISTS withdrawal_requests_select ON public.savings_withdrawal_requests;
CREATE POLICY withdrawal_requests_select ON public.savings_withdrawal_requests FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS approval_records_select ON public.approval_records;
CREATE POLICY approval_records_select ON public.approval_records FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS money_requests_select ON public.money_requests;
CREATE POLICY money_requests_select ON public.money_requests FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS reconciliations_select ON public.reconciliation_records;
CREATE POLICY reconciliations_select ON public.reconciliation_records FOR SELECT
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS discrepancies_select ON public.financial_discrepancies;
CREATE POLICY discrepancies_select ON public.financial_discrepancies FOR SELECT
  USING (public.is_household_member(household_id));
DROP POLICY IF EXISTS discrepancies_update ON public.financial_discrepancies;
CREATE POLICY discrepancies_update ON public.financial_discrepancies FOR UPDATE
  USING (public.has_household_permission(household_id, 'resolve_discrepancy'))
  WITH CHECK (public.has_household_permission(household_id, 'resolve_discrepancy'));

DROP POLICY IF EXISTS attachments_select ON public.attachments;
CREATE POLICY attachments_select ON public.attachments FOR SELECT
  USING (public.is_household_member(household_id));
DROP POLICY IF EXISTS attachments_insert ON public.attachments;
CREATE POLICY attachments_insert ON public.attachments FOR INSERT
  WITH CHECK (public.is_household_member(household_id));

DROP POLICY IF EXISTS notifications_select_self ON public.notifications;
CREATE POLICY notifications_select_self ON public.notifications FOR SELECT
  USING (user_id = auth.uid());
DROP POLICY IF EXISTS notifications_update_self ON public.notifications;
CREATE POLICY notifications_update_self ON public.notifications FOR UPDATE
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS notif_prefs_self ON public.notification_preferences;
CREATE POLICY notif_prefs_self ON public.notification_preferences FOR ALL
  USING (user_id = auth.uid() AND public.is_household_member(household_id))
  WITH CHECK (user_id = auth.uid() AND public.is_household_member(household_id));

DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
CREATE POLICY audit_logs_select ON public.audit_logs FOR SELECT
  USING (public.is_household_member(household_id));
