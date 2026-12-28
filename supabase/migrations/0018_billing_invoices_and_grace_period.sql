-- 0018_billing_invoices_and_grace_period.sql
-- Adds billing_invoices receipt history, 7-day failed-payment grace period columns,
-- grace-period enforcement in plan limit triggers, and automatic paid invoice creation
-- on Founder manual activation.

ALTER TABLE public.household_subscriptions
  ADD COLUMN IF NOT EXISTS payment_failed_at timestamptz,
  ADD COLUMN IF NOT EXISTS grace_period_ends_at timestamptz;

CREATE TABLE IF NOT EXISTS public.billing_invoices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_number text NOT NULL UNIQUE DEFAULT (
    'VEL-' || to_char(now(), 'YYYYMM') || '-' || upper(substr(encode(gen_random_bytes(4), 'hex'), 1, 6))
  ),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  plan_code text NOT NULL,
  billing_interval text NOT NULL CHECK (billing_interval IN ('monthly', 'annual')),
  currency text NOT NULL,
  amount numeric(14, 2) NOT NULL CHECK (amount >= 0),
  provider text NOT NULL CHECK (provider IN ('stripe', 'pesapal', 'mobile_money', 'bank_transfer', 'manual')),
  provider_reference text,
  hosted_invoice_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'void')),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_billing_invoices_household
  ON public.billing_invoices(household_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_billing_invoices_provider_ref
  ON public.billing_invoices(provider, provider_reference);

ALTER TABLE public.billing_invoices ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS billing_invoices_select ON public.billing_invoices;
CREATE POLICY billing_invoices_select
  ON public.billing_invoices
  FOR SELECT
  TO authenticated
  USING (public.is_household_member(household_id) OR public.is_founder_account());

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
    hs.grace_period_ends_at,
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
     OR (v_sub.status = 'past_due' AND v_sub.grace_period_ends_at IS NOT NULL AND v_sub.grace_period_ends_at < now())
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
  IF NEW.is_cash_pool IS TRUE THEN
    RETURN NEW;
  END IF;

  SELECT
    hs.status,
    hs.trial_ends_at,
    hs.current_period_end,
    hs.grace_period_ends_at,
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
     OR (v_sub.status = 'past_due' AND v_sub.grace_period_ends_at IS NOT NULL AND v_sub.grace_period_ends_at < now())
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
    hs.grace_period_ends_at,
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
     OR (v_sub.status = 'past_due' AND v_sub.grace_period_ends_at IS NOT NULL AND v_sub.grace_period_ends_at < now())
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
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE EXECUTE ON FUNCTION public.enforce_invitation_plan_limit() FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.enforce_account_plan_limit() FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.enforce_envelope_plan_limit() FROM authenticated;
  END IF;
END $$;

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
  v_inv_provider text;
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
      v_c_usd := ROUND((v_c_members * 1.00 + v_c_accounts * 0.50 + v_c_envelopes * 0.25)::numeric, 2);
      v_c_tzs := (v_c_members * 2000 + v_c_accounts * 1000 + v_c_envelopes * 500)::numeric;
    END IF;

    UPDATE public.billing_upgrade_requests
    SET status = 'activated'
    WHERE id = p_request_id;

    INSERT INTO public.household_subscriptions (
      household_id, plan_code, status, billing_interval, billing_currency,
      provider, current_period_start, current_period_end, cancel_at_period_end,
      payment_failed_at, grace_period_ends_at,
      custom_max_members, custom_max_accounts, custom_max_envelopes,
      custom_monthly_price_usd, custom_monthly_price_tzs, updated_at
    ) VALUES (
      v_req.household_id, v_req.plan_code, 'active', v_req.billing_interval, v_req.billing_currency,
      'manual', now(), now() + v_interval, false,
      NULL, NULL,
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
      payment_failed_at = NULL,
      grace_period_ends_at = NULL,
      custom_max_members = EXCLUDED.custom_max_members,
      custom_max_accounts = EXCLUDED.custom_max_accounts,
      custom_max_envelopes = EXCLUDED.custom_max_envelopes,
      custom_monthly_price_usd = EXCLUDED.custom_monthly_price_usd,
      custom_monthly_price_tzs = EXCLUDED.custom_monthly_price_tzs,
      updated_at = now();

    v_inv_provider := CASE
      WHEN v_req.payment_method_preference IN ('mobile_money', 'bank_transfer') THEN v_req.payment_method_preference
      ELSE 'manual'
    END;

    INSERT INTO public.billing_invoices (
      household_id, plan_code, billing_interval, currency, amount,
      provider, provider_reference, status, paid_at, metadata
    ) VALUES (
      v_req.household_id,
      v_req.plan_code,
      v_req.billing_interval,
      v_req.billing_currency,
      COALESCE(v_req.quoted_amount, 0),
      v_inv_provider,
      v_req.id::text,
      'paid',
      now(),
      jsonb_build_object(
        'upgrade_request_id', v_req.id,
        'custom_members', v_c_members,
        'custom_accounts', v_c_accounts,
        'custom_envelopes', v_c_envelopes
      )
    );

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
