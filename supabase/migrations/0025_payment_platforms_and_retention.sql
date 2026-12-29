-- Vellum Migration 0025: Payment Platforms / Side Business Accounts & Data Retention Policy
-- Strictly additive DDL — zero destructive DROP statements.

-- =============================================================================
-- 1. PAYMENT PLATFORM & SIDE BUSINESS ACCOUNT TYPES
-- =============================================================================

ALTER TYPE public.financial_account_type ADD VALUE IF NOT EXISTS 'payment_platform';
ALTER TYPE public.financial_account_type ADD VALUE IF NOT EXISTS 'business_account';

-- =============================================================================
-- 2. HOUSEHOLD DATA RETENTION POLICY ('3m' | '6m' | '1y' | '2y' | '5y' | 'permanent')
-- Default is '6m' for regular households and 'permanent' for founder accounts.
-- =============================================================================

ALTER TABLE public.households
  ADD COLUMN IF NOT EXISTS data_retention_policy text NOT NULL DEFAULT '6m'
  CHECK (data_retention_policy IN ('3m', '6m', '1y', '2y', '5y', 'permanent'));

-- Ensure existing founder households default to 'permanent'
UPDATE public.households h
SET data_retention_policy = 'permanent'
WHERE EXISTS (
  SELECT 1
  FROM public.household_members hm
  JOIN auth.users u ON u.id = hm.user_id
  JOIN public.unlimited_accounts ua ON ua.email = lower(u.email)
  WHERE hm.household_id = h.id
    AND hm.status = 'active'
    AND ua.is_founder = true
);

-- Automatically default new founder households to 'permanent'
CREATE OR REPLACE FUNCTION public.set_household_default_retention()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM auth.users u
    JOIN public.unlimited_accounts ua ON ua.email = lower(u.email)
    WHERE u.id = NEW.created_by
      AND ua.is_founder = true
  ) THEN
    NEW.data_retention_policy := 'permanent';
  ELSIF NEW.data_retention_policy IS NULL THEN
    NEW.data_retention_policy := '6m';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_household_default_retention ON public.households;
CREATE TRIGGER trg_household_default_retention
  BEFORE INSERT ON public.households
  FOR EACH ROW
  EXECUTE FUNCTION public.set_household_default_retention();

-- =============================================================================
-- 3. DATA RETENTION CLEANUP RPC (PRESERVES IMMUTABLE LEDGER & BALANCES)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_enforce_data_retention(
  p_household_id uuid,
  p_now timestamptz DEFAULT now()
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_policy text;
  v_interval interval;
  v_cutoff timestamptz;
  v_del_notif integer := 0;
  v_del_comments integer := 0;
  v_del_recon integer := 0;
  v_del_inv integer := 0;
  v_del_nw integer := 0;
  v_total integer := 0;
BEGIN
  IF v_uid IS NOT NULL AND NOT public.has_household_permission(p_household_id, 'manage_household') THEN
    RAISE EXCEPTION 'Unauthorized: manage_household permission required.';
  END IF;

  SELECT data_retention_policy INTO v_policy
  FROM public.households
  WHERE id = p_household_id;

  IF v_policy IS NULL OR v_policy = 'permanent' THEN
    RETURN jsonb_build_object(
      'skipped', true,
      'reason', 'permanent',
      'policy', COALESCE(v_policy, 'permanent'),
      'deleted_count', 0
    );
  END IF;

  v_interval := CASE v_policy
    WHEN '3m' THEN interval '3 months'
    WHEN '6m' THEN interval '6 months'
    WHEN '1y' THEN interval '1 year'
    WHEN '2y' THEN interval '2 years'
    WHEN '5y' THEN interval '5 years'
    ELSE NULL
  END;

  IF v_interval IS NULL THEN
    RETURN jsonb_build_object(
      'skipped', true,
      'reason', 'permanent',
      'policy', v_policy,
      'deleted_count', 0
    );
  END IF;

  v_cutoff := p_now - v_interval;

  -- Prune expired non-balance operational history (immutable ledger & balances untouched)
  DELETE FROM public.notifications
  WHERE household_id = p_household_id
    AND is_read = true
    AND created_at < v_cutoff;
  GET DIAGNOSTICS v_del_notif = ROW_COUNT;

  IF to_regclass('public.transaction_comments') IS NOT NULL THEN
    DELETE FROM public.transaction_comments
    WHERE household_id = p_household_id
      AND created_at < v_cutoff;
    GET DIAGNOSTICS v_del_comments = ROW_COUNT;
  END IF;

  IF to_regclass('public.reconciliation_records') IS NOT NULL THEN
    DELETE FROM public.reconciliation_records
    WHERE household_id = p_household_id
      AND created_at < v_cutoff;
    GET DIAGNOSTICS v_del_recon = ROW_COUNT;
  END IF;

  DELETE FROM public.household_invitations
  WHERE household_id = p_household_id
    AND (accepted_at IS NOT NULL OR expires_at < p_now)
    AND created_at < v_cutoff;
  GET DIAGNOSTICS v_del_inv = ROW_COUNT;

  IF to_regclass('public.net_worth_snapshots') IS NOT NULL THEN
    DELETE FROM public.net_worth_snapshots
    WHERE household_id = p_household_id
      AND snapshot_month < v_cutoff::date;
    GET DIAGNOSTICS v_del_nw = ROW_COUNT;
  END IF;

  v_total := v_del_notif + v_del_comments + v_del_recon + v_del_inv + v_del_nw;

  IF v_total > 0 AND v_uid IS NOT NULL THEN
    PERFORM public.write_audit_log(
      p_household_id,
      v_uid,
      'household.retention_cleanup',
      'household',
      p_household_id,
      jsonb_build_object(
        'policy', v_policy,
        'cutoff', v_cutoff,
        'deleted_count', v_total,
        'notifications', v_del_notif,
        'comments', v_del_comments,
        'reconciliations', v_del_recon,
        'invitations', v_del_inv,
        'net_worth_snapshots', v_del_nw
      )
    );
  END IF;

  RETURN jsonb_build_object(
    'skipped', false,
    'policy', v_policy,
    'cutoff', v_cutoff,
    'deleted_count', v_total,
    'breakdown', jsonb_build_object(
      'notifications', v_del_notif,
      'comments', v_del_comments,
      'reconciliations', v_del_recon,
      'invitations', v_del_inv,
      'net_worth_snapshots', v_del_nw
    )
  );
END;
$$;

-- =============================================================================
-- 4. GRANTS & POSTGREST SCHEMA RELOAD
-- =============================================================================

REVOKE ALL ON FUNCTION public.rpc_enforce_data_retention(uuid, timestamptz) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON FUNCTION public.rpc_enforce_data_retention(uuid, timestamptz) FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_enforce_data_retention(uuid, timestamptz) TO authenticated;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_enforce_data_retention(uuid, timestamptz) TO service_role;
  END IF;
END $$;

DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
