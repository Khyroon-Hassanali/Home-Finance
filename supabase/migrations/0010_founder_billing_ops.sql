-- HearthLedger Migration 0010: Founder Upgrade Request Operations
-- Allows the founder account to review and activate/decline Mobile Money,
-- bank transfer, and manual subscription upgrade requests directly from /billing.

CREATE OR REPLACE FUNCTION public.rpc_founder_list_upgrade_requests()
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
  created_at timestamptz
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
    bur.created_at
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

    UPDATE public.billing_upgrade_requests
    SET status = 'activated'
    WHERE id = p_request_id;

    INSERT INTO public.household_subscriptions (
      household_id, plan_code, status, billing_interval, billing_currency,
      provider, current_period_start, current_period_end, cancel_at_period_end, updated_at
    ) VALUES (
      v_req.household_id, v_req.plan_code, 'active', v_req.billing_interval, v_req.billing_currency,
      'manual', now(), now() + v_interval, false, now()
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
      updated_at = now();

    PERFORM public.create_notification(
      v_req.household_id,
      v_req.requested_by,
      'subscription',
      'Subscription activated',
      'Your ' || COALESCE(v_plan_name, v_req.plan_code) || ' (' || v_req.billing_interval || ') subscription is now active.',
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

REVOKE EXECUTE ON FUNCTION public.rpc_founder_list_upgrade_requests() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.rpc_founder_decide_upgrade_request(uuid, text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_founder_list_upgrade_requests() FROM anon;
    REVOKE EXECUTE ON FUNCTION public.rpc_founder_decide_upgrade_request(uuid, text) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_founder_list_upgrade_requests() TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_founder_decide_upgrade_request(uuid, text) TO authenticated;
  END IF;
END $$;
