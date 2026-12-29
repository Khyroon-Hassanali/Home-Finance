-- Vellum Migration 0022 (Wave 2): Debts/Loans/IOUs, Net Worth Snapshots,
-- Smart Categorization Rules, Credit Card Reserve Workflow & Planned Purchases.
-- Strictly additive DDL — zero destructive DROP statements.

-- =============================================================================
-- 1. CREDIT CARD ACCOUNT TYPE & RESERVE ENVELOPE LINK
-- =============================================================================

ALTER TYPE public.financial_account_type ADD VALUE IF NOT EXISTS 'credit_card';

ALTER TABLE public.financial_accounts
  ADD COLUMN IF NOT EXISTS credit_card_reserve_envelope_id uuid
    REFERENCES public.envelopes(id) ON DELETE SET NULL;

-- =============================================================================
-- 2. DEBTS, LOANS & IOUS
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.debts_and_ious (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  direction text NOT NULL CHECK (direction IN ('owed_by_us', 'owed_to_us')),
  debt_type text NOT NULL DEFAULT 'personal_loan'
    CHECK (debt_type IN ('mortgage', 'car_loan', 'credit_card', 'personal_loan', 'family_loan', 'salary_advance', 'iou', 'other')),
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  counterparty text,
  currency text NOT NULL,
  original_amount numeric(20, 8) NOT NULL CHECK (original_amount > 0),
  current_balance numeric(20, 8) NOT NULL CHECK (current_balance >= 0),
  interest_rate_apr numeric(8, 4) NOT NULL DEFAULT 0 CHECK (interest_rate_apr >= 0),
  minimum_payment numeric(20, 8) NOT NULL DEFAULT 0 CHECK (minimum_payment >= 0),
  due_day integer CHECK (due_day IS NULL OR (due_day >= 1 AND due_day <= 31)),
  linked_envelope_id uuid REFERENCES public.envelopes(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paid_off', 'archived')),
  notes text,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_debts_household_dir_status
  ON public.debts_and_ious (household_id, direction, status);

ALTER TABLE public.debts_and_ious ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='debts_and_ious' AND policyname='debts_select') THEN
    CREATE POLICY debts_select ON public.debts_and_ious
      FOR SELECT TO authenticated
      USING (public.is_household_member(household_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='debts_and_ious' AND policyname='debts_insert') THEN
    CREATE POLICY debts_insert ON public.debts_and_ious
      FOR INSERT TO authenticated
      WITH CHECK (
        (public.has_household_permission(household_id, 'manage_accounts') OR public.has_household_permission(household_id, 'record_expense'))
        AND created_by = (select auth.uid())
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='debts_and_ious' AND policyname='debts_update') THEN
    CREATE POLICY debts_update ON public.debts_and_ious
      FOR UPDATE TO authenticated
      USING (public.has_household_permission(household_id, 'manage_accounts') OR public.has_household_permission(household_id, 'record_expense'))
      WITH CHECK (public.has_household_permission(household_id, 'manage_accounts') OR public.has_household_permission(household_id, 'record_expense'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='debts_and_ious' AND policyname='debts_delete') THEN
    CREATE POLICY debts_delete ON public.debts_and_ious
      FOR DELETE TO authenticated
      USING (public.has_household_permission(household_id, 'manage_accounts') OR public.has_household_permission(household_id, 'record_expense'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.debt_payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  debt_id uuid NOT NULL REFERENCES public.debts_and_ious(id) ON DELETE CASCADE,
  ledger_transaction_id uuid REFERENCES public.ledger_transactions(id),
  amount numeric(20, 8) NOT NULL CHECK (amount > 0),
  principal_amount numeric(20, 8) NOT NULL CHECK (principal_amount >= 0),
  interest_amount numeric(20, 8) NOT NULL DEFAULT 0 CHECK (interest_amount >= 0),
  currency text NOT NULL,
  paid_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  recorded_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_debt_payments_debt
  ON public.debt_payments (household_id, debt_id, paid_at DESC);

ALTER TABLE public.debt_payments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='debt_payments' AND policyname='debt_payments_select') THEN
    CREATE POLICY debt_payments_select ON public.debt_payments
      FOR SELECT TO authenticated
      USING (public.is_household_member(household_id));
  END IF;
END $$;

-- =============================================================================
-- 3. NET WORTH SNAPSHOTS
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.net_worth_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  snapshot_month date NOT NULL,
  base_currency text NOT NULL,
  fiat_assets numeric(20, 4) NOT NULL DEFAULT 0,
  envelope_assets numeric(20, 4) NOT NULL DEFAULT 0,
  savings_assets numeric(20, 4) NOT NULL DEFAULT 0,
  other_assets numeric(20, 4) NOT NULL DEFAULT 0,
  crypto_assets numeric(20, 4) NOT NULL DEFAULT 0,
  receivables numeric(20, 4) NOT NULL DEFAULT 0,
  total_liabilities numeric(20, 4) NOT NULL DEFAULT 0,
  net_worth numeric(20, 4) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, snapshot_month)
);

ALTER TABLE public.net_worth_snapshots ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='net_worth_snapshots' AND policyname='nw_select') THEN
    CREATE POLICY nw_select ON public.net_worth_snapshots
      FOR SELECT TO authenticated USING (public.is_household_member(household_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='net_worth_snapshots' AND policyname='nw_insert') THEN
    CREATE POLICY nw_insert ON public.net_worth_snapshots
      FOR INSERT TO authenticated WITH CHECK (public.is_household_member(household_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='net_worth_snapshots' AND policyname='nw_update') THEN
    CREATE POLICY nw_update ON public.net_worth_snapshots
      FOR UPDATE TO authenticated
      USING (public.is_household_member(household_id))
      WITH CHECK (public.is_household_member(household_id));
  END IF;
END $$;

-- =============================================================================
-- 4. SMART CATEGORIZATION RULES
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.categorization_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  match_field text NOT NULL DEFAULT 'any' CHECK (match_field IN ('merchant', 'description', 'any')),
  match_pattern text NOT NULL CHECK (length(btrim(match_pattern)) > 0),
  envelope_id uuid REFERENCES public.envelopes(id) ON DELETE SET NULL,
  category text,
  icon text,
  tags text[] NOT NULL DEFAULT '{}'::text[],
  priority integer NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_cat_rules_household
  ON public.categorization_rules (household_id, is_active, priority DESC);

ALTER TABLE public.categorization_rules ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='categorization_rules' AND policyname='cat_rules_select') THEN
    CREATE POLICY cat_rules_select ON public.categorization_rules
      FOR SELECT TO authenticated USING (public.is_household_member(household_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='categorization_rules' AND policyname='cat_rules_insert') THEN
    CREATE POLICY cat_rules_insert ON public.categorization_rules
      FOR INSERT TO authenticated
      WITH CHECK (
        (public.has_household_permission(household_id, 'manage_envelopes') OR public.has_household_permission(household_id, 'record_expense'))
        AND created_by = (select auth.uid())
      );
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='categorization_rules' AND policyname='cat_rules_update') THEN
    CREATE POLICY cat_rules_update ON public.categorization_rules
      FOR UPDATE TO authenticated
      USING (public.has_household_permission(household_id, 'manage_envelopes') OR public.has_household_permission(household_id, 'record_expense'))
      WITH CHECK (public.has_household_permission(household_id, 'manage_envelopes') OR public.has_household_permission(household_id, 'record_expense'));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='categorization_rules' AND policyname='cat_rules_delete') THEN
    CREATE POLICY cat_rules_delete ON public.categorization_rules
      FOR DELETE TO authenticated
      USING (public.has_household_permission(household_id, 'manage_envelopes') OR public.has_household_permission(household_id, 'record_expense'));
  END IF;
END $$;

-- =============================================================================
-- 5. SHARED HOUSEHOLD PLANNED PURCHASES / WISHLISTS
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.planned_purchases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  estimated_amount numeric(20, 8) NOT NULL CHECK (estimated_amount > 0),
  currency text NOT NULL,
  envelope_id uuid REFERENCES public.envelopes(id) ON DELETE SET NULL,
  priority text NOT NULL DEFAULT 'important' CHECK (priority IN ('essential', 'important', 'optional')),
  status text NOT NULL DEFAULT 'proposed' CHECK (status IN ('proposed', 'approved', 'purchased', 'declined')),
  url text,
  notes text,
  proposed_by uuid NOT NULL REFERENCES auth.users(id),
  approved_by uuid REFERENCES auth.users(id),
  purchased_expense_id uuid REFERENCES public.expenses(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_planned_purchases_household
  ON public.planned_purchases (household_id, status);

ALTER TABLE public.planned_purchases ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='planned_purchases' AND policyname='pp_select') THEN
    CREATE POLICY pp_select ON public.planned_purchases
      FOR SELECT TO authenticated USING (public.is_household_member(household_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='planned_purchases' AND policyname='pp_insert') THEN
    CREATE POLICY pp_insert ON public.planned_purchases
      FOR INSERT TO authenticated
      WITH CHECK (public.is_household_member(household_id) AND proposed_by = (select auth.uid()));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='planned_purchases' AND policyname='pp_update') THEN
    CREATE POLICY pp_update ON public.planned_purchases
      FOR UPDATE TO authenticated
      USING (public.is_household_member(household_id))
      WITH CHECK (public.is_household_member(household_id));
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='planned_purchases' AND policyname='pp_delete') THEN
    CREATE POLICY pp_delete ON public.planned_purchases
      FOR DELETE TO authenticated
      USING (public.is_household_member(household_id));
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.debts_and_ious TO authenticated;
    GRANT SELECT ON public.debt_payments TO authenticated;
    GRANT SELECT, INSERT, UPDATE ON public.net_worth_snapshots TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.categorization_rules TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.planned_purchases TO authenticated;
  END IF;
END $$;

-- =============================================================================
-- 6. RPC: RECORD DEBT PAYMENT OR IOU REPAYMENT
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_record_debt_payment(
  p_household_id uuid,
  p_debt_id uuid,
  p_amount numeric,
  p_interest_amount numeric DEFAULT 0,
  p_source_envelope_id uuid DEFAULT NULL,
  p_account_id uuid DEFAULT NULL,
  p_fee_amount numeric DEFAULT 0,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_debt record;
  v_interest numeric := COALESCE(p_interest_amount, 0);
  v_principal numeric;
  v_src_ledger_id uuid;
  v_dest_acc_id uuid;
  v_dest_ledger_id uuid;
  v_income_sys_id uuid;
  v_tx_id uuid;
  v_exp_id uuid;
  v_payment_id uuid;
  v_new_bal numeric;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized: household membership required.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  IF v_interest < 0 OR v_interest > p_amount THEN
    RAISE EXCEPTION 'Interest amount must be between 0 and total payment amount.';
  END IF;

  SELECT * INTO v_debt
  FROM public.debts_and_ious
  WHERE id = p_debt_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_debt.id IS NULL THEN
    RAISE EXCEPTION 'Debt / IOU not found.';
  END IF;

  v_principal := p_amount - v_interest;

  IF v_debt.direction = 'owed_by_us' THEN
    IF NOT public.has_household_permission(p_household_id, 'record_expense') THEN
      RAISE EXCEPTION 'Unauthorized: record_expense permission required.';
    END IF;

    IF p_account_id IS NOT NULL THEN
      SELECT ledger_account_id INTO v_src_ledger_id
      FROM public.financial_accounts
      WHERE id = p_account_id AND household_id = p_household_id;
    END IF;

    v_exp_id := public.rpc_record_expense_v2(
      p_household_id,
      COALESCE(p_source_envelope_id, v_debt.linked_envelope_id),
      p_amount,
      v_debt.currency,
      'Debt payment: ' || v_debt.name,
      NULL,
      v_src_ledger_id,
      v_debt.counterparty,
      'Debt Payment',
      'bank_transfer',
      now(),
      NULL,
      p_idempotency_key,
      COALESCE(p_fee_amount, 0)
    );

    SELECT transaction_id INTO v_tx_id FROM public.expenses WHERE id = v_exp_id;
  ELSE
    IF NOT (
      public.has_household_permission(p_household_id, 'record_income')
      OR public.has_household_permission(p_household_id, 'record_expense')
    ) THEN
      RAISE EXCEPTION 'Unauthorized: record_income or record_expense permission required.';
    END IF;

    IF p_account_id IS NOT NULL THEN
      SELECT id, ledger_account_id INTO v_dest_acc_id, v_dest_ledger_id
      FROM public.financial_accounts
      WHERE id = p_account_id AND household_id = p_household_id AND currency = v_debt.currency;
    ELSE
      SELECT id, ledger_account_id INTO v_dest_acc_id, v_dest_ledger_id
      FROM public.financial_accounts
      WHERE household_id = p_household_id AND currency = v_debt.currency AND is_archived = false
      ORDER BY is_cash_pool DESC, created_at ASC
      LIMIT 1;
    END IF;

    IF v_dest_ledger_id IS NULL THEN
      RAISE EXCEPTION 'No matching % account found to receive IOU repayment.', v_debt.currency;
    END IF;

    v_income_sys_id := public.ensure_system_ledger_account(p_household_id, 'system_income', v_debt.currency);

    v_tx_id := public.post_double_entry_tx(
      p_household_id,
      'income',
      v_debt.currency,
      p_amount,
      'IOU repayment received: ' || v_debt.name,
      v_uid,
      v_uid,
      jsonb_build_array(
        jsonb_build_object('ledger_account_id', v_dest_ledger_id, 'currency', v_debt.currency, 'direction', 'debit', 'amount', p_amount),
        jsonb_build_object('ledger_account_id', v_income_sys_id, 'currency', v_debt.currency, 'direction', 'credit', 'amount', p_amount)
      ),
      v_income_sys_id,
      v_dest_ledger_id,
      NULL,
      0,
      now(),
      NULL,
      p_idempotency_key,
      jsonb_build_object('debt_id', v_debt.id, 'iou_repayment', true)
    );
  END IF;

  v_new_bal := GREATEST(0, v_debt.current_balance - v_principal);

  UPDATE public.debts_and_ious
  SET current_balance = v_new_bal,
      status = CASE WHEN v_new_bal = 0 THEN 'paid_off' ELSE status END,
      updated_at = now()
  WHERE id = v_debt.id;

  INSERT INTO public.debt_payments (
    household_id, debt_id, ledger_transaction_id, amount,
    principal_amount, interest_amount, currency, notes, recorded_by
  ) VALUES (
    p_household_id, v_debt.id, v_tx_id, p_amount,
    v_principal, v_interest, v_debt.currency, NULLIF(btrim(p_notes), ''), v_uid
  )
  RETURNING id INTO v_payment_id;

  RETURN v_payment_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rpc_record_debt_payment(uuid, uuid, numeric, numeric, uuid, uuid, numeric, text, text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_record_debt_payment(uuid, uuid, numeric, numeric, uuid, uuid, numeric, text, text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_record_debt_payment(uuid, uuid, numeric, numeric, uuid, uuid, numeric, text, text) TO authenticated;
  END IF;
END $$;

-- =============================================================================
-- 7. RPC: CREDIT CARD ENVELOPE RESERVE SPEND (YNAB-STYLE)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_record_credit_card_spend(
  p_household_id uuid,
  p_credit_card_account_id uuid,
  p_spending_envelope_id uuid,
  p_reserve_envelope_id uuid,
  p_amount numeric,
  p_description text,
  p_merchant_name text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_card record;
  v_spend_env record;
  v_res_env record;
  v_expense_sys_id uuid;
  v_merchant_id uuid;
  v_tx_id uuid;
  v_expense_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'record_expense') THEN
    RAISE EXCEPTION 'Unauthorized: record_expense permission required.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Amount must be greater than zero.';
  END IF;

  IF p_spending_envelope_id = p_reserve_envelope_id THEN
    RAISE EXCEPTION 'Spending envelope and credit card reserve envelope must differ.';
  END IF;

  SELECT * INTO v_card
  FROM public.financial_accounts
  WHERE id = p_credit_card_account_id AND household_id = p_household_id;
  IF v_card.id IS NULL THEN
    RAISE EXCEPTION 'Credit card account not found.';
  END IF;

  SELECT * INTO v_spend_env
  FROM public.envelopes
  WHERE id = p_spending_envelope_id AND household_id = p_household_id;
  IF v_spend_env.id IS NULL THEN
    RAISE EXCEPTION 'Spending envelope not found.';
  END IF;

  SELECT * INTO v_res_env
  FROM public.envelopes
  WHERE id = p_reserve_envelope_id AND household_id = p_household_id;
  IF v_res_env.id IS NULL THEN
    RAISE EXCEPTION 'Credit card reserve envelope not found.';
  END IF;

  IF v_spend_env.currency <> v_card.currency OR v_res_env.currency <> v_card.currency THEN
    RAISE EXCEPTION 'All accounts and envelopes must share currency %.', v_card.currency;
  END IF;

  v_expense_sys_id := public.ensure_system_ledger_account(p_household_id, 'system_expense', v_card.currency);

  IF p_merchant_name IS NOT NULL AND btrim(p_merchant_name) <> '' THEN
    INSERT INTO public.merchants (household_id, name)
    VALUES (p_household_id, btrim(p_merchant_name))
    ON CONFLICT (household_id, name) DO NOTHING;

    SELECT id INTO v_merchant_id
    FROM public.merchants
    WHERE household_id = p_household_id AND name = btrim(p_merchant_name)
    LIMIT 1;
  END IF;

  -- Balanced 4-line double-entry transaction:
  -- 1) Record actual expense against credit card liability
  -- 2) Reserve cash from spending envelope into credit card payment envelope
  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'expense',
    v_card.currency,
    p_amount,
    p_description,
    v_uid,
    v_uid,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_expense_sys_id, 'currency', v_card.currency, 'direction', 'debit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_card.ledger_account_id, 'currency', v_card.currency, 'direction', 'credit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_res_env.ledger_account_id, 'currency', v_card.currency, 'direction', 'debit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_spend_env.ledger_account_id, 'currency', v_card.currency, 'direction', 'credit', 'amount', p_amount)
    ),
    v_card.ledger_account_id,
    v_expense_sys_id,
    NULL,
    0,
    now(),
    NULL,
    p_idempotency_key,
    jsonb_build_object(
      'credit_card_reserve', true,
      'spending_envelope_id', v_spend_env.id,
      'reserve_envelope_id', v_res_env.id
    )
  );

  INSERT INTO public.expenses (
    household_id, transaction_id, envelope_id, merchant_id, merchant_name,
    category, amount, fee_amount, currency, payment_method, purchased_by, cash_owner_user_id,
    description, is_wrong_envelope, occurred_at
  ) VALUES (
    p_household_id, v_tx_id, v_spend_env.id, v_merchant_id, NULLIF(btrim(p_merchant_name), ''),
    p_category, p_amount, 0, v_card.currency, 'card', v_uid, v_uid,
    p_description, false, now()
  )
  RETURNING id INTO v_expense_id;

  RETURN v_expense_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rpc_record_credit_card_spend(uuid, uuid, uuid, uuid, numeric, text, text, text, text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_record_credit_card_spend(uuid, uuid, uuid, uuid, numeric, text, text, text, text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_record_credit_card_spend(uuid, uuid, uuid, uuid, numeric, text, text, text, text) TO authenticated;
  END IF;
END $$;

DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
END $$;
