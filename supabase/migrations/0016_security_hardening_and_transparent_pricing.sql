-- Vellum Migration 0016: Security Hardening (Hidden-Account Ledger RLS,
-- Email-Bound Invitations, Security Alerts) & Transparent Zero-Base-Fee Pricing.
-- ZERO destructive DROP statements.

-- =============================================================================
-- 1. CLOSE HIDDEN-ACCOUNT & HIDDEN-CRYPTO LEAKS ON LEDGER TABLES
-- =============================================================================

CREATE OR REPLACE FUNCTION public.is_ledger_account_visible(
  p_household_id uuid,
  p_ledger_account_id uuid
)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_ledger_account_id IS NULL THEN true
    WHEN public.is_household_super_admin(p_household_id) THEN true
    ELSE NOT EXISTS (
      SELECT 1
      FROM public.financial_accounts fa
      WHERE fa.household_id = p_household_id
        AND fa.ledger_account_id = p_ledger_account_id
        AND (
          fa.is_hidden_by_super_admin = true
          OR (
            COALESCE(
              (SELECT (h.hidden_features ->> 'hide_crypto')::boolean FROM public.households h WHERE h.id = p_household_id),
              false
            )
            AND (
              fa.account_type::text = 'crypto'
              OR EXISTS (
                SELECT 1 FROM public.currencies c
                WHERE c.code = fa.currency AND c.is_crypto = true
              )
            )
          )
        )
    )
  END;
$$;

REVOKE EXECUTE ON FUNCTION public.is_ledger_account_visible(uuid, uuid) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.is_ledger_account_visible(uuid, uuid) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.is_ledger_account_visible(uuid, uuid) TO authenticated;
  END IF;
END $$;

ALTER POLICY ledger_accounts_select ON public.ledger_accounts
  USING (
    public.is_household_member(household_id)
    AND public.is_ledger_account_visible(household_id, id)
  );

ALTER POLICY ledger_entries_select ON public.ledger_entries
  USING (
    public.is_household_member(household_id)
    AND public.is_ledger_account_visible(household_id, ledger_account_id)
  );

ALTER POLICY ledger_tx_select ON public.ledger_transactions
  USING (
    public.is_household_member(household_id)
    AND public.is_ledger_account_visible(household_id, source_ledger_account_id)
    AND public.is_ledger_account_visible(household_id, destination_ledger_account_id)
  );

-- =============================================================================
-- 2. BIND HOUSEHOLD INVITATIONS STRICTLY TO INVITED EMAIL + SECURITY ALERTS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_accept_invitation(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
  v_inv record;
  v_admin record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT lower(btrim(email)) INTO v_user_email
  FROM auth.users
  WHERE id = v_uid;

  SELECT * INTO v_inv
  FROM public.household_invitations
  WHERE token = btrim(p_token)
    AND accepted_at IS NULL
    AND expires_at > now()
  FOR UPDATE;

  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'Invitation token is invalid, expired, or already used.';
  END IF;

  IF v_user_email IS NULL OR lower(btrim(v_inv.email)) <> v_user_email THEN
    RAISE EXCEPTION 'This invitation was issued for a different email address.';
  END IF;

  INSERT INTO public.profiles (id)
  VALUES (v_uid)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.household_members (household_id, user_id, role, status, invited_by)
  VALUES (v_inv.household_id, v_uid, v_inv.role, 'active', v_inv.invited_by)
  ON CONFLICT (household_id, user_id) DO UPDATE
  SET status = 'active', role = EXCLUDED.role, updated_at = now();

  UPDATE public.household_invitations
  SET accepted_by = v_uid, accepted_at = now()
  WHERE id = v_inv.id;

  INSERT INTO public.notification_preferences (household_id, user_id)
  VALUES (v_inv.household_id, v_uid)
  ON CONFLICT (household_id, user_id) DO NOTHING;

  PERFORM public.write_audit_log(
    v_inv.household_id, v_uid, 'household.invitation_accepted',
    'household_invitation', v_inv.id,
    jsonb_build_object('role', v_inv.role, 'email', v_inv.email)
  );

  -- Security alert to household Super Admins
  FOR v_admin IN
    SELECT user_id FROM public.household_members
    WHERE household_id = v_inv.household_id
      AND status = 'active'
      AND is_super_admin = true
      AND user_id <> v_uid
  LOOP
    PERFORM public.create_notification(
      v_inv.household_id, v_admin.user_id, 'security',
      'New member joined household',
      v_user_email || ' accepted an invitation as ' || v_inv.role::text || '.',
      '/settings?tab=members', 'household_member', v_uid
    );
  END LOOP;

  RETURN v_inv.household_id;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.rpc_accept_invitation(text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_accept_invitation(text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_accept_invitation(text) TO authenticated;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.notify_member_role_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin record;
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role THEN
    PERFORM public.write_audit_log(
      NEW.household_id,
      COALESCE(auth.uid(), NEW.user_id),
      'member.role_changed',
      'household_member',
      NEW.id,
      jsonb_build_object('user_id', NEW.user_id, 'old_role', OLD.role, 'new_role', NEW.role)
    );

    FOR v_admin IN
      SELECT user_id FROM public.household_members
      WHERE household_id = NEW.household_id
        AND status = 'active'
        AND is_super_admin = true
        AND user_id <> COALESCE(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid)
    LOOP
      PERFORM public.create_notification(
        NEW.household_id, v_admin.user_id, 'security',
        'Member role updated',
        'A household member role changed from ' || OLD.role::text || ' to ' || NEW.role::text || '.',
        '/settings?tab=members', 'household_member', NEW.id
      );
    END LOOP;
  END IF;
  RETURN NEW;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.notify_member_role_change() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.notify_member_role_change() FROM anon;
  END IF;
END $$;

CREATE OR REPLACE TRIGGER trg_notify_member_role_change
  AFTER UPDATE OF role ON public.household_members
  FOR EACH ROW EXECUTE FUNCTION public.notify_member_role_change();

-- =============================================================================
-- 3. TRANSPARENT, ZERO-BASE-FEE PRICING ALIGNED 1:1 WITH CUSTOM CALCULATOR
--    USD: $1.00/user + $0.50/account + $0.25/envelope per month (annual = 10x)
--    TZS: TSh 2,000/user + TSh 1,000/account + TSh 500/envelope (annual = 10x)
--    Starter (1u/2a/6e):  $3.50/mo ($35/yr)  | TSh 7,000/mo  (TSh 70,000/yr)
--    Pro     (3u/5a/10e): $8.00/mo ($80/yr)  | TSh 16,000/mo (TSh 160,000/yr)
--    Family  (7u/12a/20e):$18.00/mo ($180/yr)| TSh 36,000/mo (TSh 360,000/yr)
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
    3.50, 35.00,
    7000, 70000,
    1, 2, 6, 1,
    '{"highlights": ["1 user · 1 household per license", "Up to 2 financial accounts", "Up to 6 envelopes or category budgets", "Choose Cash Envelopes, Category Budgets, or both", "Private side income & multi-currency live FX", "All 9 Vellum themes, CSV exports & mobile PWA"]}'::jsonb,
    false, 1, true
  ),
  (
    'household',
    'Pro',
    'Shared household stewardship with cash custody, reimbursements, and dual approvals.',
    8.00, 80.00,
    16000, 160000,
    3, 5, 10, 1,
    '{"highlights": ["Up to 3 users · 1 household per license", "Up to 5 financial accounts", "Up to 10 envelopes or category budgets", "Cash custody, spending missions & reimbursements", "Dual-approval shared savings & money requests", "Daily cash reconciliation + CSV, Excel & PDF exports"]}'::jsonb,
    true, 2, true
  ),
  (
    'family_plus',
    'Family',
    'Expanded capacity for growing families and multi-currency homes under one roof.',
    18.00, 180.00,
    36000, 360000,
    7, 12, 20, 1,
    '{"highlights": ["Up to 7 users · 1 household per license", "Up to 12 financial accounts", "Up to 20 envelopes or category budgets", "Full multi-currency FX + segregated crypto tracking", "All approvals, custody, private side income & audit logs", "Priority onboarding & support + CSV, Excel & PDF exports"]}'::jsonb,
    false, 3, true
  ),
  (
    'custom',
    'Custom',
    'Build the exact plan you need — pay only for your users, accounts, and envelopes.',
    3.50, 35.00,
    7000, 70000,
    1, 2, 6, 1,
    '{"highlights": ["Choose 1 to 50 household users ($1/mo each)", "Choose 1 to 100 financial accounts ($0.50/mo each)", "Choose 1 to 200 envelopes/budgets ($0.25/mo each)", "Zero hidden base fee · 1 household per license", "Instant live fee calculation in USD or TZS", "Includes all Vellum modules, approvals & exports"]}'::jsonb,
    false, 4, true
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
      v_c_usd := ROUND((v_c_members * 1.00 + v_c_accounts * 0.50 + v_c_envelopes * 0.25)::numeric, 2);
      v_c_tzs := (v_c_members * 2000 + v_c_accounts * 1000 + v_c_envelopes * 500)::numeric;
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
