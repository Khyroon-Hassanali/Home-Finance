-- Vellum Migration 0023: Referral Program & Quick-Log Bot Integrations
-- Wave 3: Give 1 Month / Get 1 Month referrals + WhatsApp/Telegram quick-log bot webhooks

-- =============================================================================
-- 1. REFERRAL CODES & REDEMPTIONS
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.referral_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL UNIQUE REFERENCES public.households(id) ON DELETE CASCADE,
  owner_user_id uuid NOT NULL REFERENCES auth.users(id),
  code text NOT NULL UNIQUE CHECK (code ~ '^VLM-[A-Z0-9]{6,10}$'),
  reward_days integer NOT NULL DEFAULT 30 CHECK (reward_days > 0),
  uses_count integer NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.referral_redemptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referral_code_id uuid NOT NULL REFERENCES public.referral_codes(id) ON DELETE CASCADE,
  referrer_household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  referred_household_id uuid NOT NULL UNIQUE REFERENCES public.households(id) ON DELETE CASCADE,
  referred_user_id uuid NOT NULL REFERENCES auth.users(id),
  status text NOT NULL DEFAULT 'credited' CHECK (status IN ('pending', 'credited', 'revoked')),
  reward_days integer NOT NULL DEFAULT 30 CHECK (reward_days > 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_referral_redemptions_referrer
  ON public.referral_redemptions(referrer_household_id);

ALTER TABLE public.referral_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.referral_redemptions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'referral_codes' AND policyname = 'referral_codes_select'
  ) THEN
    CREATE POLICY referral_codes_select ON public.referral_codes
      FOR SELECT TO authenticated
      USING (public.is_household_member(household_id));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'referral_redemptions' AND policyname = 'referral_redemptions_select'
  ) THEN
    CREATE POLICY referral_redemptions_select ON public.referral_redemptions
      FOR SELECT TO authenticated
      USING (
        public.is_household_member(referrer_household_id)
        OR public.is_household_member(referred_household_id)
      );
  END IF;
END $$;

-- =============================================================================
-- 2. REFERRAL RPCs
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_get_or_create_referral_code(
  p_household_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text;
  v_alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_bytes text;
  v_i integer;
  v_attempts integer := 0;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized: household membership required.';
  END IF;

  SELECT code INTO v_code
  FROM public.referral_codes
  WHERE household_id = p_household_id
  LIMIT 1;

  IF v_code IS NOT NULL THEN
    RETURN v_code;
  END IF;

  LOOP
    v_attempts := v_attempts + 1;
    IF v_attempts > 25 THEN
      RAISE EXCEPTION 'Could not generate a unique referral code. Please retry.';
    END IF;

    v_bytes := 'VLM-';
    FOR v_i IN 1..6 LOOP
      v_bytes := v_bytes || substr(v_alphabet, 1 + floor(random() * length(v_alphabet))::integer, 1);
    END LOOP;

    BEGIN
      INSERT INTO public.referral_codes (household_id, owner_user_id, code, reward_days, uses_count)
      VALUES (p_household_id, v_uid, v_bytes, 30, 0)
      ON CONFLICT (household_id) DO NOTHING
      RETURNING code INTO v_code;

      IF v_code IS NOT NULL THEN
        RETURN v_code;
      END IF;

      -- Another concurrent call created the household code first
      SELECT code INTO v_code
      FROM public.referral_codes
      WHERE household_id = p_household_id
      LIMIT 1;

      IF v_code IS NOT NULL THEN
        RETURN v_code;
      END IF;
    EXCEPTION WHEN unique_violation THEN
      -- Retry on rare code collision
      NULL;
    END;
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_redeem_referral_code(
  p_code text,
  p_referred_household_id uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_normalized text := upper(btrim(COALESCE(p_code, '')));
  v_ref record;
  v_existing uuid;
  v_interval interval;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_referred_household_id) THEN
    RAISE EXCEPTION 'Unauthorized: household membership required.';
  END IF;

  IF v_normalized = '' THEN
    RAISE EXCEPTION 'Please enter a valid referral code.';
  END IF;

  SELECT * INTO v_ref
  FROM public.referral_codes
  WHERE code = v_normalized
  FOR UPDATE;

  IF v_ref.id IS NULL THEN
    RAISE EXCEPTION 'Invalid referral code.';
  END IF;

  IF v_ref.household_id = p_referred_household_id THEN
    RAISE EXCEPTION 'You cannot redeem your own household referral code.';
  END IF;

  SELECT id INTO v_existing
  FROM public.referral_redemptions
  WHERE referred_household_id = p_referred_household_id
  LIMIT 1;

  IF v_existing IS NOT NULL THEN
    RAISE EXCEPTION 'This household has already redeemed a referral code.';
  END IF;

  INSERT INTO public.referral_redemptions (
    referral_code_id, referrer_household_id, referred_household_id,
    referred_user_id, status, reward_days
  ) VALUES (
    v_ref.id, v_ref.household_id, p_referred_household_id,
    v_uid, 'credited', v_ref.reward_days
  );

  UPDATE public.referral_codes
  SET uses_count = uses_count + 1
  WHERE id = v_ref.id;

  v_interval := make_interval(days => v_ref.reward_days);

  -- Credit referrer household (+30 days)
  UPDATE public.household_subscriptions
  SET
    current_period_end = CASE
      WHEN status = 'active' AND current_period_end IS NOT NULL
        THEN GREATEST(current_period_end, now()) + v_interval
      ELSE current_period_end
    END,
    trial_ends_at = CASE
      WHEN status = 'active' AND current_period_end IS NOT NULL
        THEN trial_ends_at
      ELSE GREATEST(COALESCE(trial_ends_at, now()), now()) + v_interval
    END,
    status = CASE WHEN status = 'expired' THEN 'trialing' ELSE status END,
    updated_at = now()
  WHERE household_id = v_ref.household_id;

  -- Credit referred household (+30 days)
  UPDATE public.household_subscriptions
  SET
    current_period_end = CASE
      WHEN status = 'active' AND current_period_end IS NOT NULL
        THEN GREATEST(current_period_end, now()) + v_interval
      ELSE current_period_end
    END,
    trial_ends_at = CASE
      WHEN status = 'active' AND current_period_end IS NOT NULL
        THEN trial_ends_at
      ELSE GREATEST(COALESCE(trial_ends_at, now()), now()) + v_interval
    END,
    status = CASE WHEN status = 'expired' THEN 'trialing' ELSE status END,
    updated_at = now()
  WHERE household_id = p_referred_household_id;

  PERFORM public.write_audit_log(
    v_ref.household_id, v_uid, 'referral.redeemed', 'referral_code', v_ref.id,
    jsonb_build_object('role', 'referrer', 'code', v_ref.code, 'reward_days', v_ref.reward_days, 'referred_household_id', p_referred_household_id)
  );

  PERFORM public.write_audit_log(
    p_referred_household_id, v_uid, 'referral.redeemed', 'referral_code', v_ref.id,
    jsonb_build_object('role', 'referred', 'code', v_ref.code, 'reward_days', v_ref.reward_days, 'referrer_household_id', v_ref.household_id)
  );

  RETURN true;
END;
$$;

-- =============================================================================
-- 3. BOT INTEGRATIONS (WHATSAPP / TELEGRAM QUICK-LOG)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.bot_integrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('telegram', 'whatsapp')),
  label text NOT NULL DEFAULT 'Quick-Log Bot' CHECK (length(btrim(label)) > 0),
  api_token_hash text NOT NULL UNIQUE,
  default_account_id uuid REFERENCES public.financial_accounts(id) ON DELETE SET NULL,
  is_active boolean NOT NULL DEFAULT true,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_bot_integrations_user_hh
  ON public.bot_integrations(household_id, user_id);
CREATE INDEX IF NOT EXISTS idx_bot_integrations_token_hash
  ON public.bot_integrations(api_token_hash);

ALTER TABLE public.bot_integrations ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'bot_integrations' AND policyname = 'bot_integrations_select'
  ) THEN
    CREATE POLICY bot_integrations_select ON public.bot_integrations
      FOR SELECT TO authenticated
      USING (
        user_id = (SELECT auth.uid())
        AND public.is_household_member(household_id)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'bot_integrations' AND policyname = 'bot_integrations_insert'
  ) THEN
    CREATE POLICY bot_integrations_insert ON public.bot_integrations
      FOR INSERT TO authenticated
      WITH CHECK (
        user_id = (SELECT auth.uid())
        AND public.is_household_member(household_id)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'bot_integrations' AND policyname = 'bot_integrations_update'
  ) THEN
    CREATE POLICY bot_integrations_update ON public.bot_integrations
      FOR UPDATE TO authenticated
      USING (
        user_id = (SELECT auth.uid())
        AND public.is_household_member(household_id)
      )
      WITH CHECK (
        user_id = (SELECT auth.uid())
        AND public.is_household_member(household_id)
      );
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public' AND tablename = 'bot_integrations' AND policyname = 'bot_integrations_delete'
  ) THEN
    CREATE POLICY bot_integrations_delete ON public.bot_integrations
      FOR DELETE TO authenticated
      USING (
        user_id = (SELECT auth.uid())
        AND public.is_household_member(household_id)
      );
  END IF;
END $$;

-- Strictly server-only RPC executed via service_role from /api/bot/quick-log
CREATE OR REPLACE FUNCTION public.rpc_bot_record_expense(
  p_token_hash text,
  p_amount numeric,
  p_currency text,
  p_description text,
  p_envelope_id uuid DEFAULT NULL,
  p_merchant_name text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_tags text[] DEFAULT '{}'::text[],
  p_idempotency_key text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_bot record;
  v_member record;
  v_can_record boolean := false;
  v_hh_base text;
  v_ccy text;
  v_env record;
  v_acct record;
  v_source_id uuid;
  v_expense_sys_id uuid;
  v_env_name text := NULL;
  v_acct_name text := NULL;
  v_merchant_id uuid := NULL;
  v_existing_tx_id uuid := NULL;
  v_existing_exp_id uuid := NULL;
  v_tx_id uuid;
  v_expense_id uuid;
  v_tag text;
  v_entries jsonb;
  v_clean_tags text[] := '{}'::text[];
  v_custom_perms jsonb;
BEGIN
  IF p_token_hash IS NULL OR btrim(p_token_hash) = '' THEN
    RAISE EXCEPTION 'Invalid bot token.';
  END IF;

  SELECT * INTO v_bot
  FROM public.bot_integrations
  WHERE api_token_hash = p_token_hash
    AND is_active = true
  LIMIT 1;

  IF v_bot.id IS NULL THEN
    RAISE EXCEPTION 'Invalid or revoked bot token.';
  END IF;

  SELECT role, permissions, custom_role_id, status
  INTO v_member
  FROM public.household_members
  WHERE household_id = v_bot.household_id
    AND user_id = v_bot.user_id
    AND status = 'active'
  LIMIT 1;

  IF v_member.status IS NULL THEN
    RAISE EXCEPTION 'Bot owner is no longer an active member of this household.';
  END IF;

  IF v_member.permissions ? 'record_expense' THEN
    v_can_record := COALESCE((v_member.permissions ->> 'record_expense')::boolean, false);
  ELSIF v_member.role IN ('owner', 'approver', 'member') THEN
    v_can_record := true;
  ELSIF v_member.custom_role_id IS NOT NULL THEN
    SELECT permissions INTO v_custom_perms
    FROM public.household_custom_roles
    WHERE id = v_member.custom_role_id;
    v_can_record := COALESCE((v_custom_perms -> 'expenses' ->> 'create')::boolean, false);
  END IF;

  IF NOT v_can_record THEN
    RAISE EXCEPTION 'Unauthorized: record_expense permission required.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be positive.';
  END IF;

  SELECT base_currency INTO v_hh_base
  FROM public.households
  WHERE id = v_bot.household_id;

  v_ccy := upper(COALESCE(NULLIF(btrim(p_currency), ''), v_hh_base));

  -- Idempotency check before creating expense
  IF p_idempotency_key IS NOT NULL AND btrim(p_idempotency_key) <> '' THEN
    SELECT id INTO v_existing_tx_id
    FROM public.ledger_transactions
    WHERE household_id = v_bot.household_id
      AND idempotency_key = p_idempotency_key
    LIMIT 1;

    IF v_existing_tx_id IS NOT NULL THEN
      SELECT id INTO v_existing_exp_id
      FROM public.expenses
      WHERE transaction_id = v_existing_tx_id
      LIMIT 1;

      RETURN jsonb_build_object(
        'expense_id', v_existing_exp_id,
        'transaction_id', v_existing_tx_id,
        'amount', p_amount,
        'currency', v_ccy,
        'deduplicated', true
      );
    END IF;
  END IF;

  -- Resolve source ledger account: Envelope -> Default Account -> Cash Pool/First Active Account
  IF p_envelope_id IS NOT NULL THEN
    SELECT id, name, ledger_account_id, currency INTO v_env
    FROM public.envelopes
    WHERE id = p_envelope_id
      AND household_id = v_bot.household_id
      AND status = 'active'
    LIMIT 1;

    IF v_env.id IS NULL THEN
      RAISE EXCEPTION 'Specified envelope not found or inactive.';
    END IF;

    IF v_env.currency <> v_ccy THEN
      RAISE EXCEPTION 'Expense currency (%) does not match envelope currency (%).', v_ccy, v_env.currency;
    END IF;

    v_source_id := v_env.ledger_account_id;
    v_env_name := v_env.name;
  END IF;

  IF v_source_id IS NULL AND v_bot.default_account_id IS NOT NULL THEN
    SELECT id, name, ledger_account_id, currency INTO v_acct
    FROM public.financial_accounts
    WHERE id = v_bot.default_account_id
      AND household_id = v_bot.household_id
      AND is_archived = false
    LIMIT 1;

    IF v_acct.id IS NOT NULL AND v_acct.currency = v_ccy THEN
      v_source_id := v_acct.ledger_account_id;
      v_acct_name := v_acct.name;
    END IF;
  END IF;

  IF v_source_id IS NULL THEN
    SELECT id, name, ledger_account_id, currency INTO v_acct
    FROM public.financial_accounts
    WHERE household_id = v_bot.household_id
      AND currency = v_ccy
      AND is_archived = false
      AND account_type <> 'crypto'
    ORDER BY is_cash_pool DESC, created_at ASC
    LIMIT 1;

    IF v_acct.id IS NOT NULL THEN
      v_source_id := v_acct.ledger_account_id;
      v_acct_name := v_acct.name;
    END IF;
  END IF;

  IF v_source_id IS NULL THEN
    RAISE EXCEPTION 'No matching active account or envelope found for currency %.', v_ccy;
  END IF;

  IF p_merchant_name IS NOT NULL AND btrim(p_merchant_name) <> '' THEN
    INSERT INTO public.merchants (household_id, name, category)
    VALUES (v_bot.household_id, btrim(p_merchant_name), p_category)
    ON CONFLICT (household_id, name) DO UPDATE
      SET category = COALESCE(EXCLUDED.category, merchants.category)
    RETURNING id INTO v_merchant_id;
  END IF;

  IF p_tags IS NOT NULL AND array_length(p_tags, 1) IS NOT NULL THEN
    SELECT COALESCE(array_agg(DISTINCT lower(btrim(t))), '{}'::text[])
    INTO v_clean_tags
    FROM unnest(p_tags) AS t
    WHERE btrim(t) <> '';
  END IF;

  v_expense_sys_id := public.ensure_system_ledger_account(v_bot.household_id, 'system_expense', v_ccy);

  v_entries := jsonb_build_array(
    jsonb_build_object('ledger_account_id', v_expense_sys_id, 'currency', v_ccy, 'direction', 'debit', 'amount', p_amount),
    jsonb_build_object('ledger_account_id', v_source_id, 'currency', v_ccy, 'direction', 'credit', 'amount', p_amount)
  );

  v_tx_id := public.post_double_entry_tx(
    v_bot.household_id,
    'expense',
    v_ccy,
    p_amount,
    COALESCE(NULLIF(btrim(p_description), ''), 'Quick-log expense'),
    v_bot.user_id,
    v_bot.user_id,
    v_entries,
    v_source_id,
    v_expense_sys_id,
    NULL,
    0,
    now(),
    NULL,
    p_idempotency_key,
    jsonb_build_object(
      'source', 'bot_quick_log',
      'platform', v_bot.platform,
      'bot_integration_id', v_bot.id,
      'envelope_id', p_envelope_id
    )
  );

  INSERT INTO public.expenses (
    household_id, transaction_id, envelope_id, merchant_id, merchant_name,
    category, amount, fee_amount, currency, payment_method, purchased_by, cash_owner_user_id,
    description, tags, is_wrong_envelope, occurred_at
  ) VALUES (
    v_bot.household_id, v_tx_id, p_envelope_id, v_merchant_id, NULLIF(btrim(COALESCE(p_merchant_name, '')), ''),
    p_category, p_amount, 0, v_ccy, 'bot_' || v_bot.platform, v_bot.user_id, v_bot.user_id,
    COALESCE(NULLIF(btrim(p_description), ''), 'Quick-log expense'), v_clean_tags, false, now()
  )
  RETURNING id INTO v_expense_id;

  IF array_length(v_clean_tags, 1) IS NOT NULL THEN
    FOREACH v_tag IN ARRAY v_clean_tags LOOP
      INSERT INTO public.transaction_tags (household_id, transaction_id, tag, created_by)
      VALUES (v_bot.household_id, v_tx_id, v_tag, v_bot.user_id)
      ON CONFLICT (transaction_id, tag) DO NOTHING;
    END LOOP;
  END IF;

  UPDATE public.bot_integrations
  SET last_used_at = now()
  WHERE id = v_bot.id;

  PERFORM public.write_audit_log(
    v_bot.household_id, v_bot.user_id, 'bot.expense_recorded', 'expense', v_expense_id,
    jsonb_build_object('platform', v_bot.platform, 'amount', p_amount, 'currency', v_ccy, 'envelope', v_env_name, 'account', v_acct_name)
  );

  RETURN jsonb_build_object(
    'expense_id', v_expense_id,
    'transaction_id', v_tx_id,
    'amount', p_amount,
    'currency', v_ccy,
    'envelope_name', v_env_name,
    'account_name', v_acct_name,
    'deduplicated', false
  );
END;
$$;

-- =============================================================================
-- 4. GRANTS & POSTGREST SCHEMA RELOAD
-- =============================================================================

REVOKE ALL ON FUNCTION public.rpc_get_or_create_referral_code(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_redeem_referral_code(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_bot_record_expense(text, numeric, text, text, uuid, text, text, text[], text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.referral_codes FROM anon;
    REVOKE ALL ON public.referral_redemptions FROM anon;
    REVOKE ALL ON public.bot_integrations FROM anon;
    REVOKE ALL ON FUNCTION public.rpc_get_or_create_referral_code(uuid) FROM anon;
    REVOKE ALL ON FUNCTION public.rpc_redeem_referral_code(text, uuid) FROM anon;
    REVOKE ALL ON FUNCTION public.rpc_bot_record_expense(text, numeric, text, text, uuid, text, text, text[], text) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT ON public.referral_codes TO authenticated;
    GRANT SELECT ON public.referral_redemptions TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.bot_integrations TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_get_or_create_referral_code(uuid) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_redeem_referral_code(text, uuid) TO authenticated;
    REVOKE ALL ON FUNCTION public.rpc_bot_record_expense(text, numeric, text, text, uuid, text, text, text[], text) FROM authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_bot_record_expense(text, numeric, text, text, uuid, text, text, text[], text) TO service_role;
  END IF;
END $$;

DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
