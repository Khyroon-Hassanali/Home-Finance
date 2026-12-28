-- Vellum Migration 0015: Account Types (Mobile Money & Topup Card),
-- Super Admin Visibility Controls (RLS-enforced), Mandatory Bank Charges,
-- and Role-Gated Edit / Safe Delete-Archive-Reverse RPCs.
-- ZERO destructive DROP statements.

-- =============================================================================
-- 1. COUNTRY-AWARE ACCOUNT TYPES
-- =============================================================================

ALTER TYPE public.financial_account_type ADD VALUE IF NOT EXISTS 'mobile_money';
ALTER TYPE public.financial_account_type ADD VALUE IF NOT EXISTS 'topup_card';

-- =============================================================================
-- 2. HOUSEHOLD, MEMBER, ACCOUNT & EXPENSE COLUMNS
-- =============================================================================

ALTER TABLE public.households
  ADD COLUMN IF NOT EXISTS country_code text NOT NULL DEFAULT 'TZ',
  ADD COLUMN IF NOT EXISTS require_bank_charges boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS hidden_features jsonb NOT NULL DEFAULT '{"hide_crypto": false, "hide_fx": false, "hidden_sections": []}'::jsonb;

ALTER TABLE public.household_members
  ADD COLUMN IF NOT EXISTS is_super_admin boolean NOT NULL DEFAULT false;

UPDATE public.household_members hm
SET is_super_admin = true
FROM public.households h
WHERE h.id = hm.household_id
  AND h.created_by = hm.user_id
  AND hm.is_super_admin = false;

ALTER TABLE public.financial_accounts
  ADD COLUMN IF NOT EXISTS is_hidden_by_super_admin boolean NOT NULL DEFAULT false;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS fee_amount numeric(20, 8) NOT NULL DEFAULT 0;

-- =============================================================================
-- 3. SUPER ADMIN HELPER, COLUMN GUARDS & RLS VISIBILITY ENFORCEMENT
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_household_super_admin(p_household_id uuid)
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
      AND hm.is_super_admin = true
  )
  OR EXISTS (
    SELECT 1
    FROM public.households h
    WHERE h.id = p_household_id
      AND h.created_by = auth.uid()
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_household_super_admin(uuid) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.is_household_super_admin(uuid) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.is_household_super_admin(uuid) TO authenticated;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.guard_household_super_admin_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Allow privileged migrations / service_role (no JWT user)
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.hidden_features IS DISTINCT FROM OLD.hidden_features
     AND NOT public.is_household_super_admin(OLD.id)
  THEN
    RAISE EXCEPTION 'Only the Super Admin can change hidden feature visibility settings.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_account_super_admin_columns()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RETURN NEW;
  END IF;

  IF NEW.is_hidden_by_super_admin IS DISTINCT FROM OLD.is_hidden_by_super_admin
     AND NOT public.is_household_super_admin(OLD.household_id)
  THEN
    RAISE EXCEPTION 'Only the Super Admin can hide or reveal accounts.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.guard_household_super_admin_columns() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.guard_account_super_admin_columns() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.guard_household_super_admin_columns() FROM anon;
    REVOKE EXECUTE ON FUNCTION public.guard_account_super_admin_columns() FROM anon;
  END IF;
END $$;

CREATE OR REPLACE TRIGGER trg_guard_household_super_admin_columns
  BEFORE UPDATE ON public.households
  FOR EACH ROW EXECUTE FUNCTION public.guard_household_super_admin_columns();

CREATE OR REPLACE TRIGGER trg_guard_account_super_admin_columns
  BEFORE UPDATE ON public.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION public.guard_account_super_admin_columns();

-- RLS enforcement for hidden accounts, crypto & FX
ALTER POLICY financial_accounts_select ON public.financial_accounts
  USING (
    public.is_household_member(household_id)
    AND (
      public.is_household_super_admin(household_id)
      OR (
        is_hidden_by_super_admin = false
        AND NOT (
          COALESCE(
            (SELECT (h.hidden_features ->> 'hide_crypto')::boolean FROM public.households h WHERE h.id = financial_accounts.household_id),
            false
          )
          AND (
            account_type::text = 'crypto'
            OR EXISTS (
              SELECT 1 FROM public.currencies c
              WHERE c.code = financial_accounts.currency AND c.is_crypto = true
            )
          )
        )
      )
    )
  );

ALTER POLICY exchange_rates_select ON public.exchange_rates
  USING (
    public.is_household_member(household_id)
    AND (
      public.is_household_super_admin(household_id)
      OR NOT COALESCE(
        (SELECT (h.hidden_features ->> 'hide_fx')::boolean FROM public.households h WHERE h.id = exchange_rates.household_id),
        false
      )
    )
  );

-- Idempotent UPDATE policies for expenses and spending missions
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'expenses' AND policyname = 'expenses_update'
  ) THEN
    CREATE POLICY expenses_update ON public.expenses
      FOR UPDATE TO authenticated
      USING (
        public.has_household_permission(household_id, 'manage_household')
        OR purchased_by = (select auth.uid())
      )
      WITH CHECK (
        public.has_household_permission(household_id, 'manage_household')
        OR purchased_by = (select auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'spending_missions' AND policyname = 'missions_update'
  ) THEN
    CREATE POLICY missions_update ON public.spending_missions
      FOR UPDATE TO authenticated
      USING (
        public.has_household_permission(household_id, 'manage_envelopes')
        OR custodian_user_id = (select auth.uid())
      )
      WITH CHECK (
        public.has_household_permission(household_id, 'manage_envelopes')
        OR custodian_user_id = (select auth.uid())
      );
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT UPDATE ON public.expenses TO authenticated;
    GRANT UPDATE ON public.spending_missions TO authenticated;
  END IF;
END $$;

-- =============================================================================
-- 4. UPDATE rpc_create_household TO MARK CREATOR AS SUPER ADMIN
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_create_household(
  p_name text,
  p_base_currency text DEFAULT 'TZS',
  p_budget_start_day integer DEFAULT 1,
  p_expected_salary_day integer DEFAULT 25
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_household_id uuid;
  v_pool_ledger_id uuid;
  v_start_date date;
  v_end_date date;
  v_ccy text := upper(p_base_currency);
  v_billing_ccy text;
  v_is_unlimited boolean := false;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.'; END IF;

  INSERT INTO public.profiles (id) VALUES (v_uid) ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.households (name, base_currency, budget_start_day, expected_salary_day, created_by)
  VALUES (btrim(p_name), v_ccy, p_budget_start_day, p_expected_salary_day, v_uid)
  RETURNING id INTO v_household_id;

  INSERT INTO public.household_members (household_id, user_id, role, status, is_super_admin)
  VALUES (v_household_id, v_uid, 'owner', 'active', true);

  v_billing_ccy := CASE WHEN v_ccy IN ('USD', 'TZS', 'EUR', 'GBP', 'KES') THEN v_ccy ELSE 'USD' END;
  v_is_unlimited := public.is_unlimited_user(v_uid);

  IF v_is_unlimited THEN
    INSERT INTO public.household_subscriptions (
      household_id, plan_code, status, billing_interval, billing_currency,
      provider, current_period_start, current_period_end, cancel_at_period_end
    ) VALUES (
      v_household_id, 'founder_unlimited', 'active', 'annual', v_billing_ccy,
      'manual', now(), NULL, false
    );
  ELSE
    INSERT INTO public.household_subscriptions (
      household_id, plan_code, status, billing_interval, billing_currency,
      trial_starts_at, trial_ends_at
    ) VALUES (
      v_household_id, 'household', 'trialing', 'monthly', v_billing_ccy,
      now(), now() + interval '14 days'
    );
  END IF;

  INSERT INTO public.ledger_accounts (household_id, kind, currency, name, is_system)
  VALUES (v_household_id, 'cash_pool', v_ccy, 'Monthly Cash Pool (' || v_ccy || ')', false)
  RETURNING id INTO v_pool_ledger_id;

  INSERT INTO public.financial_accounts (household_id, ledger_account_id, name, account_type, currency, opening_balance, description, is_cash_pool, created_by)
  VALUES (v_household_id, v_pool_ledger_id, 'Monthly Cash Pool', 'cash_pool', v_ccy, 0, 'Available household cash waiting to be allocated to envelopes.', true, v_uid);

  v_start_date := date_trunc('month', current_date)::date + (p_budget_start_day - 1);
  IF v_start_date > current_date THEN v_start_date := (v_start_date - interval '1 month')::date; END IF;
  v_end_date := (v_start_date + interval '1 month' - interval '1 day')::date;

  INSERT INTO public.budget_periods (household_id, name, start_date, end_date, status)
  VALUES (v_household_id, to_char(v_start_date, 'Month YYYY'), v_start_date, v_end_date, 'active');

  INSERT INTO public.notification_preferences (household_id, user_id)
  VALUES (v_household_id, v_uid) ON CONFLICT (household_id, user_id) DO NOTHING;

  IF v_is_unlimited THEN
    PERFORM public.create_notification(
      v_household_id, v_uid, 'subscription',
      'Founder Unlimited workspace activated',
      'This household has lifetime unlimited access for its members. Separate households require their own subscription.',
      '/billing', 'household_subscription', v_household_id
    );
  ELSE
    PERFORM public.create_notification(
      v_household_id, v_uid, 'subscription',
      'Welcome to your 14-day Pro trial',
      'Explore all envelopes, cash custody missions, dual-approval savings, and exports free for 14 days. Each household workspace has its own independent subscription license.',
      '/billing', 'household_subscription', v_household_id
    );
  END IF;

  PERFORM public.write_audit_log(
    v_household_id, v_uid, 'household.created', 'household', v_household_id,
    jsonb_build_object(
      'name', btrim(p_name),
      'base_currency', v_ccy,
      'plan_code', CASE WHEN v_is_unlimited THEN 'founder_unlimited' ELSE 'household' END
    )
  );

  RETURN v_household_id;
END;
$$;

-- =============================================================================
-- 5. MANDATORY BANK CHARGES ON TRANSFERS & ACCOUNT EXPENSES
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_transfer_accounts(
  p_household_id uuid,
  p_from_ledger_account_id uuid,
  p_to_ledger_account_id uuid,
  p_amount numeric,
  p_exchange_rate numeric DEFAULT NULL,
  p_fee_amount numeric DEFAULT NULL,
  p_tx_type public.ledger_tx_type DEFAULT 'account_transfer',
  p_description text DEFAULT 'Account transfer',
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_from record;
  v_to record;
  v_req_fee boolean := false;
  v_fee numeric := COALESCE(p_fee_amount, 0);
  v_dest_amount numeric;
  v_fx_from_id uuid;
  v_fx_to_id uuid;
  v_fee_id uuid;
  v_entries jsonb;
  v_existing_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'transfer_funds') THEN
    RAISE EXCEPTION 'Unauthorized: transfer_funds permission required.';
  END IF;

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT id INTO v_existing_id
    FROM public.ledger_transactions
    WHERE household_id = p_household_id AND idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  IF p_from_ledger_account_id = p_to_ledger_account_id THEN
    RAISE EXCEPTION 'Source and destination accounts must differ.';
  END IF;

  SELECT * INTO v_from FROM public.ledger_accounts
  WHERE id = p_from_ledger_account_id AND household_id = p_household_id
  FOR UPDATE;

  SELECT * INTO v_to FROM public.ledger_accounts
  WHERE id = p_to_ledger_account_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_from.id IS NULL OR v_to.id IS NULL THEN
    RAISE EXCEPTION 'Source or destination ledger account not found in household.';
  END IF;

  SELECT require_bank_charges INTO v_req_fee
  FROM public.households
  WHERE id = p_household_id;

  IF v_req_fee IS TRUE AND p_fee_amount IS NULL AND v_from.kind IN ('bank', 'cash_pool', 'crypto') THEN
    RAISE EXCEPTION 'Bank charges are required for account transfers/withdrawals (enter 0 if no fee applies).';
  END IF;

  IF v_fee < 0 THEN
    RAISE EXCEPTION 'Transfer fee cannot be negative.';
  END IF;

  IF v_from.cached_balance < (p_amount + v_fee) THEN
    RAISE EXCEPTION 'Insufficient balance in source account (available: %, required: %).',
      v_from.cached_balance, (p_amount + v_fee);
  END IF;

  IF v_from.currency = v_to.currency THEN
    v_entries := jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_to.id, 'currency', v_from.currency, 'direction', 'debit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_from.id, 'currency', v_from.currency, 'direction', 'credit', 'amount', p_amount + v_fee)
    );

    IF v_fee > 0 THEN
      v_fee_id := public.ensure_system_ledger_account(p_household_id, 'system_fee', v_from.currency);
      v_entries := v_entries || jsonb_build_array(
        jsonb_build_object('ledger_account_id', v_fee_id, 'currency', v_from.currency, 'direction', 'debit', 'amount', v_fee)
      );
    END IF;

    RETURN public.post_double_entry_tx(
      p_household_id, p_tx_type, v_from.currency, p_amount, p_description,
      v_uid, v_uid, v_entries, v_from.id, v_to.id, NULL, v_fee,
      now(), NULL, p_idempotency_key
    );
  ELSE
    IF p_exchange_rate IS NULL OR p_exchange_rate <= 0 THEN
      RAISE EXCEPTION 'An explicit positive exchange rate is required for cross-currency transfers (% -> %).',
        v_from.currency, v_to.currency;
    END IF;

    v_dest_amount := round(p_amount * p_exchange_rate, 8);
    IF v_dest_amount <= 0 THEN
      RAISE EXCEPTION 'Converted destination amount must be positive.';
    END IF;

    v_fx_from_id := public.ensure_system_ledger_account(p_household_id, 'system_fx_clearing', v_from.currency);
    v_fx_to_id := public.ensure_system_ledger_account(p_household_id, 'system_fx_clearing', v_to.currency);

    v_entries := jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_fx_from_id, 'currency', v_from.currency, 'direction', 'debit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_from.id, 'currency', v_from.currency, 'direction', 'credit', 'amount', p_amount + v_fee),
      jsonb_build_object('ledger_account_id', v_to.id, 'currency', v_to.currency, 'direction', 'debit', 'amount', v_dest_amount),
      jsonb_build_object('ledger_account_id', v_fx_to_id, 'currency', v_to.currency, 'direction', 'credit', 'amount', v_dest_amount)
    );

    IF v_fee > 0 THEN
      v_fee_id := public.ensure_system_ledger_account(p_household_id, 'system_fee', v_from.currency);
      v_entries := v_entries || jsonb_build_array(
        jsonb_build_object('ledger_account_id', v_fee_id, 'currency', v_from.currency, 'direction', 'debit', 'amount', v_fee)
      );
    END IF;

    RETURN public.post_double_entry_tx(
      p_household_id,
      'fx_conversion',
      v_from.currency,
      p_amount,
      p_description,
      v_uid,
      v_uid,
      v_entries,
      v_from.id,
      v_to.id,
      p_exchange_rate,
      v_fee,
      now(),
      NULL,
      p_idempotency_key,
      jsonb_build_object(
        'source_currency', v_from.currency,
        'source_amount', p_amount,
        'destination_currency', v_to.currency,
        'destination_amount', v_dest_amount,
        'exchange_rate', p_exchange_rate,
        'fee_amount', v_fee
      )
    );
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_record_expense_v2(
  p_household_id uuid,
  p_envelope_id uuid,
  p_amount numeric,
  p_currency text,
  p_description text,
  p_mission_id uuid DEFAULT NULL,
  p_source_ledger_account_id uuid DEFAULT NULL,
  p_merchant_name text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_payment_method text DEFAULT 'cash',
  p_occurred_at timestamptz DEFAULT now(),
  p_receipt_path text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_fee_amount numeric DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ccy text := upper(p_currency);
  v_expense_sys_id uuid;
  v_fee_sys_id uuid;
  v_clearing_id uuid;
  v_source_id uuid;
  v_target_env record;
  v_mission record;
  v_merchant_id uuid;
  v_tx_id uuid;
  v_earmark_tx_id uuid;
  v_expense_id uuid;
  v_is_wrong_env boolean := false;
  v_remaining numeric;
  v_cash_owner uuid := v_uid;
  v_cycle record;
  v_schedule record;
  v_next_due date;
  v_member record;
  v_req_fee boolean := false;
  v_fee numeric := 0;
  v_entries jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'record_expense') THEN
    RAISE EXCEPTION 'Unauthorized: record_expense permission required.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be positive.';
  END IF;

  IF p_fee_amount IS NOT NULL AND p_fee_amount < 0 THEN
    RAISE EXCEPTION 'Bank charges cannot be negative.';
  END IF;

  IF p_source_ledger_account_id IS NOT NULL THEN
    SELECT require_bank_charges INTO v_req_fee
    FROM public.households
    WHERE id = p_household_id;

    IF v_req_fee IS TRUE AND p_fee_amount IS NULL THEN
      RAISE EXCEPTION 'Bank charges are required when paying from an account (enter 0 if no fee applies).';
    END IF;
    v_fee := COALESCE(p_fee_amount, 0);
  ELSE
    v_fee := COALESCE(p_fee_amount, 0);
  END IF;

  IF p_envelope_id IS NOT NULL THEN
    SELECT e.*, la.cached_balance INTO v_target_env
    FROM public.envelopes e
    JOIN public.ledger_accounts la ON la.id = e.ledger_account_id
    WHERE e.id = p_envelope_id AND e.household_id = p_household_id;
    IF v_target_env.id IS NULL THEN
      RAISE EXCEPTION 'Envelope not found.';
    END IF;
    IF v_target_env.currency <> v_ccy THEN
      RAISE EXCEPTION 'Expense currency (%) does not match envelope currency (%).', v_ccy, v_target_env.currency;
    END IF;
  END IF;

  IF p_merchant_name IS NOT NULL AND btrim(p_merchant_name) <> '' THEN
    INSERT INTO public.merchants (household_id, name, category)
    VALUES (p_household_id, btrim(p_merchant_name), p_category)
    ON CONFLICT (household_id, name) DO UPDATE SET category = COALESCE(EXCLUDED.category, merchants.category)
    RETURNING id INTO v_merchant_id;
  END IF;

  v_expense_sys_id := public.ensure_system_ledger_account(p_household_id, 'system_expense', v_ccy);

  IF p_mission_id IS NOT NULL THEN
    SELECT * INTO v_mission FROM public.spending_missions
    WHERE id = p_mission_id AND household_id = p_household_id
    FOR UPDATE;

    IF v_mission.id IS NULL THEN
      RAISE EXCEPTION 'Spending mission not found.';
    END IF;

    v_remaining := v_mission.amount_withdrawn - v_mission.amount_spent - v_mission.amount_returned - v_mission.amount_transferred_out;
    IF p_amount > v_remaining THEN
      RAISE EXCEPTION 'Expense (%) exceeds remaining mission cash (%).', p_amount, v_remaining;
    END IF;

    v_source_id := v_mission.custody_ledger_account_id;
    v_cash_owner := v_mission.custodian_user_id;

    IF p_envelope_id IS NOT NULL AND p_envelope_id <> v_mission.source_envelope_id THEN
      v_is_wrong_env := true;
    END IF;
  ELSIF p_source_ledger_account_id IS NOT NULL THEN
    v_source_id := p_source_ledger_account_id;
  ELSIF p_envelope_id IS NOT NULL THEN
    v_source_id := v_target_env.ledger_account_id;
  ELSE
    SELECT fa.ledger_account_id INTO v_source_id
    FROM public.financial_accounts fa
    WHERE fa.household_id = p_household_id
      AND fa.currency = v_ccy
      AND fa.is_archived = false
    ORDER BY fa.is_cash_pool DESC, fa.created_at ASC
    LIMIT 1;

    IF v_source_id IS NULL THEN
      INSERT INTO public.ledger_accounts (household_id, kind, currency, name, is_system)
      VALUES (p_household_id, 'bank', v_ccy, 'Cash (' || v_ccy || ')', false)
      RETURNING id INTO v_source_id;

      INSERT INTO public.financial_accounts (
        household_id, ledger_account_id, name, account_type, currency,
        opening_balance, description, is_cash_pool, created_by
      ) VALUES (
        p_household_id, v_source_id, 'Cash (' || v_ccy || ')', 'cash_in_hand', v_ccy,
        0, 'Auto-created wallet for ' || v_ccy || ' direct expenses.', false, v_uid
      );
    END IF;
  END IF;

  -- Build balanced double-entry lines (including bank charges if > 0)
  v_entries := jsonb_build_array(
    jsonb_build_object('ledger_account_id', v_expense_sys_id, 'currency', v_ccy, 'direction', 'debit', 'amount', p_amount),
    jsonb_build_object('ledger_account_id', v_source_id, 'currency', v_ccy, 'direction', 'credit', 'amount', p_amount + v_fee)
  );

  IF v_fee > 0 THEN
    v_fee_sys_id := public.ensure_system_ledger_account(p_household_id, 'system_fee', v_ccy);
    v_entries := v_entries || jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_fee_sys_id, 'currency', v_ccy, 'direction', 'debit', 'amount', v_fee)
    );
  END IF;

  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'expense',
    v_ccy,
    p_amount,
    p_description,
    v_uid,
    v_cash_owner,
    v_entries,
    v_source_id,
    v_expense_sys_id,
    NULL,
    v_fee,
    p_occurred_at,
    NULL,
    p_idempotency_key,
    jsonb_build_object(
      'envelope_id', p_envelope_id,
      'mission_id', p_mission_id,
      'is_wrong_envelope', v_is_wrong_env,
      'fee_amount', v_fee
    )
  );

  INSERT INTO public.expenses (
    household_id, transaction_id, envelope_id, mission_id, merchant_id, merchant_name,
    category, amount, fee_amount, currency, payment_method, purchased_by, cash_owner_user_id,
    description, receipt_path, is_wrong_envelope, occurred_at
  ) VALUES (
    p_household_id, v_tx_id, p_envelope_id, p_mission_id, v_merchant_id, p_merchant_name,
    p_category, p_amount, v_fee, v_ccy, p_payment_method, v_uid, v_cash_owner,
    p_description, p_receipt_path, v_is_wrong_env, p_occurred_at
  )
  RETURNING id INTO v_expense_id;

  IF p_mission_id IS NOT NULL THEN
    v_remaining := v_remaining - p_amount;
    UPDATE public.spending_missions
    SET amount_spent = amount_spent + p_amount,
        status = CASE WHEN v_remaining <= 0 THEN 'settled'::public.mission_status ELSE 'partially_settled'::public.mission_status END,
        settled_at = CASE WHEN v_remaining <= 0 THEN now() ELSE settled_at END,
        updated_at = now()
    WHERE id = p_mission_id;
  END IF;

  IF v_is_wrong_env THEN
    v_clearing_id := public.ensure_system_ledger_account(p_household_id, 'system_reimbursement_clearing', v_ccy);

    v_earmark_tx_id := public.post_double_entry_tx(
      p_household_id,
      'reimbursement_earmark',
      v_ccy,
      p_amount,
      'Reimbursement obligation: ' || v_target_env.name || ' -> source envelope for ' || p_description,
      v_uid,
      v_cash_owner,
      jsonb_build_array(
        jsonb_build_object('ledger_account_id', v_clearing_id, 'currency', v_ccy, 'direction', 'debit', 'amount', p_amount),
        jsonb_build_object('ledger_account_id', v_target_env.ledger_account_id, 'currency', v_ccy, 'direction', 'credit', 'amount', p_amount)
      ),
      v_target_env.ledger_account_id,
      v_clearing_id,
      NULL,
      0,
      p_occurred_at,
      v_tx_id,
      CASE WHEN p_idempotency_key IS NOT NULL THEN p_idempotency_key || '_earmark' ELSE NULL END
    );

    INSERT INTO public.reimbursements (
      household_id, mission_id, expense_id, from_envelope_id, to_envelope_id,
      responsible_user_id, currency, amount, status, earmark_transaction_id, notes
    ) VALUES (
      p_household_id, p_mission_id, v_expense_id, p_envelope_id, v_mission.source_envelope_id,
      v_cash_owner, v_ccy, p_amount, 'pending', v_earmark_tx_id,
      'Auto-created from wrong-envelope spending: ' || p_description
    );

    PERFORM public.create_notification(
      p_household_id, v_cash_owner, 'reimbursement',
      'Reimbursement required',
      'Expense "' || p_description || '" (' || p_amount || ' ' || v_ccy || ') was recorded against ' || v_target_env.name || ' using another envelope''s cash advance.',
      '/custody', 'expense', v_expense_id
    );
  END IF;

  IF p_envelope_id IS NOT NULL THEN
    IF v_target_env.scheduled_funding_enabled THEN
      SELECT * INTO v_cycle
      FROM public.scheduled_payment_cycles
      WHERE envelope_id = v_target_env.id
        AND status IN ('upcoming', 'overdue')
        AND p_amount >= (target_amount * 0.9)
      ORDER BY due_date ASC
      LIMIT 1
      FOR UPDATE;

      IF v_cycle.id IS NOT NULL THEN
        UPDATE public.scheduled_payment_cycles
        SET status = 'completed',
            paid_expense_id = v_expense_id,
            paid_at = p_occurred_at
        WHERE id = v_cycle.id;

        SELECT * INTO v_schedule
        FROM public.envelope_funding_schedules
        WHERE id = v_cycle.schedule_id
        FOR UPDATE;

        IF v_schedule.id IS NOT NULL THEN
          v_next_due := CASE v_schedule.payment_interval
            WHEN 'monthly' THEN (v_cycle.due_date + interval '1 month')::date
            WHEN 'quarterly' THEN (v_cycle.due_date + interval '3 months')::date
            WHEN 'semiannual' THEN (v_cycle.due_date + interval '6 months')::date
            WHEN 'yearly' THEN (v_cycle.due_date + interval '1 year')::date
            WHEN 'custom' THEN (v_cycle.due_date + make_interval(months => COALESCE(v_schedule.custom_interval_months, 1)))::date
            ELSE (v_cycle.due_date + interval '1 year')::date
          END;

          UPDATE public.envelope_funding_schedules
          SET next_payment_date = v_next_due,
              funding_start_date = v_cycle.due_date,
              updated_at = now()
          WHERE id = v_schedule.id;

          INSERT INTO public.scheduled_payment_cycles (
            household_id, envelope_id, schedule_id, due_date, target_amount, currency, status
          ) VALUES (
            p_household_id, v_target_env.id, v_schedule.id, v_next_due,
            v_schedule.target_payment_amount, v_ccy, 'upcoming'
          );

          FOR v_member IN
            SELECT user_id FROM public.household_members
            WHERE household_id = p_household_id AND status = 'active'
          LOOP
            PERFORM public.create_notification(
              p_household_id, v_member.user_id, 'scheduled_payment',
              'Next payment cycle created',
              v_target_env.name || ' payment completed. Next cycle due ' || v_next_due::text || ' (' || v_schedule.target_payment_amount || ' ' || v_ccy || ').',
              '/envelopes/' || v_target_env.id::text, 'envelope', v_target_env.id
            );
          END LOOP;
        END IF;
      END IF;
    END IF;
  END IF;

  RETURN v_expense_id;
END;
$$;

-- =============================================================================
-- 6. SAFE DELETE / ARCHIVE / REVERSE / CANCEL RPCs
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_delete_or_archive_account(
  p_household_id uuid,
  p_account_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_acc record;
  v_bal numeric;
  v_entry_count integer;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'manage_accounts') THEN
    RAISE EXCEPTION 'Unauthorized: manage_accounts permission required.';
  END IF;

  SELECT fa.*, la.cached_balance INTO v_acc
  FROM public.financial_accounts fa
  JOIN public.ledger_accounts la ON la.id = fa.ledger_account_id
  WHERE fa.id = p_account_id AND fa.household_id = p_household_id
  FOR UPDATE;

  IF v_acc.id IS NULL THEN
    RAISE EXCEPTION 'Account not found.';
  END IF;

  IF v_acc.is_cash_pool IS TRUE THEN
    RAISE EXCEPTION 'The Monthly Cash Pool cannot be deleted or archived.';
  END IF;

  v_bal := COALESCE(v_acc.cached_balance, 0);
  SELECT count(*)::integer INTO v_entry_count
  FROM public.ledger_entries
  WHERE ledger_account_id = v_acc.ledger_account_id;

  IF v_entry_count = 0 AND v_bal = 0 THEN
    DELETE FROM public.financial_accounts WHERE id = p_account_id;
    DELETE FROM public.ledger_accounts WHERE id = v_acc.ledger_account_id;
    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'account.deleted', 'financial_account', p_account_id,
      jsonb_build_object('name', v_acc.name, 'currency', v_acc.currency)
    );
    RETURN 'deleted';
  ELSE
    UPDATE public.financial_accounts SET is_archived = true, updated_at = now() WHERE id = p_account_id;
    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'account.archived', 'financial_account', p_account_id,
      jsonb_build_object('name', v_acc.name, 'balance', v_bal)
    );
    RETURN 'archived';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_delete_or_archive_envelope(
  p_household_id uuid,
  p_envelope_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_env record;
  v_entry_count integer;
  v_mission_count integer;
  v_expense_count integer;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'manage_envelopes') THEN
    RAISE EXCEPTION 'Unauthorized: manage_envelopes permission required.';
  END IF;

  SELECT e.*, la.cached_balance INTO v_env
  FROM public.envelopes e
  JOIN public.ledger_accounts la ON la.id = e.ledger_account_id
  WHERE e.id = p_envelope_id AND e.household_id = p_household_id
  FOR UPDATE;

  IF v_env.id IS NULL THEN
    RAISE EXCEPTION 'Envelope not found.';
  END IF;

  IF COALESCE(v_env.cached_balance, 0) <> 0 THEN
    RAISE EXCEPTION 'Envelope still has a non-zero balance (% %). Transfer or return it before deleting or archiving.', v_env.cached_balance, v_env.currency;
  END IF;

  SELECT count(*)::integer INTO v_entry_count FROM public.ledger_entries WHERE ledger_account_id = v_env.ledger_account_id;
  SELECT count(*)::integer INTO v_mission_count FROM public.spending_missions WHERE source_envelope_id = p_envelope_id;
  SELECT count(*)::integer INTO v_expense_count FROM public.expenses WHERE envelope_id = p_envelope_id;

  IF v_entry_count = 0 AND v_mission_count = 0 AND v_expense_count = 0 THEN
    DELETE FROM public.envelopes WHERE id = p_envelope_id;
    DELETE FROM public.ledger_accounts WHERE id = v_env.ledger_account_id;
    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'envelope.deleted', 'envelope', p_envelope_id,
      jsonb_build_object('name', v_env.name, 'currency', v_env.currency)
    );
    RETURN 'deleted';
  ELSE
    UPDATE public.envelopes SET status = 'archived', updated_at = now() WHERE id = p_envelope_id;
    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'envelope.archived', 'envelope', p_envelope_id,
      jsonb_build_object('name', v_env.name)
    );
    RETURN 'archived';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_delete_or_archive_savings_account(
  p_household_id uuid,
  p_savings_account_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sav record;
  v_entry_count integer;
  v_req_count integer;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'manage_savings') THEN
    RAISE EXCEPTION 'Unauthorized: manage_savings permission required.';
  END IF;

  SELECT sa.*, la.cached_balance INTO v_sav
  FROM public.savings_accounts sa
  JOIN public.ledger_accounts la ON la.id = sa.ledger_account_id
  WHERE sa.id = p_savings_account_id AND sa.household_id = p_household_id
  FOR UPDATE;

  IF v_sav.id IS NULL THEN
    RAISE EXCEPTION 'Savings account not found.';
  END IF;

  IF COALESCE(v_sav.cached_balance, 0) <> 0 THEN
    RAISE EXCEPTION 'Savings account still has a balance (% %). Withdraw funds through the approval workflow first.', v_sav.cached_balance, v_sav.currency;
  END IF;

  SELECT count(*)::integer INTO v_entry_count FROM public.ledger_entries WHERE ledger_account_id = v_sav.ledger_account_id;
  SELECT count(*)::integer INTO v_req_count FROM public.savings_withdrawal_requests WHERE savings_account_id = p_savings_account_id;

  IF v_entry_count = 0 AND v_req_count = 0 THEN
    DELETE FROM public.savings_accounts WHERE id = p_savings_account_id;
    DELETE FROM public.ledger_accounts WHERE id = v_sav.ledger_account_id;
    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'savings.deleted', 'savings_account', p_savings_account_id,
      jsonb_build_object('name', v_sav.name, 'currency', v_sav.currency)
    );
    RETURN 'deleted';
  ELSE
    UPDATE public.savings_accounts SET is_archived = true, updated_at = now() WHERE id = p_savings_account_id;
    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'savings.archived', 'savings_account', p_savings_account_id,
      jsonb_build_object('name', v_sav.name)
    );
    RETURN 'archived';
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_delete_or_reverse_expense(
  p_household_id uuid,
  p_expense_id uuid,
  p_reason text DEFAULT 'Expense removed by user'
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_exp record;
BEGIN
  SELECT * INTO v_exp
  FROM public.expenses
  WHERE id = p_expense_id AND household_id = p_household_id;

  IF v_exp.id IS NULL THEN
    RAISE EXCEPTION 'Expense not found.';
  END IF;

  IF v_uid IS NULL OR NOT (
    public.has_household_permission(p_household_id, 'manage_household')
    OR (public.has_household_permission(p_household_id, 'record_expense') AND v_exp.purchased_by = v_uid)
  ) THEN
    RAISE EXCEPTION 'Unauthorized: only an admin or the purchaser can reverse this expense.';
  END IF;

  RETURN public.rpc_reverse_transaction(
    p_household_id,
    v_exp.transaction_id,
    COALESCE(NULLIF(btrim(p_reason), ''), 'Expense removed by user'),
    'rev_exp_' || p_expense_id::text
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_cancel_spending_mission(
  p_household_id uuid,
  p_mission_id uuid
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mis record;
BEGIN
  SELECT * INTO v_mis
  FROM public.spending_missions
  WHERE id = p_mission_id AND household_id = p_household_id;

  IF v_mis.id IS NULL THEN
    RAISE EXCEPTION 'Spending mission not found.';
  END IF;

  IF v_uid IS NULL OR NOT (
    public.has_household_permission(p_household_id, 'manage_envelopes')
    OR v_mis.custodian_user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'Unauthorized: only an admin or the custodian can cancel this mission.';
  END IF;

  IF v_mis.amount_spent > 0 OR v_mis.amount_returned > 0 OR v_mis.amount_transferred_out > 0 THEN
    RAISE EXCEPTION 'This mission already has recorded activity. Return any remaining cash to settle it instead.';
  END IF;

  RETURN public.rpc_return_mission_cash(
    p_household_id,
    p_mission_id,
    v_mis.amount_withdrawn,
    false,
    'cancel_mis_' || p_mission_id::text
  );
END;
$$;

-- Tighten function execution privileges
REVOKE EXECUTE ON FUNCTION public.rpc_transfer_accounts(uuid, uuid, uuid, numeric, numeric, numeric, public.ledger_tx_type, text, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.rpc_record_expense_v2(uuid, uuid, numeric, text, text, uuid, uuid, text, text, text, timestamptz, text, text, numeric) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.rpc_delete_or_archive_account(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.rpc_delete_or_archive_envelope(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.rpc_delete_or_archive_savings_account(uuid, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.rpc_delete_or_reverse_expense(uuid, uuid, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.rpc_cancel_spending_mission(uuid, uuid) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_transfer_accounts(uuid, uuid, uuid, numeric, numeric, numeric, public.ledger_tx_type, text, text) FROM anon;
    REVOKE EXECUTE ON FUNCTION public.rpc_record_expense_v2(uuid, uuid, numeric, text, text, uuid, uuid, text, text, text, timestamptz, text, text, numeric) FROM anon;
    REVOKE EXECUTE ON FUNCTION public.rpc_delete_or_archive_account(uuid, uuid) FROM anon;
    REVOKE EXECUTE ON FUNCTION public.rpc_delete_or_archive_envelope(uuid, uuid) FROM anon;
    REVOKE EXECUTE ON FUNCTION public.rpc_delete_or_archive_savings_account(uuid, uuid) FROM anon;
    REVOKE EXECUTE ON FUNCTION public.rpc_delete_or_reverse_expense(uuid, uuid, text) FROM anon;
    REVOKE EXECUTE ON FUNCTION public.rpc_cancel_spending_mission(uuid, uuid) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_transfer_accounts(uuid, uuid, uuid, numeric, numeric, numeric, public.ledger_tx_type, text, text) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_record_expense_v2(uuid, uuid, numeric, text, text, uuid, uuid, text, text, text, timestamptz, text, text, numeric) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_delete_or_archive_account(uuid, uuid) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_delete_or_archive_envelope(uuid, uuid) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_delete_or_archive_savings_account(uuid, uuid) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_delete_or_reverse_expense(uuid, uuid, text) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_cancel_spending_mission(uuid, uuid) TO authenticated;
  END IF;
END $$;
