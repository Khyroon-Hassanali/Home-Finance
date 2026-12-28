-- HearthLedger Migration 0009: Founder Lifetime Unlimited Plan & VIP Access Manager
-- Grants lifetime unlimited access to the founder account, their households,
-- and any users they invite (both inside shared households and in new households they create).

-- =============================================================================
-- 1. HIDDEN 'founder_unlimited' SUBSCRIPTION PLAN
-- =============================================================================

INSERT INTO public.subscription_plans (
  code, name, tagline,
  monthly_price_usd, annual_price_usd,
  monthly_price_tzs, annual_price_tzs,
  max_members, max_accounts, max_envelopes, max_households,
  features, is_popular, sort_order, is_active
) VALUES (
  'founder_unlimited',
  'Founder Unlimited',
  'Lifetime unlimited access for the founder and invited members.',
  0, 0,
  0, 0,
  999999, 999999, 999999, 999999,
  '{"highlights": ["Unlimited household members", "Unlimited financial accounts & envelopes", "Unlimited households", "All Pro features, approvals & exports", "Lifetime access — never expires"]}'::jsonb,
  false, 99, false
)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  tagline = EXCLUDED.tagline,
  monthly_price_usd = EXCLUDED.monthly_price_usd,
  annual_price_usd = EXCLUDED.annual_price_usd,
  monthly_price_tzs = EXCLUDED.monthly_price_tzs,
  annual_price_tzs = EXCLUDED.annual_price_tzs,
  max_members = EXCLUDED.max_members,
  max_accounts = EXCLUDED.max_accounts,
  max_envelopes = EXCLUDED.max_envelopes,
  max_households = EXCLUDED.max_households,
  features = EXCLUDED.features,
  is_popular = EXCLUDED.is_popular,
  sort_order = EXCLUDED.sort_order,
  is_active = EXCLUDED.is_active;

-- Keep 'founder_unlimited' hidden from public pricing while readable by assigned households
ALTER POLICY subscription_plans_select ON public.subscription_plans
  USING (
    is_active = true
    OR EXISTS (
      SELECT 1
      FROM public.household_subscriptions hs
      WHERE hs.plan_code = subscription_plans.code
        AND public.is_household_member(hs.household_id)
    )
  );

-- =============================================================================
-- 2. UNLIMITED ACCOUNTS ALLOWLIST
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.unlimited_accounts (
  email text PRIMARY KEY CHECK (email = lower(btrim(email))),
  is_founder boolean NOT NULL DEFAULT false,
  granted_by uuid REFERENCES auth.users(id),
  note text,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.unlimited_accounts (email, is_founder, note)
VALUES ('hassanali.s.kassam@gmail.com', true, 'Founder lifetime unlimited access')
ON CONFLICT (email) DO UPDATE SET is_founder = true;

ALTER TABLE public.unlimited_accounts ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT ON public.unlimited_accounts TO authenticated;
    REVOKE INSERT, UPDATE, DELETE ON public.unlimited_accounts FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.unlimited_accounts FROM anon;
  END IF;
END $$;

-- =============================================================================
-- 3. HELPER FUNCTIONS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_founder_account()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    JOIN public.unlimited_accounts ua ON ua.email = lower(u.email)
    WHERE u.id = auth.uid()
      AND ua.is_founder = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_self_unlimited_email(p_email text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    WHERE u.id = auth.uid()
      AND lower(u.email) = lower(p_email)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_unlimited_user(p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM auth.users u
    JOIN public.unlimited_accounts ua ON ua.email = lower(u.email)
    WHERE u.id = p_user_id
  )
  OR EXISTS (
    SELECT 1
    FROM public.household_invitations hi
    JOIN auth.users inviter ON inviter.id = hi.invited_by
    JOIN public.unlimited_accounts ua ON ua.email = lower(inviter.email)
    WHERE hi.accepted_by = p_user_id
      AND ua.is_founder = true
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_founder_account() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_self_unlimited_email(text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.is_unlimited_user(uuid) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.is_founder_account() FROM anon;
    REVOKE EXECUTE ON FUNCTION public.is_self_unlimited_email(text) FROM anon;
    REVOKE EXECUTE ON FUNCTION public.is_unlimited_user(uuid) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.is_founder_account() TO authenticated;
    GRANT EXECUTE ON FUNCTION public.is_self_unlimited_email(text) TO authenticated;
    REVOKE EXECUTE ON FUNCTION public.is_unlimited_user(uuid) FROM authenticated;
  END IF;
END $$;

CREATE POLICY unlimited_accounts_select ON public.unlimited_accounts
  FOR SELECT TO authenticated
  USING (public.is_founder_account() OR public.is_self_unlimited_email(email));

-- =============================================================================
-- 4. UPDATE rpc_create_household TO GRANT FOUNDER UNLIMITED AUTOMATICALLY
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

  INSERT INTO public.household_members (household_id, user_id, role, status)
  VALUES (v_household_id, v_uid, 'owner', 'active');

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
      'This household has lifetime unlimited access — unlimited members, accounts, envelopes, and households.',
      '/billing', 'household_subscription', v_household_id
    );
  ELSE
    PERFORM public.create_notification(
      v_household_id, v_uid, 'subscription',
      'Welcome to your 14-day Household Pro trial',
      'Explore all envelopes, cash custody missions, dual-approval savings, and exports free for 14 days. No credit card required.',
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

REVOKE EXECUTE ON FUNCTION public.rpc_create_household(text, text, integer, integer) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_create_household(text, text, integer, integer) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_create_household(text, text, integer, integer) TO authenticated;
  END IF;
END $$;

-- =============================================================================
-- 5. BACKFILL EXISTING FOUNDER HOUSEHOLDS TO 'founder_unlimited'
-- =============================================================================

UPDATE public.household_subscriptions hs
SET
  plan_code = 'founder_unlimited',
  status = 'active',
  billing_interval = 'annual',
  provider = 'manual',
  current_period_start = COALESCE(hs.current_period_start, now()),
  current_period_end = NULL,
  cancel_at_period_end = false,
  updated_at = now()
FROM public.households h
JOIN auth.users u ON u.id = h.created_by
JOIN public.unlimited_accounts ua ON ua.email = lower(u.email)
WHERE hs.household_id = h.id;

-- =============================================================================
-- 6. FOUNDER RPC TO GRANT OR REVOKE UNLIMITED ACCESS FOR ANY EMAIL
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_manage_unlimited_account(
  p_email text,
  p_action text DEFAULT 'grant',
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := lower(btrim(COALESCE(p_email, '')));
  v_is_founder boolean;
BEGIN
  IF NOT public.is_founder_account() THEN
    RAISE EXCEPTION 'Unauthorized: founder access required.';
  END IF;

  IF v_email = '' OR position('@' in v_email) < 2 THEN
    RAISE EXCEPTION 'Enter a valid email address.';
  END IF;

  IF p_action = 'grant' THEN
    INSERT INTO public.unlimited_accounts (email, is_founder, granted_by, note)
    VALUES (v_email, false, auth.uid(), NULLIF(btrim(COALESCE(p_note, '')), ''))
    ON CONFLICT (email) DO UPDATE SET
      note = COALESCE(EXCLUDED.note, public.unlimited_accounts.note);

    UPDATE public.household_subscriptions hs
    SET
      plan_code = 'founder_unlimited',
      status = 'active',
      billing_interval = 'annual',
      provider = 'manual',
      current_period_start = COALESCE(hs.current_period_start, now()),
      current_period_end = NULL,
      cancel_at_period_end = false,
      updated_at = now()
    FROM public.households h
    JOIN auth.users u ON u.id = h.created_by
    WHERE hs.household_id = h.id
      AND lower(u.email) = v_email;

  ELSIF p_action = 'revoke' THEN
    SELECT ua.is_founder INTO v_is_founder
    FROM public.unlimited_accounts ua
    WHERE ua.email = v_email;

    IF v_is_founder IS TRUE THEN
      RAISE EXCEPTION 'Cannot revoke primary founder account.';
    END IF;

    DELETE FROM public.unlimited_accounts
    WHERE email = v_email
      AND is_founder = false;

    UPDATE public.household_subscriptions hs
    SET
      plan_code = 'household',
      status = 'trialing',
      billing_interval = 'monthly',
      trial_starts_at = now(),
      trial_ends_at = now() + interval '14 days',
      current_period_start = NULL,
      current_period_end = NULL,
      updated_at = now()
    FROM public.households h
    JOIN auth.users u ON u.id = h.created_by
    WHERE hs.household_id = h.id
      AND lower(u.email) = v_email
      AND hs.plan_code = 'founder_unlimited';

  ELSE
    RAISE EXCEPTION 'Invalid action. Use grant or revoke.';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rpc_manage_unlimited_account(text, text, text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_manage_unlimited_account(text, text, text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_manage_unlimited_account(text, text, text) TO authenticated;
  END IF;
END $$;
