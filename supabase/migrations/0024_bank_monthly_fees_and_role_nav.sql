-- Vellum Migration 0024: Automated Bank Monthly Charges
-- Adds configurable monthly maintenance charges on financial_accounts
-- and an idempotent atomic RPC to deduct due charges on/after the configured day.

-- =============================================================================
-- 1. FINANCIAL_ACCOUNTS MONTHLY CHARGE COLUMNS
-- =============================================================================

ALTER TABLE public.financial_accounts
  ADD COLUMN IF NOT EXISTS monthly_fee_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS monthly_fee_amount numeric(20, 8) NOT NULL DEFAULT 0 CHECK (monthly_fee_amount >= 0),
  ADD COLUMN IF NOT EXISTS monthly_fee_day smallint CHECK (monthly_fee_day IS NULL OR (monthly_fee_day >= 1 AND monthly_fee_day <= 31)),
  ADD COLUMN IF NOT EXISTS monthly_fee_description text NOT NULL DEFAULT 'Monthly bank maintenance fee',
  ADD COLUMN IF NOT EXISTS monthly_fee_last_charged_month text CHECK (
    monthly_fee_last_charged_month IS NULL OR monthly_fee_last_charged_month ~ '^[0-9]{4}-[0-9]{2}$'
  );

-- =============================================================================
-- 2. IDEMPOTENT MONTHLY BANK CHARGE PROCESSOR RPC
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_process_due_bank_monthly_fees(
  p_household_id uuid,
  p_as_of_date date DEFAULT current_date
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_month_key text := to_char(p_as_of_date, 'YYYY-MM');
  v_days_in_month integer := EXTRACT(
    DAY FROM (date_trunc('month', p_as_of_date) + interval '1 month - 1 day')
  )::integer;
  v_today_day integer := EXTRACT(DAY FROM p_as_of_date)::integer;
  v_effective_day integer;
  v_actor uuid;
  v_idem text;
  v_desc text;
  v_fee_sys_id uuid;
  v_entries jsonb;
  v_tx_id uuid;
  v_expense_id uuid;
  v_existing_tx uuid;
  v_processed integer := 0;
  v_charges jsonb := '[]'::jsonb;
  fa record;
  v_member record;
BEGIN
  IF v_uid IS NOT NULL AND NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized: household membership required.';
  END IF;

  FOR fa IN
    SELECT *
    FROM public.financial_accounts
    WHERE household_id = p_household_id
      AND is_archived = false
      AND monthly_fee_enabled = true
      AND monthly_fee_amount > 0
      AND monthly_fee_day IS NOT NULL
    ORDER BY id ASC
    FOR UPDATE
  LOOP
    v_effective_day := LEAST(fa.monthly_fee_day::integer, v_days_in_month);

    IF v_today_day < v_effective_day THEN
      CONTINUE;
    END IF;

    IF fa.monthly_fee_last_charged_month IS NOT NULL
       AND fa.monthly_fee_last_charged_month >= v_month_key THEN
      CONTINUE;
    END IF;

    v_actor := COALESCE(
      v_uid,
      fa.created_by,
      (
        SELECT hm.user_id
        FROM public.household_members hm
        WHERE hm.household_id = p_household_id
          AND hm.role = 'owner'
          AND hm.status = 'active'
        ORDER BY hm.joined_at ASC
        LIMIT 1
      )
    );

    IF v_actor IS NULL THEN
      CONTINUE;
    END IF;

    v_idem := 'bank-monthly-fee:' || fa.id::text || ':' || v_month_key;
    v_desc := COALESCE(NULLIF(btrim(fa.monthly_fee_description), ''), 'Monthly bank maintenance fee')
      || ' (' || fa.name || ' · ' || v_month_key || ')';

    SELECT id INTO v_existing_tx
    FROM public.ledger_transactions
    WHERE household_id = p_household_id
      AND idempotency_key = v_idem
    LIMIT 1;

    IF v_existing_tx IS NULL THEN
      v_fee_sys_id := public.ensure_system_ledger_account(p_household_id, 'system_fee', fa.currency);

      v_entries := jsonb_build_array(
        jsonb_build_object(
          'ledger_account_id', v_fee_sys_id,
          'currency', fa.currency,
          'direction', 'debit',
          'amount', fa.monthly_fee_amount
        ),
        jsonb_build_object(
          'ledger_account_id', fa.ledger_account_id,
          'currency', fa.currency,
          'direction', 'credit',
          'amount', fa.monthly_fee_amount
        )
      );

      v_tx_id := public.post_double_entry_tx(
        p_household_id,
        'expense',
        fa.currency,
        fa.monthly_fee_amount,
        v_desc,
        v_actor,
        v_actor,
        v_entries,
        fa.ledger_account_id,
        v_fee_sys_id,
        NULL,
        0,
        now(),
        NULL,
        v_idem,
        jsonb_build_object(
          'source', 'bank_monthly_fee',
          'financial_account_id', fa.id,
          'month', v_month_key,
          'day', fa.monthly_fee_day
        )
      );

      INSERT INTO public.expenses (
        household_id,
        transaction_id,
        envelope_id,
        merchant_name,
        category,
        amount,
        fee_amount,
        currency,
        payment_method,
        purchased_by,
        cash_owner_user_id,
        description,
        icon,
        is_wrong_envelope,
        occurred_at
      ) VALUES (
        p_household_id,
        v_tx_id,
        NULL,
        fa.name,
        'Bank Fees',
        fa.monthly_fee_amount,
        0,
        fa.currency,
        'bank_auto_fee',
        v_actor,
        v_actor,
        v_desc,
        'bank',
        false,
        now()
      )
      RETURNING id INTO v_expense_id;

      FOR v_member IN
        SELECT user_id
        FROM public.household_members
        WHERE household_id = p_household_id
          AND status = 'active'
          AND (role = 'owner' OR user_id = COALESCE(fa.custodian_user_id, v_actor))
      LOOP
        PERFORM public.create_notification(
          p_household_id,
          v_member.user_id,
          'bank_monthly_fee',
          'Monthly bank charge deducted',
          v_desc || ' — ' || fa.currency || ' ' || round(fa.monthly_fee_amount, 2)::text,
          '/accounts',
          'financial_account',
          fa.id
        );
      END LOOP;

      PERFORM public.write_audit_log(
        p_household_id,
        v_actor,
        'account.monthly_fee_charged',
        'financial_account',
        fa.id,
        jsonb_build_object(
          'amount', fa.monthly_fee_amount,
          'currency', fa.currency,
          'month', v_month_key,
          'expense_id', v_expense_id,
          'transaction_id', v_tx_id
        )
      );

      v_charges := v_charges || jsonb_build_array(
        jsonb_build_object(
          'account_id', fa.id,
          'account_name', fa.name,
          'amount', fa.monthly_fee_amount,
          'currency', fa.currency,
          'month', v_month_key
        )
      );
      v_processed := v_processed + 1;
    END IF;

    UPDATE public.financial_accounts
    SET monthly_fee_last_charged_month = v_month_key,
        updated_at = now()
    WHERE id = fa.id;
  END LOOP;

  RETURN jsonb_build_object(
    'processed_count', v_processed,
    'month', v_month_key,
    'charges', v_charges
  );
END;
$$;

-- =============================================================================
-- 3. GRANTS & POSTGREST SCHEMA RELOAD
-- =============================================================================

REVOKE ALL ON FUNCTION public.rpc_process_due_bank_monthly_fees(uuid, date) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.rpc_process_due_bank_monthly_fees(uuid, date) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_process_due_bank_monthly_fees(uuid, date) TO authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_process_due_bank_monthly_fees(uuid, date) TO service_role;
  END IF;
END $$;

DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
