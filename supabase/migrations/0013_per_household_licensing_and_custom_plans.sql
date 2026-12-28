-- Vellum Migration 0013: Strict Per-Household Licensing & Revised 4-Tier Pricing (Starter / Pro / Family / Custom)
-- ZERO destructive DROP statements so live Supabase applies quickly and cleanly.

-- =============================================================================
-- 1. REMOVE INVITATION-BASED UNLIMITED INHERITANCE
--    Invited members may ONLY use a household's license inside that same household.
--    If they create their own separate household, it starts a new 14-day trial
--    and requires its own independent subscription license.
-- =============================================================================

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
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_unlimited_user(uuid) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.is_unlimited_user(uuid) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE EXECUTE ON FUNCTION public.is_unlimited_user(uuid) FROM authenticated;
  END IF;
END $$;

-- Update rpc_create_household notification copy to reflect strict per-household licensing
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
-- 2. REVISED 4-TIER SUBSCRIPTION PLANS (max_households = 1 per license)
--    Starter: 1 User, 2 Accounts, 6 Envelopes
--    Pro:     3 Users, 5 Accounts, 10 Envelopes
--    Family:  7 Users, 12 Accounts, 20 Envelopes
--    Custom:  Configurable 1–50 Users, 1–100 Accounts, 1–200 Envelopes
-- =============================================================================

INSERT INTO public.subscription_plans (
  code, name, tagline,
  monthly_price_usd, annual_price_usd,
  monthly_price_tzs, annual_price_tzs,
  max_members, max_accounts, max_envelopes, max_households,
  features, is_popular, sort_order, is_active
) VALUES
  (
    'personal',
    'Starter',
    'Essential household budgeting for one person with clean envelopes or budgets.',
    3.99, 39.00,
    7000, 70000,
    1, 2, 6, 1,
    '{"highlights": ["1 user · 1 household per license", "Up to 2 financial accounts", "Up to 6 envelopes or category budgets", "Choose Cash Envelopes, Category Budgets, or both", "Private side income & multi-currency live FX", "All 9 Vellum themes, CSV exports & mobile PWA"]}'::jsonb,
    false, 1, true
  ),
  (
    'household',
    'Pro',
    'Shared household stewardship with cash custody, reimbursements, and dual approvals.',
    8.99, 89.00,
    16000, 160000,
    3, 5, 10, 1,
    '{"highlights": ["Up to 3 users · 1 household per license", "Up to 5 financial accounts", "Up to 10 envelopes or category budgets", "Cash custody, spending missions & reimbursements", "Dual-approval shared savings & money requests", "Daily cash reconciliation + CSV, Excel & PDF exports"]}'::jsonb,
    true, 2, true
  ),
  (
    'family_plus',
    'Family',
    'Expanded capacity for growing families and multi-currency homes under one roof.',
    16.99, 169.00,
    30000, 300000,
    7, 12, 20, 1,
    '{"highlights": ["Up to 7 users · 1 household per license", "Up to 12 financial accounts", "Up to 20 envelopes or category budgets", "Full multi-currency FX + segregated crypto tracking", "All approvals, custody, private side income & audit logs", "Priority onboarding & support + CSV, Excel & PDF exports"]}'::jsonb,
    false, 3, true
  ),
  (
    'custom',
    'Custom',
    'Configure the exact users, accounts, and envelopes your household needs.',
    5.20, 52.00,
    9500, 95000,
    1, 2, 6, 1,
    '{"highlights": ["Choose 1 to 50 household users", "Choose 1 to 100 financial accounts", "Choose 1 to 200 envelopes or category budgets", "1 household per subscription license", "Instant fee calculation in USD or TZS", "Includes all Vellum modules, approvals & exports"]}'::jsonb,
    false, 4, true
  ),
  (
    'founder_unlimited',
    'Founder Unlimited',
    'Lifetime unlimited access inside this household (invited members use it within this household only).',
    0, 0,
    0, 0,
    999999, 999999, 999999, 1,
    '{"highlights": ["Unlimited members inside this household", "Unlimited financial accounts & envelopes", "Invited members share access in this household only", "Separate households require their own subscription", "All Pro features, approvals & exports — never expires"]}'::jsonb,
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

-- =============================================================================
-- 3. CUSTOM PLAN OVERRIDE COLUMNS
-- =============================================================================

ALTER TABLE public.household_subscriptions
  ADD COLUMN IF NOT EXISTS custom_max_members integer CHECK (custom_max_members IS NULL OR custom_max_members >= 1),
  ADD COLUMN IF NOT EXISTS custom_max_accounts integer CHECK (custom_max_accounts IS NULL OR custom_max_accounts >= 1),
  ADD COLUMN IF NOT EXISTS custom_max_envelopes integer CHECK (custom_max_envelopes IS NULL OR custom_max_envelopes >= 1),
  ADD COLUMN IF NOT EXISTS custom_monthly_price_usd numeric(10, 2) CHECK (custom_monthly_price_usd IS NULL OR custom_monthly_price_usd >= 0),
  ADD COLUMN IF NOT EXISTS custom_monthly_price_tzs numeric(14, 0) CHECK (custom_monthly_price_tzs IS NULL OR custom_monthly_price_tzs >= 0);

ALTER TABLE public.billing_upgrade_requests
  ADD COLUMN IF NOT EXISTS requested_members integer CHECK (requested_members IS NULL OR requested_members BETWEEN 1 AND 50),
  ADD COLUMN IF NOT EXISTS requested_accounts integer CHECK (requested_accounts IS NULL OR requested_accounts BETWEEN 1 AND 100),
  ADD COLUMN IF NOT EXISTS requested_envelopes integer CHECK (requested_envelopes IS NULL OR requested_envelopes BETWEEN 1 AND 200),
  ADD COLUMN IF NOT EXISTS quoted_amount numeric(14, 2) CHECK (quoted_amount IS NULL OR quoted_amount >= 0);

-- =============================================================================
-- 4. ENFORCE MEMBER, ACCOUNT, AND ENVELOPE LIMITS PER HOUSEHOLD
-- =============================================================================

CREATE OR REPLACE FUNCTION public.enforce_invitation_plan_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub record;
  v_max_members integer;
  v_active_count integer;
  v_pending_count integer;
BEGIN
  SELECT
    hs.status,
    hs.trial_ends_at,
    hs.current_period_end,
    COALESCE(hs.custom_max_members, sp.max_members) AS max_members
  INTO v_sub
  FROM public.household_subscriptions hs
  JOIN public.subscription_plans sp ON sp.code = hs.plan_code
  WHERE hs.household_id = NEW.household_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_sub.status = 'expired'
     OR (v_sub.status = 'trialing' AND v_sub.trial_ends_at < now())
     OR (v_sub.status = 'canceled' AND COALESCE(v_sub.current_period_end, v_sub.trial_ends_at) < now())
  THEN
    RAISE EXCEPTION 'Your 14-day free trial or subscription has expired. Upgrade in Billing to invite members.';
  END IF;

  v_max_members := v_sub.max_members;

  SELECT count(*)::integer INTO v_active_count
  FROM public.household_members
  WHERE household_id = NEW.household_id
    AND status = 'active';

  SELECT count(*)::integer INTO v_pending_count
  FROM public.household_invitations
  WHERE household_id = NEW.household_id
    AND accepted_at IS NULL
    AND expires_at > now();

  IF (v_active_count + v_pending_count) >= v_max_members THEN
    RAISE EXCEPTION 'Member limit (%) reached for your current plan. Upgrade in Billing or choose a Custom plan to invite more members.', v_max_members;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_account_plan_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub record;
  v_max_accounts integer;
  v_count integer;
BEGIN
  -- System Monthly Cash Pool never counts toward the user account quota
  IF NEW.is_cash_pool IS TRUE THEN
    RETURN NEW;
  END IF;

  SELECT
    hs.status,
    hs.trial_ends_at,
    hs.current_period_end,
    COALESCE(hs.custom_max_accounts, sp.max_accounts) AS max_accounts
  INTO v_sub
  FROM public.household_subscriptions hs
  JOIN public.subscription_plans sp ON sp.code = hs.plan_code
  WHERE hs.household_id = NEW.household_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_sub.status = 'expired'
     OR (v_sub.status = 'trialing' AND v_sub.trial_ends_at < now())
     OR (v_sub.status = 'canceled' AND COALESCE(v_sub.current_period_end, v_sub.trial_ends_at) < now())
  THEN
    RAISE EXCEPTION 'Your 14-day free trial or subscription has expired. Upgrade in Billing to add financial accounts.';
  END IF;

  v_max_accounts := v_sub.max_accounts;

  SELECT count(*)::integer INTO v_count
  FROM public.financial_accounts
  WHERE household_id = NEW.household_id
    AND is_archived = false
    AND is_cash_pool = false;

  IF v_count >= v_max_accounts THEN
    RAISE EXCEPTION 'Account limit (%) reached for your current plan. Upgrade in Billing or choose a Custom plan to add more accounts.', v_max_accounts;
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.enforce_envelope_plan_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_sub record;
  v_max_envelopes integer;
  v_count integer;
BEGIN
  SELECT
    hs.status,
    hs.trial_ends_at,
    hs.current_period_end,
    COALESCE(hs.custom_max_envelopes, sp.max_envelopes) AS max_envelopes
  INTO v_sub
  FROM public.household_subscriptions hs
  JOIN public.subscription_plans sp ON sp.code = hs.plan_code
  WHERE hs.household_id = NEW.household_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  IF v_sub.status = 'expired'
     OR (v_sub.status = 'trialing' AND v_sub.trial_ends_at < now())
     OR (v_sub.status = 'canceled' AND COALESCE(v_sub.current_period_end, v_sub.trial_ends_at) < now())
  THEN
    RAISE EXCEPTION 'Your 14-day free trial or subscription has expired. Upgrade in Billing to create envelopes or budgets.';
  END IF;

  v_max_envelopes := v_sub.max_envelopes;

  SELECT count(*)::integer INTO v_count
  FROM public.envelopes
  WHERE household_id = NEW.household_id
    AND status = 'active';

  IF v_count >= v_max_envelopes THEN
    RAISE EXCEPTION 'Envelope limit (%) reached for your current plan. Upgrade in Billing or choose a Custom plan to add more envelopes.', v_max_envelopes;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_invitation_plan_limit() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enforce_account_plan_limit() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.enforce_envelope_plan_limit() FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.enforce_invitation_plan_limit() FROM anon;
    REVOKE EXECUTE ON FUNCTION public.enforce_account_plan_limit() FROM anon;
    REVOKE EXECUTE ON FUNCTION public.enforce_envelope_plan_limit() FROM anon;
  END IF;
END $$;

CREATE OR REPLACE TRIGGER trg_enforce_account_plan_limit
  BEFORE INSERT ON public.financial_accounts
  FOR EACH ROW EXECUTE FUNCTION public.enforce_account_plan_limit();

CREATE OR REPLACE TRIGGER trg_enforce_envelope_plan_limit
  BEFORE INSERT ON public.envelopes
  FOR EACH ROW EXECUTE FUNCTION public.enforce_envelope_plan_limit();

-- =============================================================================
-- 5. FOUNDER UPGRADE REQUEST RPCs WITH CUSTOM QUOTA SUPPORT
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_founder_list_upgrade_requests_v2()
RETURNS TABLE (
  id uuid,
  household_id uuid,
  household_name text,
  plan_code text,
  plan_name text,
  billing_interval text,
  billing_currency text,
  payment_method_preference text,
  contact_email text,
  notes text,
  status text,
  created_at timestamptz,
  requested_members integer,
  requested_accounts integer,
  requested_envelopes integer,
  quoted_amount numeric
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_founder_account() THEN
    RAISE EXCEPTION 'Unauthorized: founder access required.';
  END IF;

  RETURN QUERY
  SELECT
    bur.id,
    bur.household_id,
    h.name AS household_name,
    bur.plan_code,
    sp.name AS plan_name,
    bur.billing_interval,
    bur.billing_currency,
    bur.payment_method_preference,
    bur.contact_email,
    bur.notes,
    bur.status,
    bur.created_at,
    bur.requested_members,
    bur.requested_accounts,
    bur.requested_envelopes,
    bur.quoted_amount
  FROM public.billing_upgrade_requests bur
  JOIN public.households h ON h.id = bur.household_id
  JOIN public.subscription_plans sp ON sp.code = bur.plan_code
  ORDER BY (bur.status = 'pending') DESC, bur.created_at DESC
  LIMIT 50;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_founder_decide_upgrade_request(
  p_request_id uuid,
  p_action text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_req record;
  v_plan_name text;
  v_interval interval;
  v_c_members integer := NULL;
  v_c_accounts integer := NULL;
  v_c_envelopes integer := NULL;
  v_c_usd numeric(10, 2) := NULL;
  v_c_tzs numeric(14, 0) := NULL;
BEGIN
  IF NOT public.is_founder_account() THEN
    RAISE EXCEPTION 'Unauthorized: founder access required.';
  END IF;

  SELECT *
  INTO v_req
  FROM public.billing_upgrade_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Upgrade request not found.';
  END IF;

  IF v_req.status <> 'pending' THEN
    RAISE EXCEPTION 'Upgrade request has already been processed (status: %).', v_req.status;
  END IF;

  IF p_action = 'activate' THEN
    SELECT name INTO v_plan_name
    FROM public.subscription_plans
    WHERE code = v_req.plan_code;

    v_interval := CASE
      WHEN v_req.billing_interval = 'annual' THEN interval '1 year'
      ELSE interval '1 month'
    END;

    IF v_req.plan_code = 'custom' THEN
      v_c_members := LEAST(GREATEST(COALESCE(v_req.requested_members, 1), 1), 50);
      v_c_accounts := LEAST(GREATEST(COALESCE(v_req.requested_accounts, 2), 1), 100);
      v_c_envelopes := LEAST(GREATEST(COALESCE(v_req.requested_envelopes, 6), 1), 200);
      v_c_usd := ROUND((2.00 + v_c_members * 1.50 + v_c_accounts * 0.40 + v_c_envelopes * 0.15)::numeric, 2);
      v_c_tzs := ROUND(((3500 + v_c_members * 2500 + v_c_accounts * 750 + v_c_envelopes * 300)::numeric) / 500.0) * 500;
    END IF;

    UPDATE public.billing_upgrade_requests
    SET status = 'activated'
    WHERE id = p_request_id;

    INSERT INTO public.household_subscriptions (
      household_id, plan_code, status, billing_interval, billing_currency,
      provider, current_period_start, current_period_end, cancel_at_period_end,
      custom_max_members, custom_max_accounts, custom_max_envelopes,
      custom_monthly_price_usd, custom_monthly_price_tzs, updated_at
    ) VALUES (
      v_req.household_id, v_req.plan_code, 'active', v_req.billing_interval, v_req.billing_currency,
      'manual', now(), now() + v_interval, false,
      v_c_members, v_c_accounts, v_c_envelopes,
      v_c_usd, v_c_tzs, now()
    )
    ON CONFLICT (household_id) DO UPDATE SET
      plan_code = EXCLUDED.plan_code,
      status = 'active',
      billing_interval = EXCLUDED.billing_interval,
      billing_currency = EXCLUDED.billing_currency,
      provider = 'manual',
      current_period_start = now(),
      current_period_end = now() + v_interval,
      cancel_at_period_end = false,
      custom_max_members = EXCLUDED.custom_max_members,
      custom_max_accounts = EXCLUDED.custom_max_accounts,
      custom_max_envelopes = EXCLUDED.custom_max_envelopes,
      custom_monthly_price_usd = EXCLUDED.custom_monthly_price_usd,
      custom_monthly_price_tzs = EXCLUDED.custom_monthly_price_tzs,
      updated_at = now();

    PERFORM public.create_notification(
      v_req.household_id,
      v_req.requested_by,
      'subscription',
      'Subscription activated',
      CASE
        WHEN v_req.plan_code = 'custom' THEN
          'Your Custom plan (' || v_c_members || ' users, ' || v_c_accounts || ' accounts, ' || v_c_envelopes || ' envelopes · ' || v_req.billing_interval || ') is now active.'
        ELSE
          'Your ' || COALESCE(v_plan_name, v_req.plan_code) || ' (' || v_req.billing_interval || ') subscription is now active.'
      END,
      '/billing',
      'household_subscription',
      v_req.household_id
    );

  ELSIF p_action = 'cancel' THEN
    UPDATE public.billing_upgrade_requests
    SET status = 'cancelled'
    WHERE id = p_request_id;
  ELSE
    RAISE EXCEPTION 'Invalid action. Use activate or cancel.';
  END IF;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rpc_founder_list_upgrade_requests_v2() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.rpc_founder_decide_upgrade_request(uuid, text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_founder_list_upgrade_requests_v2() FROM anon;
    REVOKE EXECUTE ON FUNCTION public.rpc_founder_decide_upgrade_request(uuid, text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_founder_list_upgrade_requests_v2() TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_founder_decide_upgrade_request(uuid, text) TO authenticated;
  END IF;
END $$;
