-- Vellum Migration 0021 (Wave 1): Split Transactions, Recurring Bills & Price-Hike Alerts,
-- Transaction Comments with @mentions, and Cross-Envelope Transaction Tags.
-- Strictly additive DDL — zero destructive DROP statements.

-- =============================================================================
-- 1. EXPENSE SPLITS & TAGS
-- =============================================================================

ALTER TABLE public.expenses
  ADD COLUMN IF NOT EXISTS is_split boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS tags text[] NOT NULL DEFAULT '{}'::text[];

CREATE INDEX IF NOT EXISTS idx_expenses_tags_gin
  ON public.expenses USING gin (tags);

CREATE TABLE IF NOT EXISTS public.expense_splits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  expense_id uuid NOT NULL REFERENCES public.expenses(id) ON DELETE CASCADE,
  envelope_id uuid REFERENCES public.envelopes(id) ON DELETE SET NULL,
  source_ledger_account_id uuid NOT NULL REFERENCES public.ledger_accounts(id),
  amount numeric(20, 8) NOT NULL CHECK (amount > 0),
  category text,
  notes text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_expense_splits_expense
  ON public.expense_splits (household_id, expense_id);
CREATE INDEX IF NOT EXISTS idx_expense_splits_envelope
  ON public.expense_splits (household_id, envelope_id);

ALTER TABLE public.expense_splits ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'expense_splits' AND policyname = 'expense_splits_select'
  ) THEN
    CREATE POLICY expense_splits_select ON public.expense_splits
      FOR SELECT TO authenticated
      USING (public.is_household_member(household_id));
  END IF;
END $$;

-- =============================================================================
-- 2. TRANSACTION TAGS (SEPARATE FROM IMMUTABLE LEDGER_TRANSACTIONS)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.transaction_tags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL REFERENCES public.ledger_transactions(id) ON DELETE CASCADE,
  tag text NOT NULL CHECK (length(btrim(tag)) > 0),
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (transaction_id, tag)
);

CREATE INDEX IF NOT EXISTS idx_transaction_tags_tag
  ON public.transaction_tags (household_id, tag);
CREATE INDEX IF NOT EXISTS idx_transaction_tags_tx
  ON public.transaction_tags (household_id, transaction_id);

ALTER TABLE public.transaction_tags ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'transaction_tags' AND policyname = 'transaction_tags_select'
  ) THEN
    CREATE POLICY transaction_tags_select ON public.transaction_tags
      FOR SELECT TO authenticated
      USING (public.is_household_member(household_id));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'transaction_tags' AND policyname = 'transaction_tags_insert'
  ) THEN
    CREATE POLICY transaction_tags_insert ON public.transaction_tags
      FOR INSERT TO authenticated
      WITH CHECK (
        public.is_household_member(household_id)
        AND created_by = (select auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'transaction_tags' AND policyname = 'transaction_tags_delete'
  ) THEN
    CREATE POLICY transaction_tags_delete ON public.transaction_tags
      FOR DELETE TO authenticated
      USING (public.is_household_member(household_id));
  END IF;
END $$;

-- =============================================================================
-- 3. RECURRING BILLS & SUBSCRIPTIONS
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.recurring_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) > 0),
  merchant_name text,
  category text,
  icon text NOT NULL DEFAULT 'schedule',
  currency text NOT NULL,
  expected_amount numeric(20, 8) NOT NULL CHECK (expected_amount > 0),
  last_paid_amount numeric(20, 8),
  last_paid_at timestamptz,
  frequency text NOT NULL CHECK (frequency IN ('weekly', 'biweekly', 'monthly', 'quarterly', 'semiannual', 'yearly')),
  next_due_date date NOT NULL,
  auto_pay boolean NOT NULL DEFAULT false,
  envelope_id uuid REFERENCES public.envelopes(id) ON DELETE SET NULL,
  source_ledger_account_id uuid REFERENCES public.ledger_accounts(id) ON DELETE SET NULL,
  payment_method text NOT NULL DEFAULT 'bank_transfer',
  reminder_days_before integer NOT NULL DEFAULT 3,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'archived')),
  notes text,
  created_by uuid NOT NULL REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_recurring_bills_due
  ON public.recurring_bills (household_id, status, next_due_date);

ALTER TABLE public.recurring_bills ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'recurring_bills' AND policyname = 'recurring_bills_select'
  ) THEN
    CREATE POLICY recurring_bills_select ON public.recurring_bills
      FOR SELECT TO authenticated
      USING (public.is_household_member(household_id));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'recurring_bills' AND policyname = 'recurring_bills_insert'
  ) THEN
    CREATE POLICY recurring_bills_insert ON public.recurring_bills
      FOR INSERT TO authenticated
      WITH CHECK (
        (
          public.has_household_permission(household_id, 'manage_envelopes')
          OR public.has_household_permission(household_id, 'record_expense')
        )
        AND created_by = (select auth.uid())
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'recurring_bills' AND policyname = 'recurring_bills_update'
  ) THEN
    CREATE POLICY recurring_bills_update ON public.recurring_bills
      FOR UPDATE TO authenticated
      USING (
        public.has_household_permission(household_id, 'manage_envelopes')
        OR public.has_household_permission(household_id, 'record_expense')
      )
      WITH CHECK (
        public.has_household_permission(household_id, 'manage_envelopes')
        OR public.has_household_permission(household_id, 'record_expense')
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'recurring_bills' AND policyname = 'recurring_bills_delete'
  ) THEN
    CREATE POLICY recurring_bills_delete ON public.recurring_bills
      FOR DELETE TO authenticated
      USING (
        public.has_household_permission(household_id, 'manage_envelopes')
        OR public.has_household_permission(household_id, 'record_expense')
      );
  END IF;
END $$;

-- =============================================================================
-- 4. TRANSACTION COMMENTS & @MENTIONS
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.transaction_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  transaction_id uuid NOT NULL REFERENCES public.ledger_transactions(id) ON DELETE CASCADE,
  author_user_id uuid NOT NULL REFERENCES auth.users(id),
  body text NOT NULL CHECK (length(btrim(body)) > 0),
  mentioned_user_ids uuid[] NOT NULL DEFAULT '{}'::uuid[],
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_transaction_comments_tx
  ON public.transaction_comments (household_id, transaction_id, created_at);

ALTER TABLE public.transaction_comments ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'transaction_comments' AND policyname = 'transaction_comments_select'
  ) THEN
    CREATE POLICY transaction_comments_select ON public.transaction_comments
      FOR SELECT TO authenticated
      USING (public.is_household_member(household_id));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'transaction_comments' AND policyname = 'transaction_comments_delete'
  ) THEN
    CREATE POLICY transaction_comments_delete ON public.transaction_comments
      FOR DELETE TO authenticated
      USING (
        author_user_id = (select auth.uid())
        AND public.is_household_member(household_id)
      );
  END IF;
END $$;

-- Grants for authenticated role (guarded for PGlite compatibility)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT ON public.expense_splits TO authenticated;
    GRANT SELECT, INSERT, DELETE ON public.transaction_tags TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.recurring_bills TO authenticated;
    GRANT SELECT, DELETE ON public.transaction_comments TO authenticated;
  END IF;
END $$;

-- =============================================================================
-- 5. RPC: RECORD SPLIT EXPENSE (ATOMIC MULTI-ENVELOPE / ACCOUNT)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_record_split_expense(
  p_household_id uuid,
  p_currency text,
  p_description text,
  p_splits jsonb,
  p_merchant_name text DEFAULT NULL,
  p_payment_method text DEFAULT 'cash',
  p_occurred_at timestamptz DEFAULT now(),
  p_receipt_path text DEFAULT NULL,
  p_tags text[] DEFAULT '{}'::text[],
  p_icon text DEFAULT NULL,
  p_fee_amount numeric DEFAULT 0,
  p_fee_ledger_account_id uuid DEFAULT NULL,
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
  v_fee numeric := COALESCE(p_fee_amount, 0);
  v_total numeric := 0;
  v_item jsonb;
  v_env_id uuid;
  v_src_id uuid;
  v_first_src_id uuid;
  v_fee_src_id uuid;
  v_amt numeric;
  v_env record;
  v_expense_sys_id uuid;
  v_fee_sys_id uuid;
  v_merchant_id uuid;
  v_entries jsonb := '[]'::jsonb;
  v_tx_id uuid;
  v_expense_id uuid;
  v_norm_tags text[] := '{}'::text[];
  v_tag text;
  v_split_records jsonb := '[]'::jsonb;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'record_expense') THEN
    RAISE EXCEPTION 'Unauthorized: record_expense permission required.';
  END IF;

  IF p_splits IS NULL OR jsonb_typeof(p_splits) <> 'array' OR jsonb_array_length(p_splits) < 2 THEN
    RAISE EXCEPTION 'A split expense requires at least 2 split lines.';
  END IF;

  IF v_fee < 0 THEN
    RAISE EXCEPTION 'Bank charges cannot be negative.';
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_splits) LOOP
    v_amt := (v_item ->> 'amount')::numeric;
    IF v_amt IS NULL OR v_amt <= 0 THEN
      RAISE EXCEPTION 'Every split line amount must be greater than zero.';
    END IF;

    v_env_id := NULLIF(btrim(COALESCE(v_item ->> 'envelope_id', '')), '')::uuid;
    v_src_id := NULLIF(btrim(COALESCE(v_item ->> 'source_ledger_account_id', '')), '')::uuid;

    IF v_env_id IS NOT NULL THEN
      SELECT * INTO v_env
      FROM public.envelopes
      WHERE id = v_env_id AND household_id = p_household_id AND status = 'active';
      IF v_env.id IS NULL THEN
        RAISE EXCEPTION 'Split envelope % not found in this household.', v_env_id;
      END IF;
      IF v_env.currency <> v_ccy THEN
        RAISE EXCEPTION 'Envelope % currency (%) does not match split expense currency (%).', v_env.name, v_env.currency, v_ccy;
      END IF;
      v_src_id := v_env.ledger_account_id;
    ELSIF v_src_id IS NOT NULL THEN
      IF NOT EXISTS (
        SELECT 1 FROM public.ledger_accounts
        WHERE id = v_src_id AND household_id = p_household_id AND currency = v_ccy
      ) THEN
        RAISE EXCEPTION 'Split source account not found or currency mismatch (%).', v_ccy;
      END IF;
    ELSE
      RAISE EXCEPTION 'Each split line must select an envelope or an account.';
    END IF;

    IF v_first_src_id IS NULL THEN
      v_first_src_id := v_src_id;
    END IF;

    v_total := v_total + v_amt;
    v_entries := v_entries || jsonb_build_array(
      jsonb_build_object(
        'ledger_account_id', v_src_id,
        'currency', v_ccy,
        'direction', 'credit',
        'amount', v_amt
      )
    );
    v_split_records := v_split_records || jsonb_build_array(
      jsonb_build_object(
        'envelope_id', v_env_id,
        'source_ledger_account_id', v_src_id,
        'amount', v_amt,
        'category', NULLIF(btrim(COALESCE(v_item ->> 'category', '')), ''),
        'notes', NULLIF(btrim(COALESCE(v_item ->> 'notes', '')), '')
      )
    );
  END LOOP;

  v_expense_sys_id := public.ensure_system_ledger_account(p_household_id, 'system_expense', v_ccy);
  v_entries := v_entries || jsonb_build_array(
    jsonb_build_object(
      'ledger_account_id', v_expense_sys_id,
      'currency', v_ccy,
      'direction', 'debit',
      'amount', v_total
    )
  );

  IF v_fee > 0 THEN
    v_fee_src_id := COALESCE(p_fee_ledger_account_id, v_first_src_id);
    IF NOT EXISTS (
      SELECT 1 FROM public.ledger_accounts
      WHERE id = v_fee_src_id AND household_id = p_household_id AND currency = v_ccy
    ) THEN
      RAISE EXCEPTION 'Fee source account not found or currency mismatch (%).', v_ccy;
    END IF;
    v_fee_sys_id := public.ensure_system_ledger_account(p_household_id, 'system_fee', v_ccy);
    v_entries := v_entries || jsonb_build_array(
      jsonb_build_object(
        'ledger_account_id', v_fee_sys_id,
        'currency', v_ccy,
        'direction', 'debit',
        'amount', v_fee
      ),
      jsonb_build_object(
        'ledger_account_id', v_fee_src_id,
        'currency', v_ccy,
        'direction', 'credit',
        'amount', v_fee
      )
    );
  END IF;

  -- Normalize tags (lowercase, strip leading #)
  IF p_tags IS NOT NULL THEN
    SELECT COALESCE(ARRAY_AGG(DISTINCT lower(regexp_replace(btrim(t), '^#+', ''))), '{}'::text[])
    INTO v_norm_tags
    FROM unnest(p_tags) AS t
    WHERE btrim(regexp_replace(btrim(t), '^#+', '')) <> '';
  END IF;

  IF p_merchant_name IS NOT NULL AND btrim(p_merchant_name) <> '' THEN
    INSERT INTO public.merchants (household_id, name)
    VALUES (p_household_id, btrim(p_merchant_name))
    ON CONFLICT (household_id, name) DO NOTHING;

    SELECT id INTO v_merchant_id
    FROM public.merchants
    WHERE household_id = p_household_id AND name = btrim(p_merchant_name)
    LIMIT 1;
  END IF;

  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'expense',
    v_ccy,
    v_total,
    p_description,
    v_uid,
    v_uid,
    v_entries,
    v_first_src_id,
    v_expense_sys_id,
    NULL,
    v_fee,
    COALESCE(p_occurred_at, now()),
    NULL,
    p_idempotency_key,
    jsonb_build_object(
      'is_split', true,
      'split_count', jsonb_array_length(p_splits),
      'tags', to_jsonb(v_norm_tags),
      'fee_amount', v_fee
    )
  );

  INSERT INTO public.expenses (
    household_id, transaction_id, envelope_id, merchant_id, merchant_name,
    amount, fee_amount, currency, payment_method, purchased_by, cash_owner_user_id,
    description, receipt_path, is_wrong_envelope, is_split, tags, icon, occurred_at
  ) VALUES (
    p_household_id, v_tx_id, NULL, v_merchant_id, NULLIF(btrim(p_merchant_name), ''),
    v_total, v_fee, v_ccy, COALESCE(p_payment_method, 'cash'), v_uid, v_uid,
    p_description, p_receipt_path, false, true, v_norm_tags, p_icon, COALESCE(p_occurred_at, now())
  )
  RETURNING id INTO v_expense_id;

  FOR v_item IN SELECT value FROM jsonb_array_elements(v_split_records) LOOP
    INSERT INTO public.expense_splits (
      household_id, expense_id, envelope_id, source_ledger_account_id, amount, category, notes
    ) VALUES (
      p_household_id,
      v_expense_id,
      NULLIF(COALESCE(v_item ->> 'envelope_id', ''), '')::uuid,
      (v_item ->> 'source_ledger_account_id')::uuid,
      (v_item ->> 'amount')::numeric,
      NULLIF(COALESCE(v_item ->> 'category', ''), ''),
      NULLIF(COALESCE(v_item ->> 'notes', ''), '')
    );
  END LOOP;

  FOREACH v_tag IN ARRAY v_norm_tags LOOP
    INSERT INTO public.transaction_tags (household_id, transaction_id, tag, created_by)
    VALUES (p_household_id, v_tx_id, v_tag, v_uid)
    ON CONFLICT (transaction_id, tag) DO NOTHING;
  END LOOP;

  RETURN v_expense_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rpc_record_split_expense(
  uuid, text, text, jsonb, text, text, timestamptz, text, text[], text, numeric, uuid, text
) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_record_split_expense(
      uuid, text, text, jsonb, text, text, timestamptz, text, text[], text, numeric, uuid, text
    ) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_record_split_expense(
      uuid, text, text, jsonb, text, text, timestamptz, text, text[], text, numeric, uuid, text
    ) TO authenticated;
  END IF;
END $$;

-- =============================================================================
-- 6. RPC: PAY RECURRING BILL (WITH AUTOMATIC PRICE-HIKE ALERT)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_pay_recurring_bill(
  p_household_id uuid,
  p_bill_id uuid,
  p_actual_amount numeric DEFAULT NULL,
  p_fee_amount numeric DEFAULT 0,
  p_paid_at timestamptz DEFAULT now(),
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_bill record;
  v_actual numeric;
  v_baseline numeric;
  v_expense_id uuid;
  v_next_due date;
  v_member record;
  v_pct_change numeric;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'record_expense') THEN
    RAISE EXCEPTION 'Unauthorized: record_expense permission required.';
  END IF;

  SELECT * INTO v_bill
  FROM public.recurring_bills
  WHERE id = p_bill_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_bill.id IS NULL THEN
    RAISE EXCEPTION 'Recurring bill not found.';
  END IF;

  v_actual := COALESCE(p_actual_amount, v_bill.expected_amount);
  IF v_actual <= 0 THEN
    RAISE EXCEPTION 'Paid amount must be greater than zero.';
  END IF;

  v_expense_id := public.rpc_record_expense_v2(
    p_household_id,
    v_bill.envelope_id,
    v_actual,
    v_bill.currency,
    'Recurring bill: ' || v_bill.name,
    NULL,
    v_bill.source_ledger_account_id,
    v_bill.merchant_name,
    COALESCE(v_bill.category, 'Bills'),
    v_bill.payment_method,
    COALESCE(p_paid_at, now()),
    NULL,
    p_idempotency_key,
    COALESCE(p_fee_amount, 0)
  );

  IF v_bill.icon IS NOT NULL THEN
    UPDATE public.expenses SET icon = v_bill.icon WHERE id = v_expense_id;
  END IF;

  v_next_due := CASE v_bill.frequency
    WHEN 'weekly' THEN (v_bill.next_due_date + interval '7 days')::date
    WHEN 'biweekly' THEN (v_bill.next_due_date + interval '14 days')::date
    WHEN 'monthly' THEN (v_bill.next_due_date + interval '1 month')::date
    WHEN 'quarterly' THEN (v_bill.next_due_date + interval '3 months')::date
    WHEN 'semiannual' THEN (v_bill.next_due_date + interval '6 months')::date
    WHEN 'yearly' THEN (v_bill.next_due_date + interval '1 year')::date
    ELSE (v_bill.next_due_date + interval '1 month')::date
  END;

  v_baseline := COALESCE(v_bill.last_paid_amount, v_bill.expected_amount);
  IF v_baseline > 0 AND v_actual > (v_baseline * 1.02) THEN
    v_pct_change := round(((v_actual - v_baseline) / v_baseline) * 100, 1);
    FOR v_member IN
      SELECT user_id FROM public.household_members
      WHERE household_id = p_household_id AND status = 'active'
    LOOP
      PERFORM public.create_notification(
        p_household_id,
        v_member.user_id,
        'price_hike',
        'Bill price increase detected',
        v_bill.name || ' increased by ' || v_pct_change::text || '% (' || v_baseline::text || ' -> ' || v_actual::text || ' ' || v_bill.currency || ').',
        '/bills',
        'recurring_bill',
        v_bill.id
      );
    END LOOP;
  END IF;

  UPDATE public.recurring_bills
  SET last_paid_amount = v_actual,
      last_paid_at = COALESCE(p_paid_at, now()),
      next_due_date = v_next_due,
      updated_at = now()
  WHERE id = v_bill.id;

  RETURN v_expense_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rpc_pay_recurring_bill(uuid, uuid, numeric, numeric, timestamptz, text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_pay_recurring_bill(uuid, uuid, numeric, numeric, timestamptz, text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_pay_recurring_bill(uuid, uuid, numeric, numeric, timestamptz, text) TO authenticated;
  END IF;
END $$;

-- =============================================================================
-- 7. RPC: ADD TRANSACTION COMMENT WITH @MENTION NOTIFICATIONS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_add_transaction_comment(
  p_household_id uuid,
  p_transaction_id uuid,
  p_body text,
  p_mentioned_user_ids uuid[] DEFAULT '{}'::uuid[]
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_tx record;
  v_comment_id uuid;
  v_author_name text;
  v_target record;
  v_has_mentions boolean;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized: household membership required.';
  END IF;

  IF p_body IS NULL OR btrim(p_body) = '' THEN
    RAISE EXCEPTION 'Comment text cannot be empty.';
  END IF;

  SELECT id, description INTO v_tx
  FROM public.ledger_transactions
  WHERE id = p_transaction_id AND household_id = p_household_id;

  IF v_tx.id IS NULL THEN
    RAISE EXCEPTION 'Transaction not found in this household.';
  END IF;

  INSERT INTO public.transaction_comments (
    household_id, transaction_id, author_user_id, body, mentioned_user_ids
  ) VALUES (
    p_household_id, p_transaction_id, v_uid, btrim(p_body), COALESCE(p_mentioned_user_ids, '{}'::uuid[])
  )
  RETURNING id INTO v_comment_id;

  SELECT COALESCE(NULLIF(btrim(hm.display_label), ''), NULLIF(btrim(p.full_name), ''), split_part(COALESCE(p.email, ''), '@', 1), 'Member')
  INTO v_author_name
  FROM public.household_members hm
  LEFT JOIN public.profiles p ON p.id = hm.user_id
  WHERE hm.household_id = p_household_id AND hm.user_id = v_uid
  LIMIT 1;

  v_has_mentions := COALESCE(array_length(p_mentioned_user_ids, 1), 0) > 0;

  FOR v_target IN
    SELECT hm.user_id
    FROM public.household_members hm
    WHERE hm.household_id = p_household_id
      AND hm.status = 'active'
      AND hm.user_id <> v_uid
      AND (
        NOT v_has_mentions
        OR hm.user_id = ANY(p_mentioned_user_ids)
      )
  LOOP
    PERFORM public.create_notification(
      p_household_id,
      v_target.user_id,
      'comment',
      COALESCE(v_author_name, 'Member') || ' commented on "' || left(v_tx.description, 40) || '"',
      left(btrim(p_body), 160),
      '/timeline',
      'ledger_transaction',
      p_transaction_id
    );
  END LOOP;

  RETURN v_comment_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rpc_add_transaction_comment(uuid, uuid, text, uuid[]) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_add_transaction_comment(uuid, uuid, text, uuid[]) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_add_transaction_comment(uuid, uuid, text, uuid[]) TO authenticated;
  END IF;
END $$;

DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
END $$;
