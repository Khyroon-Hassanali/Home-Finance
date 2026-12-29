-- Vellum Migration 0020: Allocation Revert, Envelope Opening Balances,
-- Expanded Icon Support, and Reliable Household Profile Visibility.
-- Strictly additive DDL — zero destructive DROP statements.

-- =============================================================================
-- 1. PROFILE VISIBILITY HELPER (RELIABLE DISPLAY NAMES)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.can_view_household_profile(p_profile_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT p_profile_id = (select auth.uid())
  OR EXISTS (
    SELECT 1
    FROM public.household_members m1
    JOIN public.household_members m2
      ON m1.household_id = m2.household_id
    WHERE m1.user_id = (select auth.uid())
      AND m1.status = 'active'
      AND m2.user_id = p_profile_id
  );
$$;

REVOKE EXECUTE ON FUNCTION public.can_view_household_profile(uuid) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.can_view_household_profile(uuid) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.can_view_household_profile(uuid) TO authenticated;
  END IF;
END $$;

ALTER POLICY profiles_select ON public.profiles
  USING (public.can_view_household_profile(id));

-- =============================================================================
-- 2. OPTIONAL ICON COLUMNS ACROSS FINANCIAL ENTITIES
-- =============================================================================

ALTER TABLE public.financial_accounts
  ADD COLUMN IF NOT EXISTS icon text;

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS icon text;

ALTER TABLE public.side_incomes
  ADD COLUMN IF NOT EXISTS icon text;

ALTER TABLE public.savings_accounts
  ADD COLUMN IF NOT EXISTS icon text;

-- =============================================================================
-- 3. RECORD EXISTING / OPENING PHYSICAL CASH ON AN ENVELOPE
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_record_envelope_opening_balance(
  p_household_id uuid,
  p_envelope_id uuid,
  p_amount numeric,
  p_description text DEFAULT NULL,
  p_occurred_at timestamptz DEFAULT now(),
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_env record;
  v_equity_id uuid;
  v_desc text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'manage_envelopes') THEN
    RAISE EXCEPTION 'Unauthorized: manage_envelopes permission required.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Opening cash amount must be greater than zero.';
  END IF;

  SELECT * INTO v_env
  FROM public.envelopes
  WHERE id = p_envelope_id
    AND household_id = p_household_id
    AND status = 'active';

  IF v_env.id IS NULL THEN
    RAISE EXCEPTION 'Active envelope not found in this household.';
  END IF;

  v_equity_id := public.ensure_system_ledger_account(p_household_id, 'system_equity', v_env.currency);
  v_desc := COALESCE(NULLIF(btrim(p_description), ''), 'Existing cash balance for ' || v_env.name);

  RETURN public.post_double_entry_tx(
    p_household_id,
    'opening_balance',
    v_env.currency,
    p_amount,
    v_desc,
    v_uid,
    v_uid,
    jsonb_build_array(
      jsonb_build_object(
        'ledger_account_id', v_env.ledger_account_id,
        'currency', v_env.currency,
        'direction', 'debit',
        'amount', p_amount
      ),
      jsonb_build_object(
        'ledger_account_id', v_equity_id,
        'currency', v_env.currency,
        'direction', 'credit',
        'amount', p_amount
      )
    ),
    v_equity_id,
    v_env.ledger_account_id,
    NULL,
    0,
    COALESCE(p_occurred_at, now()),
    NULL,
    p_idempotency_key,
    jsonb_build_object(
      'envelope_id', v_env.id,
      'opening_balance', true
    )
  );
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rpc_record_envelope_opening_balance(uuid, uuid, numeric, text, timestamptz, text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_record_envelope_opening_balance(uuid, uuid, numeric, text, timestamptz, text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_record_envelope_opening_balance(uuid, uuid, numeric, text, timestamptz, text) TO authenticated;
  END IF;
END $$;

-- =============================================================================
-- 4. RETURN ENVELOPE FUNDS TO MONTHLY CASH POOL (PARTIAL OR FULL REVERT)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_return_envelope_to_pool(
  p_household_id uuid,
  p_envelope_id uuid,
  p_amount numeric,
  p_budget_period_id uuid DEFAULT NULL,
  p_reason text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_env record;
  v_pool_ledger_id uuid;
  v_desc text;
  v_tx_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT (
    public.has_household_permission(p_household_id, 'allocate_budget')
    OR public.has_household_permission(p_household_id, 'transfer_funds')
    OR public.has_household_permission(p_household_id, 'manage_envelopes')
  ) THEN
    RAISE EXCEPTION 'Unauthorized: allocate_budget, transfer_funds, or manage_envelopes permission required.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Return amount must be greater than zero.';
  END IF;

  SELECT e.*, la.cached_balance
  INTO v_env
  FROM public.envelopes e
  JOIN public.ledger_accounts la ON la.id = e.ledger_account_id
  WHERE e.id = p_envelope_id
    AND e.household_id = p_household_id
  FOR UPDATE OF la;

  IF v_env.id IS NULL THEN
    RAISE EXCEPTION 'Envelope not found in this household.';
  END IF;

  IF v_env.cached_balance < p_amount THEN
    RAISE EXCEPTION 'Insufficient balance in envelope % (available: %, requested: %).',
      v_env.name, v_env.cached_balance, p_amount;
  END IF;

  SELECT fa.ledger_account_id INTO v_pool_ledger_id
  FROM public.financial_accounts fa
  WHERE fa.household_id = p_household_id
    AND fa.is_cash_pool = true
    AND fa.currency = v_env.currency
  LIMIT 1;

  IF v_pool_ledger_id IS NULL THEN
    INSERT INTO public.ledger_accounts (household_id, kind, currency, name, is_system)
    VALUES (p_household_id, 'cash_pool', v_env.currency, 'Monthly Cash Pool (' || v_env.currency || ')', false)
    RETURNING id INTO v_pool_ledger_id;

    INSERT INTO public.financial_accounts (
      household_id, ledger_account_id, name, account_type, currency, is_cash_pool, created_by
    ) VALUES (
      p_household_id, v_pool_ledger_id, 'Monthly Cash Pool (' || v_env.currency || ')',
      'cash_pool', v_env.currency, true, v_uid
    );
  END IF;

  v_desc := COALESCE(
    NULLIF(btrim(p_reason), ''),
    'Returned allocation from ' || v_env.name || ' to Monthly Cash Pool'
  );

  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'envelope_transfer',
    v_env.currency,
    p_amount,
    v_desc,
    v_uid,
    v_uid,
    jsonb_build_array(
      jsonb_build_object(
        'ledger_account_id', v_pool_ledger_id,
        'currency', v_env.currency,
        'direction', 'debit',
        'amount', p_amount
      ),
      jsonb_build_object(
        'ledger_account_id', v_env.ledger_account_id,
        'currency', v_env.currency,
        'direction', 'credit',
        'amount', p_amount
      )
    ),
    v_env.ledger_account_id,
    v_pool_ledger_id,
    NULL,
    0,
    now(),
    NULL,
    p_idempotency_key,
    jsonb_build_object(
      'revert_allocation', true,
      'envelope_id', v_env.id,
      'budget_period_id', p_budget_period_id
    )
  );

  IF p_budget_period_id IS NOT NULL THEN
    UPDATE public.budget_periods
    SET actual_funding = GREATEST(0, actual_funding - p_amount),
        allocated_at = CASE WHEN GREATEST(0, actual_funding - p_amount) = 0 THEN NULL ELSE allocated_at END,
        updated_at = now()
    WHERE id = p_budget_period_id
      AND household_id = p_household_id;
  END IF;

  RETURN v_tx_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rpc_return_envelope_to_pool(uuid, uuid, numeric, uuid, text, text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_return_envelope_to_pool(uuid, uuid, numeric, uuid, text, text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_return_envelope_to_pool(uuid, uuid, numeric, uuid, text, text) TO authenticated;
  END IF;
END $$;

-- =============================================================================
-- 5. ENHANCE rpc_reverse_transaction FOR ENVELOPE ALLOCATIONS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_reverse_transaction(
  p_household_id uuid,
  p_transaction_id uuid,
  p_reason text,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_orig record;
  v_inv_entries jsonb;
  v_rev_id uuid;
  v_short_env record;
  v_period_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized: household membership required.';
  END IF;

  SELECT * INTO v_orig FROM public.ledger_transactions
  WHERE id = p_transaction_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_orig.id IS NULL THEN
    RAISE EXCEPTION 'Transaction not found.';
  END IF;

  IF NOT (
    public.has_household_permission(p_household_id, 'reverse_transaction')
    OR (
      v_orig.tx_type = 'envelope_allocation'
      AND public.has_household_permission(p_household_id, 'allocate_budget')
    )
  ) THEN
    RAISE EXCEPTION 'Unauthorized: reverse_transaction permission required.';
  END IF;

  IF v_orig.status = 'reversed' THEN
    RETURN v_orig.reversed_by_transaction_id;
  END IF;

  IF v_orig.tx_type = 'envelope_allocation' THEN
    SELECT la.name, la.cached_balance, le.amount
    INTO v_short_env
    FROM public.ledger_entries le
    JOIN public.ledger_accounts la ON la.id = le.ledger_account_id
    WHERE le.transaction_id = p_transaction_id
      AND le.direction = 'debit'
      AND la.cached_balance < le.amount
    LIMIT 1;

    IF v_short_env.name IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot revert the full allocation because one or more envelopes already spent part of these funds. Use Return to Pool on the individual envelope instead.';
    END IF;
  END IF;

  SELECT jsonb_agg(
    jsonb_build_object(
      'ledger_account_id', le.ledger_account_id,
      'currency', le.currency,
      'direction', CASE WHEN le.direction = 'debit' THEN 'credit' ELSE 'debit' END,
      'amount', le.amount
    )
  )
  INTO v_inv_entries
  FROM public.ledger_entries le
  WHERE le.transaction_id = p_transaction_id;

  v_rev_id := public.post_double_entry_tx(
    p_household_id,
    'reversal',
    v_orig.currency,
    v_orig.amount,
    'Reversal: ' || p_reason || ' (orig: ' || v_orig.description || ')',
    v_uid,
    v_orig.responsible_user_id,
    v_inv_entries,
    v_orig.destination_ledger_account_id,
    v_orig.source_ledger_account_id,
    v_orig.exchange_rate,
    0,
    now(),
    p_transaction_id,
    p_idempotency_key
  );

  UPDATE public.ledger_transactions
  SET status = 'reversed', reversed_by_transaction_id = v_rev_id
  WHERE id = p_transaction_id;

  IF v_orig.tx_type = 'envelope_allocation'
     AND v_orig.metadata ? 'budget_period_id'
     AND NULLIF(btrim(v_orig.metadata ->> 'budget_period_id'), '') IS NOT NULL
  THEN
    BEGIN
      v_period_id := (v_orig.metadata ->> 'budget_period_id')::uuid;
      UPDATE public.budget_periods
      SET actual_funding = GREATEST(0, actual_funding - v_orig.amount),
          allocated_at = CASE WHEN GREATEST(0, actual_funding - v_orig.amount) = 0 THEN NULL ELSE allocated_at END,
          updated_at = now()
      WHERE id = v_period_id
        AND household_id = p_household_id;
    EXCEPTION WHEN invalid_text_representation THEN
      NULL;
    END;
  END IF;

  RETURN v_rev_id;
END;
$$;

-- Reload PostgREST schema cache cleanly
DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
END $$;
