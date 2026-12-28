-- HearthLedger Migration 0008: Commercial SaaS Subscriptions, 14-Day Trial,
-- Billing Upgrade Requests, Plan Member Limits & Theme Customization

-- =============================================================================
-- 1. SUBSCRIPTION PLANS (Public catalog)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.subscription_plans (
  code text PRIMARY KEY CHECK (code ~ '^[a-z0-9_]+$'),
  name text NOT NULL,
  tagline text NOT NULL,
  monthly_price_usd numeric(10, 2) NOT NULL CHECK (monthly_price_usd >= 0),
  annual_price_usd numeric(10, 2) NOT NULL CHECK (annual_price_usd >= 0),
  monthly_price_tzs numeric(14, 0) NOT NULL CHECK (monthly_price_tzs >= 0),
  annual_price_tzs numeric(14, 0) NOT NULL CHECK (annual_price_tzs >= 0),
  max_members integer NOT NULL CHECK (max_members >= 1),
  max_accounts integer NOT NULL CHECK (max_accounts >= 1),
  max_envelopes integer NOT NULL CHECK (max_envelopes >= 1),
  max_households integer NOT NULL DEFAULT 1 CHECK (max_households >= 1),
  features jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_popular boolean NOT NULL DEFAULT false,
  sort_order smallint NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

INSERT INTO public.subscription_plans (
  code, name, tagline,
  monthly_price_usd, annual_price_usd,
  monthly_price_tzs, annual_price_tzs,
  max_members, max_accounts, max_envelopes, max_households,
  features, is_popular, sort_order, is_active
) VALUES
  (
    'personal',
    'Solo Budget',
    'For individuals mastering physical cash envelopes and multi-currency accounts.',
    4.99, 49.00,
    8000, 80000,
    1, 5, 15, 1,
    '{"highlights": ["1 household member", "Up to 5 financial accounts", "Up to 15 envelopes & sinking funds", "Multi-currency + segregated crypto", "Daily cash reconciliation & audit log", "CSV exports & PWA mobile app"]}'::jsonb,
    false, 1, true
  ),
  (
    'household',
    'Household Pro',
    'Complete shared budgeting, cash custody missions, and dual-approval savings.',
    9.99, 99.00,
    18000, 180000,
    5, 25, 50, 2,
    '{"highlights": ["Up to 5 household members", "Up to 25 accounts & 50 envelopes", "Up to 2 households with quick switcher", "Cash custody & spending missions", "Wrong-envelope reimbursements", "Dual-approval shared savings", "CSV, Excel & PDF reports + push alerts"]}'::jsonb,
    true, 2, true
  ),
  (
    'family_plus',
    'Family & Diaspora Plus',
    'For extended families, cross-border households, and unlimited financial tracking.',
    19.99, 199.00,
    35000, 350000,
    15, 999, 999, 5,
    '{"highlights": ["Up to 15 household members", "Unlimited accounts & envelopes", "Up to 5 separate households", "All approvals, custody & FX workflows", "Priority support & onboarding help", "Full audit exports (CSV, Excel, PDF)", "Early access to receipt OCR & auto-FX"]}'::jsonb,
    false, 3, true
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

ALTER TABLE public.subscription_plans ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS subscription_plans_select ON public.subscription_plans;
CREATE POLICY subscription_plans_select ON public.subscription_plans
  FOR SELECT USING (is_active = true);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    GRANT SELECT ON public.subscription_plans TO anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT ON public.subscription_plans TO authenticated;
  END IF;
END $$;

-- =============================================================================
-- 2. HOUSEHOLD SUBSCRIPTIONS (Strictly server/webhook managed; read-only to members)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.household_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL UNIQUE REFERENCES public.households(id) ON DELETE CASCADE,
  plan_code text NOT NULL DEFAULT 'household' REFERENCES public.subscription_plans(code),
  status text NOT NULL DEFAULT 'trialing' CHECK (status IN ('trialing', 'active', 'past_due', 'canceled', 'expired')),
  billing_interval text NOT NULL DEFAULT 'monthly' CHECK (billing_interval IN ('monthly', 'annual')),
  billing_currency text NOT NULL DEFAULT 'USD' CHECK (billing_currency IN ('USD', 'TZS', 'EUR', 'GBP', 'KES')),
  trial_starts_at timestamptz NOT NULL DEFAULT now(),
  trial_ends_at timestamptz NOT NULL DEFAULT (now() + interval '14 days'),
  current_period_start timestamptz,
  current_period_end timestamptz,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  provider text CHECK (provider IN ('stripe', 'paddle', 'lemonsqueezy', 'flutterwave', 'pesapal', 'manual')),
  provider_customer_id text,
  provider_subscription_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_household_subscriptions_status
  ON public.household_subscriptions(status, trial_ends_at);

ALTER TABLE public.household_subscriptions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS household_subscriptions_select ON public.household_subscriptions;
CREATE POLICY household_subscriptions_select ON public.household_subscriptions
  FOR SELECT TO authenticated
  USING (public.is_household_member(household_id));

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT ON public.household_subscriptions TO authenticated;
    REVOKE INSERT, UPDATE, DELETE ON public.household_subscriptions FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.household_subscriptions FROM anon;
  END IF;
END $$;

-- Backfill existing households with a 14-day Household Pro trial
INSERT INTO public.household_subscriptions (
  household_id, plan_code, status, billing_interval, billing_currency,
  trial_starts_at, trial_ends_at
)
SELECT
  h.id,
  'household',
  'trialing',
  'monthly',
  CASE
    WHEN h.base_currency IN ('USD', 'TZS', 'EUR', 'GBP', 'KES') THEN h.base_currency
    ELSE 'USD'
  END,
  now(),
  now() + interval '14 days'
FROM public.households h
ON CONFLICT (household_id) DO NOTHING;

-- =============================================================================
-- 3. BILLING UPGRADE REQUESTS (Mobile Money / manual / pre-Stripe activation)
-- =============================================================================

CREATE TABLE IF NOT EXISTS public.billing_upgrade_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  requested_by uuid NOT NULL REFERENCES auth.users(id),
  plan_code text NOT NULL REFERENCES public.subscription_plans(code),
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly', 'annual')),
  billing_currency text NOT NULL CHECK (billing_currency IN ('USD', 'TZS', 'EUR', 'GBP', 'KES')),
  payment_method_preference text NOT NULL DEFAULT 'card',
  contact_email text NOT NULL,
  notes text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'contacted', 'activated', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_billing_upgrade_requests_household
  ON public.billing_upgrade_requests(household_id, created_at DESC);

ALTER TABLE public.billing_upgrade_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS billing_upgrade_requests_select ON public.billing_upgrade_requests;
CREATE POLICY billing_upgrade_requests_select ON public.billing_upgrade_requests
  FOR SELECT TO authenticated
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS billing_upgrade_requests_insert ON public.billing_upgrade_requests;
CREATE POLICY billing_upgrade_requests_insert ON public.billing_upgrade_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    public.has_household_permission(household_id, 'manage_household')
    AND requested_by = (select auth.uid())
  );

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, INSERT ON public.billing_upgrade_requests TO authenticated;
  END IF;
END $$;

-- =============================================================================
-- 4. THEME & COLOR SCHEME CUSTOMIZATION ON USER_SETTINGS
-- =============================================================================

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS color_scheme text NOT NULL DEFAULT 'emerald'
    CHECK (color_scheme IN ('emerald', 'ocean', 'indigo', 'amber', 'rose', 'slate', 'forest', 'violet'));

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS ui_radius text NOT NULL DEFAULT 'default'
    CHECK (ui_radius IN ('sharp', 'default', 'rounded'));

ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS ui_density text NOT NULL DEFAULT 'comfortable'
    CHECK (ui_density IN ('compact', 'comfortable'));

-- =============================================================================
-- 5. UPDATE rpc_create_household TO START 14-DAY FREE TRIAL AUTOMATICALLY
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

  -- Automatically provision a 14-day Household Pro free trial
  v_billing_ccy := CASE
    WHEN v_ccy IN ('USD', 'TZS', 'EUR', 'GBP', 'KES') THEN v_ccy
    ELSE 'USD'
  END;

  INSERT INTO public.household_subscriptions (
    household_id, plan_code, status, billing_interval, billing_currency,
    trial_starts_at, trial_ends_at
  ) VALUES (
    v_household_id, 'household', 'trialing', 'monthly', v_billing_ccy,
    now(), now() + interval '14 days'
  );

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

  PERFORM public.create_notification(
    v_household_id,
    v_uid,
    'subscription',
    'Welcome to your 14-day Household Pro trial',
    'Explore all envelopes, cash custody missions, dual-approval savings, and exports free for 14 days. No credit card required.',
    '/billing',
    'household_subscription',
    v_household_id
  );

  PERFORM public.write_audit_log(
    v_household_id, v_uid, 'household.created', 'household', v_household_id,
    jsonb_build_object('name', btrim(p_name), 'base_currency', v_ccy, 'trial_days', 14)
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
-- 6. PLAN MEMBER LIMIT & TRIAL EXPIRATION TRIGGER ON HOUSEHOLD INVITATIONS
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
    sp.max_members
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
    RAISE EXCEPTION 'Member limit (%) reached for your current plan. Upgrade in Billing to invite more members.', v_max_members;
  END IF;

  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.enforce_invitation_plan_limit() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.enforce_invitation_plan_limit() FROM anon;
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_enforce_invitation_plan_limit ON public.household_invitations;
CREATE TRIGGER trg_enforce_invitation_plan_limit
  BEFORE INSERT ON public.household_invitations
  FOR EACH ROW EXECUTE FUNCTION public.enforce_invitation_plan_limit();
