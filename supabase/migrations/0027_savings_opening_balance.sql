-- Vellum Migration 0027: Savings Opening / Existing Physical Cash Balance RPC
-- Allows recording existing physical cash or pre-existing savings balances
-- as a balanced double-entry opening_balance transaction against system_equity.

CREATE OR REPLACE FUNCTION public.rpc_record_savings_opening_balance(
  p_household_id uuid,
  p_savings_account_id uuid,
  p_amount numeric,
  p_description text DEFAULT 'Existing savings opening balance',
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sa record;
  v_eq_id uuid;
  v_entries jsonb;
  v_tx_id uuid;
  v_desc text := COALESCE(NULLIF(btrim(p_description), ''), 'Existing savings opening balance');
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'manage_savings') THEN
    RAISE EXCEPTION 'Unauthorized: manage_savings permission required.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Opening balance amount must be positive.';
  END IF;

  SELECT * INTO v_sa
  FROM public.savings_accounts
  WHERE id = p_savings_account_id
    AND household_id = p_household_id
    AND status = 'active'
  LIMIT 1;

  IF v_sa.id IS NULL THEN
    RAISE EXCEPTION 'Savings account not found or inactive.';
  END IF;

  v_eq_id := public.ensure_system_ledger_account(p_household_id, 'system_equity', v_sa.currency);

  v_entries := jsonb_build_array(
    jsonb_build_object(
      'ledger_account_id', v_sa.ledger_account_id,
      'currency', v_sa.currency,
      'direction', 'debit',
      'amount', p_amount
    ),
    jsonb_build_object(
      'ledger_account_id', v_eq_id,
      'currency', v_sa.currency,
      'direction', 'credit',
      'amount', p_amount
    )
  );

  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'opening_balance',
    v_sa.currency,
    p_amount,
    v_desc,
    v_uid,
    v_uid,
    v_entries,
    v_eq_id,
    v_sa.ledger_account_id,
    NULL,
    0,
    now(),
    NULL,
    p_idempotency_key,
    jsonb_build_object(
      'savings_account_id', v_sa.id,
      'savings_type', v_sa.savings_type,
      'source', 'savings_opening_balance'
    )
  );

  PERFORM public.write_audit_log(
    p_household_id,
    v_uid,
    'savings.opening_balance_recorded',
    'savings_account',
    v_sa.id,
    jsonb_build_object(
      'amount', p_amount,
      'currency', v_sa.currency,
      'transaction_id', v_tx_id,
      'description', v_desc
    )
  );

  RETURN v_tx_id;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_record_savings_opening_balance(uuid, uuid, numeric, text, text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.rpc_record_savings_opening_balance(uuid, uuid, numeric, text, text) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_record_savings_opening_balance(uuid, uuid, numeric, text, text) TO authenticated;
  END IF;
END $$;

DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
