-- Vellum Migration 0012: Expanded Currencies, Declared Household Currencies,
-- Private/Shared Side Income (RLS-enforced), Vellum Theme Default, and
-- Foreign-Currency Direct Expense Auto-Account Support

-- 1. Expand global currencies catalog
INSERT INTO public.currencies (code, name, symbol, decimals, is_crypto) VALUES
  ('AED', 'UAE Dirham', 'د.إ', 2, false),
  ('CAD', 'Canadian Dollar', 'CA$', 2, false),
  ('AUD', 'Australian Dollar', 'A$', 2, false),
  ('CHF', 'Swiss Franc', 'CHF', 2, false),
  ('INR', 'Indian Rupee', '₹', 2, false),
  ('JPY', 'Japanese Yen', '¥', 0, false),
  ('CNY', 'Chinese Yuan', '¥', 2, false),
  ('RWF', 'Rwandan Franc', 'FRw', 0, false),
  ('NGN', 'Nigerian Naira', '₦', 2, false)
ON CONFLICT (code) DO NOTHING;

-- 2. Add declared_currencies array to households
ALTER TABLE public.households
  ADD COLUMN IF NOT EXISTS declared_currencies text[] NOT NULL DEFAULT ARRAY['TZS', 'USD']::text[];

UPDATE public.households
SET declared_currencies = (
  SELECT ARRAY_AGG(DISTINCT c ORDER BY c)
  FROM unnest(COALESCE(declared_currencies, ARRAY[]::text[]) || ARRAY[base_currency, 'USD']::text[]) AS c
);

-- 3. Add 'vellum' to user_settings.color_scheme and make it default
DO $$
DECLARE
  v_con record;
BEGIN
  FOR v_con IN
    SELECT conname
    FROM pg_constraint
    WHERE conrelid = 'public.user_settings'::regclass
      AND contype = 'c'
      AND pg_get_constraintdef(oid) ILIKE '%color_scheme%'
  LOOP
    EXECUTE format('ALTER TABLE public.user_settings DROP CONSTRAINT %I', v_con.conname);
  END LOOP;
END $$;

ALTER TABLE public.user_settings
  ADD CONSTRAINT user_settings_color_scheme_check
  CHECK (color_scheme IN ('vellum', 'emerald', 'ocean', 'indigo', 'amber', 'rose', 'slate', 'forest', 'violet'));

ALTER TABLE public.user_settings
  ALTER COLUMN color_scheme SET DEFAULT 'vellum';

-- 4. Create side_incomes table with database-enforced Private / Shared visibility
CREATE TABLE IF NOT EXISTS public.side_incomes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  source_name text NOT NULL CHECK (char_length(trim(source_name)) >= 1),
  amount numeric(20, 8) NOT NULL CHECK (amount > 0),
  currency text NOT NULL REFERENCES public.currencies(code),
  frequency text NOT NULL DEFAULT 'one_time' CHECK (frequency IN ('one_time', 'weekly', 'biweekly', 'monthly', 'quarterly', 'annual')),
  is_shared_with_household boolean NOT NULL DEFAULT false,
  received_at timestamptz NOT NULL DEFAULT now(),
  notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_side_incomes_household_owner
  ON public.side_incomes(household_id, owner_user_id, received_at DESC);

ALTER TABLE public.side_incomes ENABLE ROW LEVEL SECURITY;

CREATE POLICY side_incomes_select ON public.side_incomes
  FOR SELECT TO authenticated
  USING (
    public.is_household_member(household_id)
    AND (owner_user_id = (select auth.uid()) OR is_shared_with_household = true)
  );

CREATE POLICY side_incomes_insert ON public.side_incomes
  FOR INSERT TO authenticated
  WITH CHECK (
    public.is_household_member(household_id)
    AND owner_user_id = (select auth.uid())
  );

CREATE POLICY side_incomes_update ON public.side_incomes
  FOR UPDATE TO authenticated
  USING (
    public.is_household_member(household_id)
    AND owner_user_id = (select auth.uid())
  )
  WITH CHECK (
    public.is_household_member(household_id)
    AND owner_user_id = (select auth.uid())
  );

CREATE POLICY side_incomes_delete ON public.side_incomes
  FOR DELETE TO authenticated
  USING (
    public.is_household_member(household_id)
    AND owner_user_id = (select auth.uid())
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.side_incomes TO authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.side_incomes FROM anon;
  END IF;
END $$;

-- 5. Enhance rpc_record_expense (preserving 0005 reimbursement direction & cycle completion)
--    to auto-create Cash (<CCY>) account for direct foreign-currency expenses.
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
  v_cycle record;
  v_schedule record;
  v_next_due date;
  v_member record;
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
  ELSIF p_envelope_id IS NOT NULL THEN
    v_source_id := v_target_env.ledger_account_id;
  ELSE
    -- Direct expense in any declared foreign currency: reuse existing account or auto-create Cash (<CCY>)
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
        status = CASE WHEN v_remaining <= 0 THEN 'settled'::public.mission_status ELSE 'partially_settled'::public.mission_status END,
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

  -- Complete upcoming scheduled payment cycle and auto-create the NEXT cycle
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

REVOKE EXECUTE ON FUNCTION public.rpc_record_expense(
  uuid, uuid, numeric, text, text, uuid, uuid, text, text, text, timestamptz, text, text
) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_record_expense(
      uuid, uuid, numeric, text, text, uuid, uuid, text, text, text, timestamptz, text, text
    ) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_record_expense(
      uuid, uuid, numeric, text, text, uuid, uuid, text, text, text, timestamptz, text, text
    ) TO authenticated;
  END IF;
END $$;
