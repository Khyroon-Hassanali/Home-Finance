-- HearthLedger Migration 0004: Double-Entry Ledger Engine & Atomic RPCs
-- All balance-moving operations run inside single atomic PostgreSQL transactions
-- with ascending UUID row locking, idempotency protection, and audit logging.

-- =============================================================================
-- INTERNAL HELPERS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.write_audit_log(
  p_household_id uuid,
  p_actor_user_id uuid,
  p_action text,
  p_entity_type text,
  p_entity_id uuid DEFAULT NULL,
  p_payload jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.audit_logs (
    household_id, actor_user_id, action, entity_type, entity_id, payload
  ) VALUES (
    p_household_id, p_actor_user_id, p_action, p_entity_type, p_entity_id, COALESCE(p_payload, '{}'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.create_notification(
  p_household_id uuid,
  p_user_id uuid,
  p_category text,
  p_title text,
  p_body text,
  p_action_url text DEFAULT NULL,
  p_entity_type text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.notifications (
    household_id, user_id, category, title, body, action_url, entity_type, entity_id
  ) VALUES (
    p_household_id, p_user_id, p_category, p_title, p_body, p_action_url, p_entity_type, p_entity_id
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.ensure_system_ledger_account(
  p_household_id uuid,
  p_kind public.ledger_account_kind,
  p_currency text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_label text;
BEGIN
  SELECT id INTO v_id
  FROM public.ledger_accounts
  WHERE household_id = p_household_id
    AND kind = p_kind
    AND currency = upper(p_currency)
    AND is_system = true
  LIMIT 1;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  v_label := replace(p_kind::text, '_', ' ') || ' (' || upper(p_currency) || ')';

  INSERT INTO public.ledger_accounts (household_id, kind, currency, name, is_system)
  VALUES (p_household_id, p_kind, upper(p_currency), v_label, true)
  ON CONFLICT (household_id, kind, currency) WHERE is_system = true
  DO UPDATE SET name = EXCLUDED.name
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.ensure_custody_ledger_account(
  p_household_id uuid,
  p_user_id uuid,
  p_currency text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id uuid;
  v_name text;
BEGIN
  SELECT id INTO v_id
  FROM public.ledger_accounts
  WHERE household_id = p_household_id
    AND kind = 'custody'
    AND owner_user_id = p_user_id
    AND currency = upper(p_currency)
  LIMIT 1;

  IF v_id IS NOT NULL THEN
    RETURN v_id;
  END IF;

  SELECT COALESCE(full_name, 'Member') INTO v_name
  FROM public.profiles WHERE id = p_user_id;

  INSERT INTO public.ledger_accounts (household_id, kind, currency, name, owner_user_id, is_system)
  VALUES (
    p_household_id,
    'custody',
    upper(p_currency),
    COALESCE(v_name, 'Member') || ' Cash Custody (' || upper(p_currency) || ')',
    p_user_id,
    false
  )
  ON CONFLICT (household_id, owner_user_id, currency) WHERE kind = 'custody' AND owner_user_id IS NOT NULL
  DO UPDATE SET name = EXCLUDED.name
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

-- Core Double-Entry Posting Engine
-- Entries JSONB format:
--   [{"ledger_account_id": "...", "currency": "TZS", "direction": "debit"|"credit", "amount": 1000}]
CREATE OR REPLACE FUNCTION public.post_double_entry_tx(
  p_household_id uuid,
  p_tx_type public.ledger_tx_type,
  p_currency text,
  p_amount numeric,
  p_description text,
  p_initiated_by uuid,
  p_responsible_user_id uuid,
  p_entries jsonb,
  p_source_ledger_account_id uuid DEFAULT NULL,
  p_destination_ledger_account_id uuid DEFAULT NULL,
  p_exchange_rate numeric DEFAULT NULL,
  p_fee_amount numeric DEFAULT 0,
  p_occurred_at timestamptz DEFAULT now(),
  p_related_transaction_id uuid DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL,
  p_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_existing_id uuid;
  v_tx_id uuid;
  v_entry jsonb;
  v_acc_id uuid;
  v_acc_row record;
  v_lock_ids uuid[];
  v_imbalance numeric;
  v_imbalance_ccy text;
  v_direction public.entry_direction;
  v_amt numeric(20, 8);
  v_ccy text;
  v_signed numeric(20, 8);
BEGIN
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Transaction amount must be positive.';
  END IF;

  IF p_entries IS NULL OR jsonb_typeof(p_entries) <> 'array' OR jsonb_array_length(p_entries) < 2 THEN
    RAISE EXCEPTION 'A double-entry transaction requires at least two entries.';
  END IF;

  -- Idempotency guard: return existing transaction without mutating balances
  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT id INTO v_existing_id
    FROM public.ledger_transactions
    WHERE household_id = p_household_id
      AND idempotency_key = p_idempotency_key;

    IF v_existing_id IS NOT NULL THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  -- Validate per-currency balance invariance: SUM(signed_amount) = 0 per currency
  SELECT e.currency, SUM(
    CASE WHEN e.direction = 'debit' THEN e.amount ELSE -e.amount END
  )
  INTO v_imbalance_ccy, v_imbalance
  FROM jsonb_to_recordset(p_entries) AS e(
    ledger_account_id uuid,
    currency text,
    direction text,
    amount numeric
  )
  GROUP BY e.currency
  HAVING ABS(SUM(CASE WHEN e.direction = 'debit' THEN e.amount ELSE -e.amount END)) > 0.00000001
  LIMIT 1;

  IF v_imbalance_ccy IS NOT NULL THEN
    RAISE EXCEPTION 'Unbalanced double-entry transaction in currency % (net imbalance: %).',
      v_imbalance_ccy, v_imbalance;
  END IF;

  -- Deadlock-safe locking: sort distinct ledger_account_ids ascending
  SELECT ARRAY_AGG(DISTINCT e.ledger_account_id ORDER BY e.ledger_account_id)
  INTO v_lock_ids
  FROM jsonb_to_recordset(p_entries) AS e(ledger_account_id uuid);

  FOR v_acc_row IN
    SELECT id, household_id, currency
    FROM public.ledger_accounts
    WHERE id = ANY(v_lock_ids)
    ORDER BY id ASC
    FOR UPDATE
  LOOP
    IF v_acc_row.household_id <> p_household_id THEN
      RAISE EXCEPTION 'Ledger account % does not belong to household %.', v_acc_row.id, p_household_id;
    END IF;
  END LOOP;

  -- Ensure all referenced accounts actually exist
  IF (SELECT count(*) FROM public.ledger_accounts WHERE id = ANY(v_lock_ids)) <> array_length(v_lock_ids, 1) THEN
    RAISE EXCEPTION 'One or more referenced ledger accounts do not exist.';
  END IF;

  -- Insert transaction header
  INSERT INTO public.ledger_transactions (
    household_id,
    tx_type,
    status,
    idempotency_key,
    currency,
    amount,
    exchange_rate,
    fee_amount,
    source_ledger_account_id,
    destination_ledger_account_id,
    initiated_by,
    responsible_user_id,
    description,
    occurred_at,
    related_transaction_id,
    metadata
  ) VALUES (
    p_household_id,
    p_tx_type,
    'completed',
    NULLIF(btrim(p_idempotency_key), ''),
    upper(p_currency),
    p_amount,
    p_exchange_rate,
    COALESCE(p_fee_amount, 0),
    p_source_ledger_account_id,
    p_destination_ledger_account_id,
    p_initiated_by,
    COALESCE(p_responsible_user_id, p_initiated_by),
    p_description,
    COALESCE(p_occurred_at, now()),
    p_related_transaction_id,
    COALESCE(p_metadata, '{}'::jsonb)
  )
  RETURNING id INTO v_tx_id;

  -- Insert immutable entries and update cached_balance atomically
  FOR v_entry IN SELECT value FROM jsonb_array_elements(p_entries) LOOP
    v_acc_id := (v_entry ->> 'ledger_account_id')::uuid;
    v_ccy := upper(v_entry ->> 'currency');
    v_direction := (v_entry ->> 'direction')::public.entry_direction;
    v_amt := (v_entry ->> 'amount')::numeric(20, 8);

    IF v_amt <= 0 THEN
      RAISE EXCEPTION 'Ledger entry amount must be positive.';
    END IF;

    -- Verify currency matches ledger account
    IF NOT EXISTS (
      SELECT 1 FROM public.ledger_accounts
      WHERE id = v_acc_id AND currency = v_ccy
    ) THEN
      RAISE EXCEPTION 'Entry currency % does not match ledger account %.', v_ccy, v_acc_id;
    END IF;

    v_signed := CASE WHEN v_direction = 'debit' THEN v_amt ELSE -v_amt END;

    INSERT INTO public.ledger_entries (
      household_id, transaction_id, ledger_account_id, currency, direction, amount, signed_amount
    ) VALUES (
      p_household_id, v_tx_id, v_acc_id, v_ccy, v_direction, v_amt, v_signed
    );

    UPDATE public.ledger_accounts
    SET cached_balance = cached_balance + v_signed,
        updated_at = now()
    WHERE id = v_acc_id;
  END LOOP;

  PERFORM public.write_audit_log(
    p_household_id,
    p_initiated_by,
    'ledger_tx.' || p_tx_type::text,
    'ledger_transaction',
    v_tx_id,
    jsonb_build_object(
      'currency', upper(p_currency),
      'amount', p_amount,
      'description', p_description,
      'idempotency_key', p_idempotency_key
    )
  );

  RETURN v_tx_id;
END;
$$;

-- =============================================================================
-- REVOKE DIRECT PUBLIC EXECUTION ON INTERNAL HELPERS
-- =============================================================================

REVOKE EXECUTE ON FUNCTION public.post_double_entry_tx(
  uuid, public.ledger_tx_type, text, numeric, text, uuid, uuid, jsonb,
  uuid, uuid, numeric, numeric, timestamptz, uuid, text, jsonb
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.write_audit_log(uuid, uuid, text, text, uuid, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_notification(uuid, uuid, text, text, text, text, text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.ensure_system_ledger_account(uuid, public.ledger_account_kind, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.ensure_custody_ledger_account(uuid, uuid, text) FROM PUBLIC;

-- =============================================================================
-- 1. HOUSEHOLD CREATION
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
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  INSERT INTO public.profiles (id)
  VALUES (v_uid)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.households (
    name, base_currency, budget_start_day, expected_salary_day, created_by
  ) VALUES (
    btrim(p_name), v_ccy, p_budget_start_day, p_expected_salary_day, v_uid
  )
  RETURNING id INTO v_household_id;

  INSERT INTO public.household_members (household_id, user_id, role, status)
  VALUES (v_household_id, v_uid, 'owner', 'active');

  -- Create default Monthly Cash Pool ledger + financial account in base currency
  INSERT INTO public.ledger_accounts (household_id, kind, currency, name, is_system)
  VALUES (v_household_id, 'cash_pool', v_ccy, 'Monthly Cash Pool (' || v_ccy || ')', false)
  RETURNING id INTO v_pool_ledger_id;

  INSERT INTO public.financial_accounts (
    household_id, ledger_account_id, name, account_type, currency,
    opening_balance, description, is_cash_pool, created_by
  ) VALUES (
    v_household_id, v_pool_ledger_id, 'Monthly Cash Pool', 'cash_pool', v_ccy,
    0, 'Available household cash waiting to be allocated to envelopes.', true, v_uid
  );

  -- Create initial active budget period
  v_start_date := date_trunc('month', current_date)::date + (p_budget_start_day - 1);
  IF v_start_date > current_date THEN
    v_start_date := (v_start_date - interval '1 month')::date;
  END IF;
  v_end_date := (v_start_date + interval '1 month' - interval '1 day')::date;

  INSERT INTO public.budget_periods (household_id, name, start_date, end_date, status)
  VALUES (
    v_household_id,
    to_char(v_start_date, 'Month YYYY'),
    v_start_date,
    v_end_date,
    'active'
  );

  INSERT INTO public.notification_preferences (household_id, user_id)
  VALUES (v_household_id, v_uid)
  ON CONFLICT (household_id, user_id) DO NOTHING;

  PERFORM public.write_audit_log(
    v_household_id, v_uid, 'household.created', 'household', v_household_id,
    jsonb_build_object('name', btrim(p_name), 'base_currency', v_ccy)
  );

  RETURN v_household_id;
END;
$$;

-- =============================================================================
-- 2. FINANCIAL ACCOUNTS, INCOME & TRANSFERS (WITH FX & FEE SUPPORT)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_create_financial_account(
  p_household_id uuid,
  p_name text,
  p_account_type public.financial_account_type,
  p_currency text,
  p_opening_balance numeric DEFAULT 0,
  p_custodian_user_id uuid DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ccy text := upper(p_currency);
  v_kind public.ledger_account_kind;
  v_ledger_id uuid;
  v_account_id uuid;
  v_equity_id uuid;
  v_is_pool boolean := (p_account_type = 'cash_pool');
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'manage_accounts') THEN
    RAISE EXCEPTION 'Unauthorized: manage_accounts permission required.';
  END IF;

  IF p_opening_balance < 0 THEN
    RAISE EXCEPTION 'Opening balance cannot be negative.';
  END IF;

  v_kind := CASE p_account_type
    WHEN 'cash_pool' THEN 'cash_pool'
    WHEN 'crypto' THEN 'crypto'
    WHEN 'physical_savings' THEN 'savings'
    ELSE 'bank'
  END;

  INSERT INTO public.ledger_accounts (household_id, kind, currency, name, owner_user_id, is_system)
  VALUES (p_household_id, v_kind, v_ccy, btrim(p_name), p_custodian_user_id, false)
  RETURNING id INTO v_ledger_id;

  INSERT INTO public.financial_accounts (
    household_id, ledger_account_id, name, account_type, currency,
    opening_balance, custodian_user_id, description, is_cash_pool, created_by
  ) VALUES (
    p_household_id, v_ledger_id, btrim(p_name), p_account_type, v_ccy,
    p_opening_balance, p_custodian_user_id, p_description, v_is_pool, v_uid
  )
  RETURNING id INTO v_account_id;

  IF p_opening_balance > 0 THEN
    v_equity_id := public.ensure_system_ledger_account(p_household_id, 'system_equity', v_ccy);
    PERFORM public.post_double_entry_tx(
      p_household_id,
      'opening_balance',
      v_ccy,
      p_opening_balance,
      'Opening balance for ' || btrim(p_name),
      v_uid,
      COALESCE(p_custodian_user_id, v_uid),
      jsonb_build_array(
        jsonb_build_object('ledger_account_id', v_ledger_id, 'currency', v_ccy, 'direction', 'debit', 'amount', p_opening_balance),
        jsonb_build_object('ledger_account_id', v_equity_id, 'currency', v_ccy, 'direction', 'credit', 'amount', p_opening_balance)
      ),
      v_equity_id,
      v_ledger_id,
      NULL,
      0,
      now(),
      NULL,
      p_idempotency_key
    );
  END IF;

  RETURN v_account_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_record_income(
  p_household_id uuid,
  p_destination_account_id uuid,
  p_amount numeric,
  p_currency text,
  p_description text,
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
  v_ccy text := upper(p_currency);
  v_dest_ledger_id uuid;
  v_income_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'record_income') THEN
    RAISE EXCEPTION 'Unauthorized: record_income permission required.';
  END IF;

  SELECT ledger_account_id INTO v_dest_ledger_id
  FROM public.financial_accounts
  WHERE id = p_destination_account_id
    AND household_id = p_household_id
    AND currency = v_ccy;

  IF v_dest_ledger_id IS NULL THEN
    RAISE EXCEPTION 'Destination financial account not found or currency mismatch.';
  END IF;

  v_income_id := public.ensure_system_ledger_account(p_household_id, 'system_income', v_ccy);

  RETURN public.post_double_entry_tx(
    p_household_id,
    'income',
    v_ccy,
    p_amount,
    p_description,
    v_uid,
    v_uid,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_dest_ledger_id, 'currency', v_ccy, 'direction', 'debit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_income_id, 'currency', v_ccy, 'direction', 'credit', 'amount', p_amount)
    ),
    v_income_id,
    v_dest_ledger_id,
    NULL,
    0,
    p_occurred_at,
    NULL,
    p_idempotency_key
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_transfer_accounts(
  p_household_id uuid,
  p_from_ledger_account_id uuid,
  p_to_ledger_account_id uuid,
  p_amount numeric,
  p_exchange_rate numeric DEFAULT NULL,
  p_fee_amount numeric DEFAULT 0,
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
    -- Cross-currency FX conversion: balanced per currency via system_fx_clearing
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

-- =============================================================================
-- 3. ENVELOPES, SCHEDULED FUNDING, ALLOCATION & ROLLOVER
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_create_envelope(
  p_household_id uuid,
  p_name text,
  p_currency text,
  p_envelope_type public.envelope_type DEFAULT 'monthly',
  p_priority public.envelope_priority DEFAULT 'important',
  p_monthly_target numeric DEFAULT 0,
  p_rollover_rule public.rollover_rule DEFAULT NULL,
  p_icon text DEFAULT 'wallet',
  p_color text DEFAULT '#0f766e',
  p_description text DEFAULT NULL,
  p_scheduled_funding_enabled boolean DEFAULT false,
  p_target_payment_amount numeric DEFAULT NULL,
  p_payment_interval public.payment_interval DEFAULT 'yearly',
  p_custom_interval_months integer DEFAULT NULL,
  p_first_payment_date date DEFAULT NULL,
  p_funding_start_date date DEFAULT NULL,
  p_monthly_contribution numeric DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ccy text := upper(p_currency);
  v_rollover public.rollover_rule;
  v_ledger_id uuid;
  v_envelope_id uuid;
  v_schedule_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'manage_envelopes') THEN
    RAISE EXCEPTION 'Unauthorized: manage_envelopes permission required.';
  END IF;

  v_rollover := COALESCE(
    p_rollover_rule,
    CASE WHEN p_envelope_type = 'monthly' THEN 'return_to_pool'::public.rollover_rule ELSE 'keep_in_envelope'::public.rollover_rule END
  );

  INSERT INTO public.ledger_accounts (household_id, kind, currency, name, is_system)
  VALUES (p_household_id, 'envelope', v_ccy, btrim(p_name) || ' Envelope', false)
  RETURNING id INTO v_ledger_id;

  INSERT INTO public.envelopes (
    household_id, ledger_account_id, name, description, icon, color, priority,
    envelope_type, currency, monthly_target, rollover_rule,
    scheduled_funding_enabled, created_by
  ) VALUES (
    p_household_id, v_ledger_id, btrim(p_name), p_description, p_icon, p_color, p_priority,
    p_envelope_type, v_ccy, COALESCE(p_monthly_target, 0), v_rollover,
    COALESCE(p_scheduled_funding_enabled, false), v_uid
  )
  RETURNING id INTO v_envelope_id;

  IF p_scheduled_funding_enabled THEN
    IF p_target_payment_amount IS NULL OR p_target_payment_amount <= 0 OR p_first_payment_date IS NULL THEN
      RAISE EXCEPTION 'Scheduled funding requires a positive target payment amount and first payment date.';
    END IF;

    INSERT INTO public.envelope_funding_schedules (
      household_id, envelope_id, target_payment_amount, payment_interval,
      custom_interval_months, first_payment_date, next_payment_date,
      funding_start_date, monthly_contribution
    ) VALUES (
      p_household_id, v_envelope_id, p_target_payment_amount, p_payment_interval,
      p_custom_interval_months, p_first_payment_date, p_first_payment_date,
      COALESCE(p_funding_start_date, current_date), COALESCE(p_monthly_contribution, p_monthly_target, 0)
    )
    RETURNING id INTO v_schedule_id;

    INSERT INTO public.scheduled_payment_cycles (
      household_id, envelope_id, schedule_id, due_date, target_amount, currency, status
    ) VALUES (
      p_household_id, v_envelope_id, v_schedule_id, p_first_payment_date,
      p_target_payment_amount, v_ccy, 'upcoming'
    );
  END IF;

  PERFORM public.write_audit_log(
    p_household_id, v_uid, 'envelope.created', 'envelope', v_envelope_id,
    jsonb_build_object('name', btrim(p_name), 'type', p_envelope_type, 'currency', v_ccy)
  );

  RETURN v_envelope_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_allocate_envelopes(
  p_household_id uuid,
  p_budget_period_id uuid,
  p_allocations jsonb,
  p_currency text,
  p_is_early boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ccy text := upper(p_currency);
  v_pool_ledger_id uuid;
  v_pool_bal numeric;
  v_total numeric := 0;
  v_item jsonb;
  v_env_id uuid;
  v_env_ledger_id uuid;
  v_amt numeric;
  v_entries jsonb := '[]'::jsonb;
  v_tx_id uuid;
  v_existing_id uuid;
  v_period record;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'allocate_budget') THEN
    RAISE EXCEPTION 'Unauthorized: allocate_budget permission required.';
  END IF;

  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT id INTO v_existing_id
    FROM public.ledger_transactions
    WHERE household_id = p_household_id AND idempotency_key = p_idempotency_key;
    IF v_existing_id IS NOT NULL THEN
      RETURN v_existing_id;
    END IF;
  END IF;

  SELECT * INTO v_period FROM public.budget_periods
  WHERE id = p_budget_period_id AND household_id = p_household_id;

  IF v_period.id IS NULL THEN
    RAISE EXCEPTION 'Budget period not found.';
  END IF;

  SELECT fa.ledger_account_id, la.cached_balance
  INTO v_pool_ledger_id, v_pool_bal
  FROM public.financial_accounts fa
  JOIN public.ledger_accounts la ON la.id = fa.ledger_account_id
  WHERE fa.household_id = p_household_id
    AND fa.is_cash_pool = true
    AND fa.currency = v_ccy
  FOR UPDATE OF la;

  IF v_pool_ledger_id IS NULL THEN
    RAISE EXCEPTION 'No Monthly Cash Pool found for currency %.', v_ccy;
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_allocations) LOOP
    v_env_id := (v_item ->> 'envelope_id')::uuid;
    v_amt := (v_item ->> 'amount')::numeric;

    IF v_amt <= 0 THEN CONTINUE; END IF;

    SELECT ledger_account_id INTO v_env_ledger_id
    FROM public.envelopes
    WHERE id = v_env_id AND household_id = p_household_id AND currency = v_ccy;

    IF v_env_ledger_id IS NULL THEN
      RAISE EXCEPTION 'Envelope % not found or currency mismatch (%).', v_env_id, v_ccy;
    END IF;

    v_total := v_total + v_amt;
    v_entries := v_entries || jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_env_ledger_id, 'currency', v_ccy, 'direction', 'debit', 'amount', v_amt)
    );
  END LOOP;

  IF v_total <= 0 THEN
    RAISE EXCEPTION 'Allocation total must be greater than zero.';
  END IF;

  -- Never fabricate money when the Monthly Cash Pool is insufficient
  IF v_pool_bal < v_total THEN
    RAISE EXCEPTION 'Insufficient funds in Monthly Cash Pool (available: %, required: %).', v_pool_bal, v_total;
  END IF;

  v_entries := v_entries || jsonb_build_array(
    jsonb_build_object('ledger_account_id', v_pool_ledger_id, 'currency', v_ccy, 'direction', 'credit', 'amount', v_total)
  );

  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'envelope_allocation',
    v_ccy,
    v_total,
    'Monthly allocation for ' || v_period.name,
    v_uid,
    v_uid,
    v_entries,
    v_pool_ledger_id,
    NULL,
    NULL,
    0,
    now(),
    NULL,
    p_idempotency_key,
    jsonb_build_object('budget_period_id', p_budget_period_id, 'is_early', p_is_early)
  );

  UPDATE public.budget_periods
  SET actual_funding = actual_funding + v_total,
      is_early_allocation = is_early_allocation OR p_is_early,
      allocated_at = now(),
      allocated_by = v_uid,
      funding_received_at = COALESCE(funding_received_at, now()),
      updated_at = now()
  WHERE id = p_budget_period_id;

  RETURN v_tx_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_close_budget_period(
  p_household_id uuid,
  p_budget_period_id uuid,
  p_next_name text,
  p_next_start_date date,
  p_next_end_date date,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_period record;
  v_env record;
  v_pool_ledger_id uuid;
  v_next_period_id uuid;
  v_tx_key text;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'close_budget_period') THEN
    RAISE EXCEPTION 'Unauthorized: close_budget_period permission required.';
  END IF;

  SELECT * INTO v_period FROM public.budget_periods
  WHERE id = p_budget_period_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_period.id IS NULL THEN
    RAISE EXCEPTION 'Budget period not found.';
  END IF;

  IF v_period.status = 'closed' THEN
    RAISE EXCEPTION 'Budget period is already closed.';
  END IF;

  -- Return unused positive balances from monthly envelopes configured as return_to_pool
  FOR v_env IN
    SELECT e.id, e.name, e.currency, e.ledger_account_id, la.cached_balance
    FROM public.envelopes e
    JOIN public.ledger_accounts la ON la.id = e.ledger_account_id
    WHERE e.household_id = p_household_id
      AND e.status = 'active'
      AND e.envelope_type = 'monthly'
      AND e.rollover_rule = 'return_to_pool'
      AND la.cached_balance > 0
  LOOP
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

    v_tx_key := CASE WHEN p_idempotency_key IS NOT NULL THEN p_idempotency_key || '_' || v_env.id::text ELSE NULL END;

    PERFORM public.post_double_entry_tx(
      p_household_id,
      'envelope_rollover',
      v_env.currency,
      v_env.cached_balance,
      'Month-end rollover from ' || v_env.name || ' to Monthly Cash Pool',
      v_uid,
      v_uid,
      jsonb_build_array(
        jsonb_build_object('ledger_account_id', v_pool_ledger_id, 'currency', v_env.currency, 'direction', 'debit', 'amount', v_env.cached_balance),
        jsonb_build_object('ledger_account_id', v_env.ledger_account_id, 'currency', v_env.currency, 'direction', 'credit', 'amount', v_env.cached_balance)
      ),
      v_env.ledger_account_id,
      v_pool_ledger_id,
      NULL,
      0,
      now(),
      NULL,
      v_tx_key
    );
  END LOOP;

  UPDATE public.budget_periods
  SET status = 'closed', closed_at = now(), closed_by = v_uid, updated_at = now()
  WHERE id = p_budget_period_id;

  INSERT INTO public.budget_periods (household_id, name, start_date, end_date, status)
  VALUES (p_household_id, p_next_name, p_next_start_date, p_next_end_date, 'active')
  RETURNING id INTO v_next_period_id;

  PERFORM public.write_audit_log(
    p_household_id, v_uid, 'budget_period.closed', 'budget_period', p_budget_period_id,
    jsonb_build_object('next_period_id', v_next_period_id, 'next_name', p_next_name)
  );

  RETURN v_next_period_id;
END;
$$;

-- =============================================================================
-- 4. CASH CUSTODY, SPENDING MISSIONS, EXPENSES & REIMBURSEMENTS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_start_spending_mission(
  p_household_id uuid,
  p_source_envelope_id uuid,
  p_custodian_user_id uuid,
  p_amount numeric,
  p_purpose text,
  p_expected_completion_date date DEFAULT NULL,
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
  v_custody_ledger_id uuid;
  v_tx_id uuid;
  v_mission_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'start_mission') THEN
    RAISE EXCEPTION 'Unauthorized: start_mission permission required.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Cash advance amount must be positive.';
  END IF;

  SELECT e.*, la.cached_balance INTO v_env
  FROM public.envelopes e
  JOIN public.ledger_accounts la ON la.id = e.ledger_account_id
  WHERE e.id = p_source_envelope_id AND e.household_id = p_household_id
  FOR UPDATE OF la;

  IF v_env.id IS NULL THEN
    RAISE EXCEPTION 'Source envelope not found.';
  END IF;

  IF v_env.cached_balance < p_amount THEN
    RAISE EXCEPTION 'Insufficient balance in envelope % (available: %, requested: %).',
      v_env.name, v_env.cached_balance, p_amount;
  END IF;

  v_custody_ledger_id := public.ensure_custody_ledger_account(p_household_id, p_custodian_user_id, v_env.currency);

  -- Moving cash from envelope to custody is NOT an expense
  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'cash_advance',
    v_env.currency,
    p_amount,
    'Cash advance from ' || v_env.name || ': ' || p_purpose,
    v_uid,
    p_custodian_user_id,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_custody_ledger_id, 'currency', v_env.currency, 'direction', 'debit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_env.ledger_account_id, 'currency', v_env.currency, 'direction', 'credit', 'amount', p_amount)
    ),
    v_env.ledger_account_id,
    v_custody_ledger_id,
    NULL,
    0,
    now(),
    NULL,
    p_idempotency_key
  );

  INSERT INTO public.spending_missions (
    household_id, source_envelope_id, custodian_user_id, custody_ledger_account_id,
    withdrawal_transaction_id, currency, amount_withdrawn, purpose,
    expected_completion_date, status, created_by
  ) VALUES (
    p_household_id, p_source_envelope_id, p_custodian_user_id, v_custody_ledger_id,
    v_tx_id, v_env.currency, p_amount, p_purpose,
    p_expected_completion_date, 'open', v_uid
  )
  RETURNING id INTO v_mission_id;

  IF p_custodian_user_id <> v_uid THEN
    PERFORM public.create_notification(
      p_household_id, p_custodian_user_id, 'cash_advance',
      'Cash custody assigned',
      'You received ' || p_amount || ' ' || v_env.currency || ' from ' || v_env.name || ' for: ' || p_purpose,
      '/custody', 'spending_mission', v_mission_id
    );
  END IF;

  RETURN v_mission_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_record_expense(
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
  p_idempotency_key text DEFAULT NULL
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
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'record_expense') THEN
    RAISE EXCEPTION 'Unauthorized: record_expense permission required.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be positive.';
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
  ELSIF v_target_env.id IS NOT NULL THEN
    v_source_id := v_target_env.ledger_account_id;
  ELSE
    RAISE EXCEPTION 'An envelope, spending mission, or source account is required.';
  END IF;

  -- Record the actual expense
  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'expense',
    v_ccy,
    p_amount,
    p_description,
    v_uid,
    v_cash_owner,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_expense_sys_id, 'currency', v_ccy, 'direction', 'debit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_source_id, 'currency', v_ccy, 'direction', 'credit', 'amount', p_amount)
    ),
    v_source_id,
    v_expense_sys_id,
    NULL,
    0,
    p_occurred_at,
    NULL,
    p_idempotency_key,
    jsonb_build_object(
      'envelope_id', p_envelope_id,
      'mission_id', p_mission_id,
      'is_wrong_envelope', v_is_wrong_env
    )
  );

  INSERT INTO public.expenses (
    household_id, transaction_id, envelope_id, mission_id, merchant_id, merchant_name,
    category, amount, currency, payment_method, purchased_by, cash_owner_user_id,
    description, receipt_path, is_wrong_envelope, occurred_at
  ) VALUES (
    p_household_id, v_tx_id, p_envelope_id, p_mission_id, v_merchant_id, p_merchant_name,
    p_category, p_amount, v_ccy, p_payment_method, v_uid, v_cash_owner,
    p_description, p_receipt_path, v_is_wrong_env, p_occurred_at
  )
  RETURNING id INTO v_expense_id;

  -- Update mission spent & settlement status
  IF p_mission_id IS NOT NULL THEN
    v_remaining := v_remaining - p_amount;
    UPDATE public.spending_missions
    SET amount_spent = amount_spent + p_amount,
        status = CASE WHEN v_remaining <= 0 THEN 'settled' ELSE 'partially_settled' END,
        settled_at = CASE WHEN v_remaining <= 0 THEN now() ELSE settled_at END,
        updated_at = now()
    WHERE id = p_mission_id;
  END IF;

  -- Wrong-envelope spending: earmark target envelope and create reimbursement obligation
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

  -- Complete upcoming scheduled payment cycle if this expense pays from a scheduled envelope
  IF v_target_env.id IS NOT NULL AND v_target_env.scheduled_funding_enabled THEN
    UPDATE public.scheduled_payment_cycles
    SET status = 'completed', paid_expense_id = v_expense_id, paid_at = p_occurred_at
    WHERE id = (
      SELECT id FROM public.scheduled_payment_cycles
      WHERE envelope_id = v_target_env.id AND status IN ('upcoming', 'overdue')
        AND p_amount >= (target_amount * 0.9)
      ORDER BY due_date ASC
      LIMIT 1
    );
  END IF;

  RETURN v_expense_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_return_mission_cash(
  p_household_id uuid,
  p_mission_id uuid,
  p_amount numeric,
  p_return_to_pool boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mission record;
  v_dest_id uuid;
  v_remaining numeric;
  v_tx_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized.';
  END IF;

  SELECT * INTO v_mission FROM public.spending_missions
  WHERE id = p_mission_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_mission.id IS NULL THEN
    RAISE EXCEPTION 'Spending mission not found.';
  END IF;

  v_remaining := v_mission.amount_withdrawn - v_mission.amount_spent - v_mission.amount_returned - v_mission.amount_transferred_out;
  IF p_amount <= 0 OR p_amount > v_remaining THEN
    RAISE EXCEPTION 'Return amount (%) must be between 0 and remaining cash (%).', p_amount, v_remaining;
  END IF;

  IF p_return_to_pool THEN
    SELECT ledger_account_id INTO v_dest_id
    FROM public.financial_accounts
    WHERE household_id = p_household_id AND is_cash_pool = true AND currency = v_mission.currency
    LIMIT 1;
    IF v_dest_id IS NULL THEN
      RAISE EXCEPTION 'Monthly Cash Pool not found for currency %.', v_mission.currency;
    END IF;
  ELSE
    SELECT ledger_account_id INTO v_dest_id
    FROM public.envelopes WHERE id = v_mission.source_envelope_id;
  END IF;

  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'cash_return',
    v_mission.currency,
    p_amount,
    CASE WHEN p_return_to_pool THEN 'Cash returned from mission to Monthly Cash Pool' ELSE 'Unspent cash returned to source envelope' END,
    v_uid,
    v_mission.custodian_user_id,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_dest_id, 'currency', v_mission.currency, 'direction', 'debit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_mission.custody_ledger_account_id, 'currency', v_mission.currency, 'direction', 'credit', 'amount', p_amount)
    ),
    v_mission.custody_ledger_account_id,
    v_dest_id,
    NULL,
    0,
    now(),
    NULL,
    p_idempotency_key
  );

  v_remaining := v_remaining - p_amount;
  UPDATE public.spending_missions
  SET amount_returned = amount_returned + p_amount,
      status = CASE WHEN v_remaining <= 0 THEN 'settled' ELSE 'partially_settled' END,
      settled_at = CASE WHEN v_remaining <= 0 THEN now() ELSE settled_at END,
      updated_at = now()
  WHERE id = p_mission_id;

  INSERT INTO public.receipt_confirmations (
    household_id, entity_type, entity_id, confirmed_by, amount, currency, notes
  ) VALUES (
    p_household_id, 'cash_return', p_mission_id, v_uid, p_amount, v_mission.currency,
    CASE WHEN p_return_to_pool THEN 'Returned to pool' ELSE 'Returned to envelope' END
  );

  RETURN v_tx_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_settle_reimbursement(
  p_household_id uuid,
  p_reimbursement_id uuid,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reimb record;
  v_clearing_id uuid;
  v_to_env_ledger_id uuid;
  v_tx_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'settle_reimbursement') THEN
    RAISE EXCEPTION 'Unauthorized: settle_reimbursement permission required.';
  END IF;

  SELECT * INTO v_reimb FROM public.reimbursements
  WHERE id = p_reimbursement_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_reimb.id IS NULL THEN
    RAISE EXCEPTION 'Reimbursement not found.';
  END IF;

  IF v_reimb.status = 'completed' THEN
    RETURN v_reimb.settlement_transaction_id;
  END IF;

  IF v_reimb.status NOT IN ('pending', 'awaiting_cash_transfer', 'awaiting_confirmation') THEN
    RAISE EXCEPTION 'Reimbursement in status % cannot be settled.', v_reimb.status;
  END IF;

  v_clearing_id := public.ensure_system_ledger_account(p_household_id, 'system_reimbursement_clearing', v_reimb.currency);
  SELECT ledger_account_id INTO v_to_env_ledger_id FROM public.envelopes WHERE id = v_reimb.to_envelope_id;

  -- Settlement restores the source envelope WITHOUT creating a second expense
  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'reimbursement_settlement',
    v_reimb.currency,
    v_reimb.amount,
    'Reimbursement settlement restoring source envelope',
    v_uid,
    v_reimb.responsible_user_id,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_to_env_ledger_id, 'currency', v_reimb.currency, 'direction', 'debit', 'amount', v_reimb.amount),
      jsonb_build_object('ledger_account_id', v_clearing_id, 'currency', v_reimb.currency, 'direction', 'credit', 'amount', v_reimb.amount)
    ),
    v_clearing_id,
    v_to_env_ledger_id,
    NULL,
    0,
    now(),
    v_reimb.earmark_transaction_id,
    p_idempotency_key
  );

  UPDATE public.reimbursements
  SET status = 'completed',
      settlement_transaction_id = v_tx_id,
      settled_at = now(),
      updated_at = now()
  WHERE id = p_reimbursement_id;

  INSERT INTO public.receipt_confirmations (
    household_id, entity_type, entity_id, confirmed_by, amount, currency, notes
  ) VALUES (
    p_household_id, 'reimbursement', p_reimbursement_id, v_uid, v_reimb.amount, v_reimb.currency, 'Reimbursement settled'
  );

  RETURN v_tx_id;
END;
$$;

-- Cash Transfers Between Household Members (Confirmation Required Before Custody Shift)
CREATE OR REPLACE FUNCTION public.rpc_initiate_cash_transfer(
  p_household_id uuid,
  p_to_user_id uuid,
  p_amount numeric,
  p_currency text,
  p_purpose text,
  p_mission_id uuid DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ccy text := upper(p_currency);
  v_transfer_id uuid;
  v_sender_custody numeric;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'transfer_cash') THEN
    RAISE EXCEPTION 'Unauthorized: transfer_cash permission required.';
  END IF;

  IF p_to_user_id = v_uid THEN
    RAISE EXCEPTION 'Cannot transfer cash to yourself.';
  END IF;

  SELECT COALESCE(cached_balance, 0) INTO v_sender_custody
  FROM public.ledger_accounts
  WHERE household_id = p_household_id AND kind = 'custody' AND owner_user_id = v_uid AND currency = v_ccy;

  IF COALESCE(v_sender_custody, 0) < p_amount THEN
    RAISE EXCEPTION 'Insufficient cash in custody (available: %, requested: %).', COALESCE(v_sender_custody, 0), p_amount;
  END IF;

  INSERT INTO public.cash_transfers (
    household_id, from_user_id, to_user_id, mission_id, currency, amount, purpose, status
  ) VALUES (
    p_household_id, v_uid, p_to_user_id, p_mission_id, v_ccy, p_amount, p_purpose, 'pending'
  )
  RETURNING id INTO v_transfer_id;

  PERFORM public.create_notification(
    p_household_id, p_to_user_id, 'cash_transfer',
    'Confirm cash receipt',
    'Please confirm you received ' || p_amount || ' ' || v_ccy || ' (' || p_purpose || ').',
    '/custody', 'cash_transfer', v_transfer_id
  );

  RETURN v_transfer_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_confirm_cash_transfer(
  p_household_id uuid,
  p_transfer_id uuid,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ct record;
  v_from_custody_id uuid;
  v_to_custody_id uuid;
  v_tx_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized.';
  END IF;

  SELECT * INTO v_ct FROM public.cash_transfers
  WHERE id = p_transfer_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_ct.id IS NULL THEN
    RAISE EXCEPTION 'Cash transfer not found.';
  END IF;

  IF v_ct.to_user_id <> v_uid THEN
    RAISE EXCEPTION 'Only the intended recipient can confirm receipt of a cash transfer.';
  END IF;

  IF v_ct.status <> 'pending' THEN
    RAISE EXCEPTION 'Cash transfer is already %.', v_ct.status;
  END IF;

  v_from_custody_id := public.ensure_custody_ledger_account(p_household_id, v_ct.from_user_id, v_ct.currency);
  v_to_custody_id := public.ensure_custody_ledger_account(p_household_id, v_ct.to_user_id, v_ct.currency);

  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'cash_transfer',
    v_ct.currency,
    v_ct.amount,
    'Confirmed cash transfer: ' || v_ct.purpose,
    v_uid,
    v_ct.to_user_id,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_to_custody_id, 'currency', v_ct.currency, 'direction', 'debit', 'amount', v_ct.amount),
      jsonb_build_object('ledger_account_id', v_from_custody_id, 'currency', v_ct.currency, 'direction', 'credit', 'amount', v_ct.amount)
    ),
    v_from_custody_id,
    v_to_custody_id,
    NULL,
    0,
    now(),
    NULL,
    p_idempotency_key
  );

  UPDATE public.cash_transfers
  SET status = 'completed', ledger_transaction_id = v_tx_id, confirmed_at = now(), updated_at = now()
  WHERE id = p_transfer_id;

  IF v_ct.mission_id IS NOT NULL THEN
    UPDATE public.spending_missions
    SET amount_transferred_out = amount_transferred_out + v_ct.amount,
        updated_at = now()
    WHERE id = v_ct.mission_id;
  END IF;

  INSERT INTO public.receipt_confirmations (
    household_id, entity_type, entity_id, confirmed_by, amount, currency, notes
  ) VALUES (
    p_household_id, 'cash_transfer', p_transfer_id, v_uid, v_ct.amount, v_ct.currency, v_ct.purpose
  );

  RETURN v_tx_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_reject_cash_transfer(
  p_household_id uuid,
  p_transfer_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ct record;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized.';
  END IF;

  SELECT * INTO v_ct FROM public.cash_transfers
  WHERE id = p_transfer_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_ct.id IS NULL OR v_ct.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending cash transfer not found.';
  END IF;

  IF v_ct.to_user_id <> v_uid AND v_ct.from_user_id <> v_uid THEN
    RAISE EXCEPTION 'Only sender or recipient can cancel/reject this transfer.';
  END IF;

  UPDATE public.cash_transfers
  SET status = CASE WHEN v_uid = v_ct.to_user_id THEN 'rejected' ELSE 'cancelled' END,
      rejected_reason = p_reason,
      updated_at = now()
  WHERE id = p_transfer_id;
END;
$$;

-- =============================================================================
-- 5. SAVINGS & NON-BYPASSABLE DUAL APPROVAL WORKFLOW
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_create_savings_account(
  p_household_id uuid,
  p_name text,
  p_currency text,
  p_savings_type public.savings_type DEFAULT 'emergency',
  p_target_amount numeric DEFAULT NULL,
  p_target_date date DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_is_shared boolean DEFAULT true,
  p_required_approvals integer DEFAULT 2
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ccy text := upper(p_currency);
  v_ledger_id uuid;
  v_savings_id uuid;
  v_req smallint;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'manage_savings') THEN
    RAISE EXCEPTION 'Unauthorized: manage_savings permission required.';
  END IF;

  v_req := CASE WHEN p_is_shared THEN GREATEST(2, p_required_approvals) ELSE GREATEST(1, p_required_approvals) END;

  INSERT INTO public.ledger_accounts (household_id, kind, currency, name, is_system)
  VALUES (p_household_id, 'savings', v_ccy, btrim(p_name) || ' Savings', false)
  RETURNING id INTO v_ledger_id;

  INSERT INTO public.savings_accounts (
    household_id, ledger_account_id, name, savings_type, currency,
    target_amount, target_date, description, is_shared, required_approvals, created_by
  ) VALUES (
    p_household_id, v_ledger_id, btrim(p_name), p_savings_type, v_ccy,
    p_target_amount, p_target_date, p_description, p_is_shared, v_req, v_uid
  )
  RETURNING id INTO v_savings_id;

  RETURN v_savings_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_contribute_savings(
  p_household_id uuid,
  p_savings_account_id uuid,
  p_source_ledger_account_id uuid,
  p_amount numeric,
  p_description text DEFAULT 'Savings contribution',
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sav record;
  v_src record;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized.';
  END IF;

  SELECT * INTO v_sav FROM public.savings_accounts
  WHERE id = p_savings_account_id AND household_id = p_household_id;

  SELECT * INTO v_src FROM public.ledger_accounts
  WHERE id = p_source_ledger_account_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_sav.id IS NULL OR v_src.id IS NULL THEN
    RAISE EXCEPTION 'Savings account or source account not found.';
  END IF;

  IF v_src.currency <> v_sav.currency THEN
    RAISE EXCEPTION 'Currency mismatch between source (%) and savings (%). Use FX conversion first.', v_src.currency, v_sav.currency;
  END IF;

  IF v_src.cached_balance < p_amount THEN
    RAISE EXCEPTION 'Insufficient source balance for savings contribution.';
  END IF;

  RETURN public.post_double_entry_tx(
    p_household_id,
    'savings_contribution',
    v_sav.currency,
    p_amount,
    p_description,
    v_uid,
    v_uid,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_sav.ledger_account_id, 'currency', v_sav.currency, 'direction', 'debit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_src.id, 'currency', v_sav.currency, 'direction', 'credit', 'amount', p_amount)
    ),
    v_src.id,
    v_sav.ledger_account_id,
    NULL,
    0,
    now(),
    NULL,
    p_idempotency_key
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_request_savings_withdrawal(
  p_household_id uuid,
  p_savings_account_id uuid,
  p_destination_ledger_account_id uuid,
  p_amount numeric,
  p_purpose text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_sav record;
  v_bal numeric;
  v_req_id uuid;
  v_approver record;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'request_savings_withdrawal') THEN
    RAISE EXCEPTION 'Unauthorized: request_savings_withdrawal permission required.';
  END IF;

  SELECT s.*, la.cached_balance INTO v_sav
  FROM public.savings_accounts s
  JOIN public.ledger_accounts la ON la.id = s.ledger_account_id
  WHERE s.id = p_savings_account_id AND s.household_id = p_household_id;

  IF v_sav.id IS NULL THEN
    RAISE EXCEPTION 'Savings account not found.';
  END IF;

  IF p_amount <= 0 OR p_amount > v_sav.cached_balance THEN
    RAISE EXCEPTION 'Withdrawal amount (%) must be positive and not exceed savings balance (%).', p_amount, v_sav.cached_balance;
  END IF;

  INSERT INTO public.savings_withdrawal_requests (
    household_id, savings_account_id, destination_ledger_account_id,
    requested_by, currency, amount, purpose, required_approvals, status
  ) VALUES (
    p_household_id, p_savings_account_id, p_destination_ledger_account_id,
    v_uid, v_sav.currency, p_amount, p_purpose, v_sav.required_approvals, 'pending_approval'
  )
  RETURNING id INTO v_req_id;

  FOR v_approver IN
    SELECT user_id FROM public.household_members
    WHERE household_id = p_household_id AND status = 'active'
      AND role IN ('owner', 'approver') AND user_id <> v_uid
  LOOP
    PERFORM public.create_notification(
      p_household_id, v_approver.user_id, 'savings_approval',
      'Savings withdrawal approval needed',
      'Request for ' || p_amount || ' ' || v_sav.currency || ' from ' || v_sav.name || ': ' || p_purpose,
      '/savings', 'savings_withdrawal_request', v_req_id
    );
  END LOOP;

  RETURN v_req_id;
END;
$$;

-- NON-BYPASSABLE: Requester can NEVER approve own withdrawal; owners CANNOT bypass dual approval
CREATE OR REPLACE FUNCTION public.rpc_decide_savings_withdrawal(
  p_household_id uuid,
  p_request_id uuid,
  p_decision public.approval_decision,
  p_comment text DEFAULT NULL
)
RETURNS public.withdrawal_status
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req record;
  v_approvals integer;
  v_new_status public.withdrawal_status;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'approve_savings_withdrawal') THEN
    RAISE EXCEPTION 'Unauthorized: approve_savings_withdrawal permission required.';
  END IF;

  SELECT * INTO v_req FROM public.savings_withdrawal_requests
  WHERE id = p_request_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Withdrawal request not found.';
  END IF;

  IF v_req.status <> 'pending_approval' THEN
    RAISE EXCEPTION 'Withdrawal request is no longer pending approval (status: %).', v_req.status;
  END IF;

  IF v_req.requested_by = v_uid THEN
    RAISE EXCEPTION 'Policy violation: Requesters cannot approve or reject their own savings withdrawal.';
  END IF;

  INSERT INTO public.approval_records (
    household_id, entity_type, entity_id, approver_user_id, decision, comment
  ) VALUES (
    p_household_id, 'savings_withdrawal_request', p_request_id, v_uid, p_decision, p_comment
  );

  IF p_decision = 'rejected' THEN
    v_new_status := 'rejected';
    UPDATE public.savings_withdrawal_requests
    SET status = 'rejected', updated_at = now()
    WHERE id = p_request_id;
  ELSE
    SELECT count(*) INTO v_approvals
    FROM public.approval_records
    WHERE entity_type = 'savings_withdrawal_request'
      AND entity_id = p_request_id
      AND decision = 'approved';

    v_new_status := CASE WHEN v_approvals >= v_req.required_approvals THEN 'approved' ELSE 'pending_approval' END;

    UPDATE public.savings_withdrawal_requests
    SET approval_count = v_approvals,
        status = v_new_status,
        updated_at = now()
    WHERE id = p_request_id;
  END IF;

  PERFORM public.write_audit_log(
    p_household_id, v_uid, 'savings_withdrawal.' || p_decision::text,
    'savings_withdrawal_request', p_request_id,
    jsonb_build_object('new_status', v_new_status, 'comment', p_comment)
  );

  RETURN v_new_status;
END;
$$;

-- Separate EXECUTION state: refuses to execute unless ALL approvals are met
CREATE OR REPLACE FUNCTION public.rpc_execute_savings_withdrawal(
  p_household_id uuid,
  p_request_id uuid,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req record;
  v_sav record;
  v_approval_count integer;
  v_tx_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'execute_savings_withdrawal') THEN
    RAISE EXCEPTION 'Unauthorized: execute_savings_withdrawal permission required.';
  END IF;

  SELECT * INTO v_req FROM public.savings_withdrawal_requests
  WHERE id = p_request_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_req.id IS NULL THEN
    RAISE EXCEPTION 'Withdrawal request not found.';
  END IF;

  IF v_req.status = 'executed' THEN
    RETURN v_req.executed_transaction_id;
  END IF;

  IF v_req.status <> 'approved' THEN
    RAISE EXCEPTION 'Savings withdrawal must be fully approved before execution (current status: %).', v_req.status;
  END IF;

  -- Double-verify immutable approval_records count independently of status column
  SELECT count(*) INTO v_approval_count
  FROM public.approval_records
  WHERE entity_type = 'savings_withdrawal_request'
    AND entity_id = p_request_id
    AND decision = 'approved'
    AND approver_user_id <> v_req.requested_by;

  IF v_approval_count < v_req.required_approvals THEN
    RAISE EXCEPTION 'Insufficient valid non-self approvals (% of % required).', v_approval_count, v_req.required_approvals;
  END IF;

  SELECT s.*, la.cached_balance INTO v_sav
  FROM public.savings_accounts s
  JOIN public.ledger_accounts la ON la.id = s.ledger_account_id
  WHERE s.id = v_req.savings_account_id
  FOR UPDATE OF la;

  IF v_sav.cached_balance < v_req.amount THEN
    RAISE EXCEPTION 'Insufficient savings balance to execute withdrawal.';
  END IF;

  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'savings_withdrawal',
    v_req.currency,
    v_req.amount,
    'Approved savings withdrawal from ' || v_sav.name || ': ' || v_req.purpose,
    v_uid,
    v_req.requested_by,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_req.destination_ledger_account_id, 'currency', v_req.currency, 'direction', 'debit', 'amount', v_req.amount),
      jsonb_build_object('ledger_account_id', v_sav.ledger_account_id, 'currency', v_req.currency, 'direction', 'credit', 'amount', v_req.amount)
    ),
    v_sav.ledger_account_id,
    v_req.destination_ledger_account_id,
    NULL,
    0,
    now(),
    NULL,
    p_idempotency_key
  );

  UPDATE public.savings_withdrawal_requests
  SET status = 'executed',
      executed_transaction_id = v_tx_id,
      executed_by = v_uid,
      executed_at = now(),
      updated_at = now()
  WHERE id = p_request_id;

  RETURN v_tx_id;
END;
$$;

-- =============================================================================
-- 6. MONEY REQUESTS BETWEEN HOUSEHOLD MEMBERS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_create_money_request(
  p_household_id uuid,
  p_recipient_user_id uuid,
  p_amount numeric,
  p_currency text,
  p_purpose text,
  p_envelope_id uuid DEFAULT NULL,
  p_due_date date DEFAULT NULL,
  p_assign_to_custody boolean DEFAULT true
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_req_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'create_money_request') THEN
    RAISE EXCEPTION 'Unauthorized: create_money_request permission required.';
  END IF;

  INSERT INTO public.money_requests (
    household_id, requester_user_id, recipient_user_id, envelope_id,
    currency, amount, purpose, due_date, assign_to_custody, status
  ) VALUES (
    p_household_id, v_uid, p_recipient_user_id, p_envelope_id,
    upper(p_currency), p_amount, p_purpose, p_due_date, p_assign_to_custody, 'requested'
  )
  RETURNING id INTO v_req_id;

  PERFORM public.create_notification(
    p_household_id, p_recipient_user_id, 'money_request',
    'New money request',
    'Request for ' || p_amount || ' ' || upper(p_currency) || ': ' || p_purpose,
    '/requests', 'money_request', v_req_id
  );

  RETURN v_req_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_update_money_request_status(
  p_household_id uuid,
  p_request_id uuid,
  p_action text, -- 'approve', 'reject', 'send', 'confirm_received', 'cancel'
  p_source_ledger_account_id uuid DEFAULT NULL,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS public.money_request_status
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mr record;
  v_src_id uuid;
  v_dest_id uuid;
  v_tx_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized.';
  END IF;

  SELECT * INTO v_mr FROM public.money_requests
  WHERE id = p_request_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_mr.id IS NULL THEN
    RAISE EXCEPTION 'Money request not found.';
  END IF;

  IF p_action = 'approve' THEN
    IF v_mr.status <> 'requested' THEN RAISE EXCEPTION 'Request must be in requested status.'; END IF;
    IF v_mr.requester_user_id = v_uid THEN RAISE EXCEPTION 'Requester cannot approve their own request.'; END IF;
    UPDATE public.money_requests SET status = 'approved', approved_by = v_uid, notes = COALESCE(p_notes, notes), updated_at = now() WHERE id = p_request_id;
    RETURN 'approved';
  ELSIF p_action = 'reject' THEN
    IF v_mr.status NOT IN ('requested', 'approved') THEN RAISE EXCEPTION 'Cannot reject in current status.'; END IF;
    UPDATE public.money_requests SET status = 'rejected', notes = COALESCE(p_notes, notes), updated_at = now() WHERE id = p_request_id;
    RETURN 'rejected';
  ELSIF p_action = 'send' THEN
    IF v_mr.status NOT IN ('requested', 'approved') THEN RAISE EXCEPTION 'Request must be requested or approved before sending.'; END IF;
    IF v_mr.recipient_user_id <> v_uid AND NOT public.has_household_permission(p_household_id, 'transfer_funds') THEN
      RAISE EXCEPTION 'Only sender or authorized user can mark request sent.';
    END IF;
    v_src_id := COALESCE(p_source_ledger_account_id, v_mr.source_ledger_account_id);
    IF v_src_id IS NULL AND v_mr.envelope_id IS NOT NULL THEN
      SELECT ledger_account_id INTO v_src_id FROM public.envelopes WHERE id = v_mr.envelope_id;
    END IF;
    UPDATE public.money_requests
    SET status = 'sent', source_ledger_account_id = v_src_id, sent_at = now(), notes = COALESCE(p_notes, notes), updated_at = now()
    WHERE id = p_request_id;
    PERFORM public.create_notification(
      p_household_id, v_mr.requester_user_id, 'money_request',
      'Money sent — confirm receipt',
      'Confirm receipt of ' || v_mr.amount || ' ' || v_mr.currency || ' (' || v_mr.purpose || ').',
      '/requests', 'money_request', p_request_id
    );
    RETURN 'sent';
  ELSIF p_action = 'confirm_received' THEN
    IF v_mr.status <> 'sent' THEN RAISE EXCEPTION 'Money must be marked sent before confirming receipt.'; END IF;
    IF v_mr.requester_user_id <> v_uid THEN RAISE EXCEPTION 'Only the requester can confirm receipt.'; END IF;

    IF v_mr.source_ledger_account_id IS NOT NULL THEN
      v_dest_id := public.ensure_custody_ledger_account(p_household_id, v_mr.requester_user_id, v_mr.currency);
      v_tx_id := public.post_double_entry_tx(
        p_household_id,
        'money_request_transfer',
        v_mr.currency,
        v_mr.amount,
        'Money request completed: ' || v_mr.purpose,
        v_uid,
        v_mr.requester_user_id,
        jsonb_build_array(
          jsonb_build_object('ledger_account_id', v_dest_id, 'currency', v_mr.currency, 'direction', 'debit', 'amount', v_mr.amount),
          jsonb_build_object('ledger_account_id', v_mr.source_ledger_account_id, 'currency', v_mr.currency, 'direction', 'credit', 'amount', v_mr.amount)
        ),
        v_mr.source_ledger_account_id,
        v_dest_id,
        NULL,
        0,
        now(),
        NULL,
        p_idempotency_key
      );
    END IF;

    UPDATE public.money_requests
    SET status = 'completed',
        ledger_transaction_id = v_tx_id,
        received_at = now(),
        completed_at = now(),
        updated_at = now()
    WHERE id = p_request_id;

    INSERT INTO public.receipt_confirmations (
      household_id, entity_type, entity_id, confirmed_by, amount, currency, notes
    ) VALUES (
      p_household_id, 'money_request', p_request_id, v_uid, v_mr.amount, v_mr.currency, v_mr.purpose
    );

    RETURN 'completed';
  ELSIF p_action = 'cancel' THEN
    IF v_mr.requester_user_id <> v_uid THEN RAISE EXCEPTION 'Only the requester can cancel.'; END IF;
    UPDATE public.money_requests SET status = 'cancelled', updated_at = now() WHERE id = p_request_id;
    RETURN 'cancelled';
  ELSE
    RAISE EXCEPTION 'Unknown money request action: %', p_action;
  END IF;
END;
$$;

-- =============================================================================
-- 7. DAILY CASH RECONCILIATION & TRANSACTION REVERSALS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_submit_reconciliation(
  p_household_id uuid,
  p_currency text,
  p_reported_balance numeric,
  p_explanation text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ccy text := upper(p_currency);
  v_calc numeric := 0;
  v_diff numeric;
  v_rec_id uuid;
  v_status public.reconciliation_status;
  v_owner record;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'submit_reconciliation') THEN
    RAISE EXCEPTION 'Unauthorized: submit_reconciliation permission required.';
  END IF;

  SELECT COALESCE(cached_balance, 0) INTO v_calc
  FROM public.ledger_accounts
  WHERE household_id = p_household_id AND kind = 'custody' AND owner_user_id = v_uid AND currency = v_ccy;

  v_calc := COALESCE(v_calc, 0);
  v_diff := p_reported_balance - v_calc;
  v_status := CASE WHEN ABS(v_diff) < 0.00000001 THEN 'matched' ELSE 'discrepancy_open' END;

  INSERT INTO public.reconciliation_records (
    household_id, user_id, currency, calculated_balance, reported_balance, difference, explanation, status
  ) VALUES (
    p_household_id, v_uid, v_ccy, v_calc, p_reported_balance, v_diff, p_explanation, v_status
  )
  RETURNING id INTO v_rec_id;

  IF v_status = 'discrepancy_open' THEN
    INSERT INTO public.financial_discrepancies (
      household_id, reconciliation_id, user_id, currency, amount, explanation, status
    ) VALUES (
      p_household_id, v_rec_id, v_uid, v_ccy, v_diff, p_explanation, 'open'
    );

    FOR v_owner IN
      SELECT user_id FROM public.household_members
      WHERE household_id = p_household_id AND status = 'active' AND role IN ('owner', 'approver')
    LOOP
      PERFORM public.create_notification(
        p_household_id, v_owner.user_id, 'reconciliation_discrepancy',
        'Cash discrepancy reported',
        'Difference of ' || v_diff || ' ' || v_ccy || ' recorded during daily cash reconciliation.',
        '/custody', 'reconciliation', v_rec_id
      );
    END LOOP;
  END IF;

  RETURN v_rec_id;
END;
$$;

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
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'reverse_transaction') THEN
    RAISE EXCEPTION 'Unauthorized: reverse_transaction permission required.';
  END IF;

  SELECT * INTO v_orig FROM public.ledger_transactions
  WHERE id = p_transaction_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_orig.id IS NULL THEN
    RAISE EXCEPTION 'Transaction not found.';
  END IF;

  IF v_orig.status = 'reversed' THEN
    RETURN v_orig.reversed_by_transaction_id;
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

  RETURN v_rev_id;
END;
$$;
