-- 0019_comprehensive_workspace_upgrade.sql
-- 1. Backfill profiles & add FK household_members.user_id -> profiles.id (fixes Household Users showing 0)
-- 2. Add profiles.date_of_birth + last_birthday_email_year + avatars storage bucket
-- 3. Add notification_preferences.enabled_categories (per-category toggles)
-- 4. Add household_custom_roles + household_members.custom_role_id/display_label + rpc_manage_household_member
-- 5. Add households.declared_assets + household_assets table (with RLS)
-- 6. Add rpc_update_envelope_schedule + rpc_manage_payment_cycle (fix rent/due-date mistakes easily)
-- 7. Add user_settings.sidebar_config (customizable/reorderable/collapsible sidebar)

-- ============================================================
-- 1. Profiles backfill + household_members -> profiles FK
-- ============================================================
INSERT INTO public.profiles (id, full_name, email)
SELECT
  u.id,
  COALESCE(
    NULLIF(btrim(u.raw_user_meta_data->>'full_name'), ''),
    NULLIF(btrim(u.raw_user_meta_data->>'name'), ''),
    NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
    'Household Member'
  ),
  lower(btrim(u.email))
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

UPDATE public.profiles p
SET email = lower(btrim(u.email)),
    updated_at = now()
FROM auth.users u
WHERE u.id = p.id
  AND u.email IS NOT NULL
  AND (p.email IS NULL OR btrim(p.email) = '');

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'household_members_user_id_profiles_fkey'
  ) THEN
    ALTER TABLE public.household_members
      ADD CONSTRAINT household_members_user_id_profiles_fkey
      FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE CASCADE;
  END IF;
END $$;

-- Update rpc_accept_invitation so email is always saved into profiles
CREATE OR REPLACE FUNCTION public.rpc_accept_invitation(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
  v_user_name text;
  v_inv record;
  v_admin record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT
    lower(btrim(u.email)),
    COALESCE(
      NULLIF(btrim(u.raw_user_meta_data->>'full_name'), ''),
      NULLIF(btrim(u.raw_user_meta_data->>'name'), ''),
      NULLIF(split_part(COALESCE(u.email, ''), '@', 1), ''),
      'Household Member'
    )
  INTO v_user_email, v_user_name
  FROM auth.users u
  WHERE u.id = v_uid;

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

  INSERT INTO public.profiles (id, full_name, email)
  VALUES (v_uid, v_user_name, v_user_email)
  ON CONFLICT (id) DO UPDATE
  SET email = COALESCE(NULLIF(public.profiles.email, ''), EXCLUDED.email),
      full_name = COALESCE(NULLIF(public.profiles.full_name, ''), EXCLUDED.full_name),
      updated_at = now();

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

-- ============================================================
-- 2. Profiles Date of Birth + Birthday tracking + Avatars bucket
-- ============================================================
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS date_of_birth date,
  ADD COLUMN IF NOT EXISTS last_birthday_email_year integer;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'buckets'
  ) THEN
    INSERT INTO storage.buckets (id, name, public)
    VALUES ('avatars', 'avatars', true)
    ON CONFLICT (id) DO NOTHING;

    DROP POLICY IF EXISTS avatars_public_select ON storage.objects;
    CREATE POLICY avatars_public_select
      ON storage.objects FOR SELECT
      USING (bucket_id = 'avatars');

    DROP POLICY IF EXISTS avatars_owner_insert ON storage.objects;
    CREATE POLICY avatars_owner_insert
      ON storage.objects FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'avatars'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
      );

    DROP POLICY IF EXISTS avatars_owner_update ON storage.objects;
    CREATE POLICY avatars_owner_update
      ON storage.objects FOR UPDATE TO authenticated
      USING (
        bucket_id = 'avatars'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
      )
      WITH CHECK (
        bucket_id = 'avatars'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
      );

    DROP POLICY IF EXISTS avatars_owner_delete ON storage.objects;
    CREATE POLICY avatars_owner_delete
      ON storage.objects FOR DELETE TO authenticated
      USING (
        bucket_id = 'avatars'
        AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
      );
  END IF;
END $$;

-- ============================================================
-- 3. Notification preferences per-category toggles
-- ============================================================
ALTER TABLE public.notification_preferences
  ADD COLUMN IF NOT EXISTS enabled_categories jsonb NOT NULL DEFAULT '{
    "budget_allocation": true,
    "salary_reminder": true,
    "expense_reminder": true,
    "cash_reconciliation": true,
    "cash_custody": true,
    "reimbursement": true,
    "money_request": true,
    "savings_approval": true,
    "upcoming_payment": true,
    "underfunded_envelope": true,
    "subscription": true,
    "security": true
  }'::jsonb;

-- ============================================================
-- 4. Custom Household Roles & Member Management RPC
-- ============================================================
CREATE TABLE IF NOT EXISTS public.household_custom_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  base_role public.household_role NOT NULL DEFAULT 'member',
  feature_permissions jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (household_id, name)
);

CREATE INDEX IF NOT EXISTS idx_custom_roles_household
  ON public.household_custom_roles(household_id);

ALTER TABLE public.household_custom_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS custom_roles_select ON public.household_custom_roles;
CREATE POLICY custom_roles_select
  ON public.household_custom_roles FOR SELECT TO authenticated
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS custom_roles_insert ON public.household_custom_roles;
CREATE POLICY custom_roles_insert
  ON public.household_custom_roles FOR INSERT TO authenticated
  WITH CHECK (public.has_household_permission(household_id, 'manage_members'));

DROP POLICY IF EXISTS custom_roles_update ON public.household_custom_roles;
CREATE POLICY custom_roles_update
  ON public.household_custom_roles FOR UPDATE TO authenticated
  USING (public.has_household_permission(household_id, 'manage_members'))
  WITH CHECK (public.has_household_permission(household_id, 'manage_members'));

DROP POLICY IF EXISTS custom_roles_delete ON public.household_custom_roles;
CREATE POLICY custom_roles_delete
  ON public.household_custom_roles FOR DELETE TO authenticated
  USING (public.has_household_permission(household_id, 'manage_members'));

ALTER TABLE public.household_members
  ADD COLUMN IF NOT EXISTS custom_role_id uuid REFERENCES public.household_custom_roles(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS display_label text;

CREATE OR REPLACE FUNCTION public.rpc_manage_household_member(
  p_household_id uuid,
  p_member_id uuid,
  p_action text,
  p_role public.household_role DEFAULT NULL,
  p_custom_role_id uuid DEFAULT NULL,
  p_display_label text DEFAULT NULL,
  p_permissions jsonb DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_target record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT public.has_household_permission(p_household_id, 'manage_members') THEN
    RAISE EXCEPTION 'You do not have permission to manage household members.';
  END IF;

  SELECT * INTO v_target
  FROM public.household_members
  WHERE id = p_member_id
    AND household_id = p_household_id
  FOR UPDATE;

  IF v_target.id IS NULL THEN
    RAISE EXCEPTION 'Household member not found.';
  END IF;

  IF p_action IN ('block', 'delete') THEN
    IF v_target.user_id = v_uid THEN
      RAISE EXCEPTION 'You cannot block or remove your own membership.';
    END IF;
    IF v_target.is_super_admin IS TRUE THEN
      RAISE EXCEPTION 'The Household Super Admin cannot be blocked or removed.';
    END IF;
  END IF;

  IF p_action = 'update' THEN
    IF v_target.is_super_admin IS TRUE AND v_target.user_id <> v_uid THEN
      RAISE EXCEPTION 'Only the Super Admin can modify their own membership.';
    END IF;

    IF v_target.is_super_admin IS TRUE THEN
      UPDATE public.household_members
      SET display_label = NULLIF(btrim(p_display_label), ''),
          updated_at = now()
      WHERE id = v_target.id;
    ELSE
      UPDATE public.household_members
      SET role = COALESCE(p_role, role),
          custom_role_id = p_custom_role_id,
          display_label = NULLIF(btrim(p_display_label), ''),
          permissions = COALESCE(p_permissions, permissions),
          updated_at = now()
      WHERE id = v_target.id;
    END IF;

    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'household.member_updated',
      'household_member', v_target.id,
      jsonb_build_object('role', COALESCE(p_role, v_target.role), 'custom_role_id', p_custom_role_id)
    );
  ELSIF p_action = 'block' THEN
    UPDATE public.household_members
    SET status = 'suspended', updated_at = now()
    WHERE id = v_target.id;

    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'household.member_blocked',
      'household_member', v_target.id,
      jsonb_build_object('target_user_id', v_target.user_id)
    );
  ELSIF p_action = 'unblock' THEN
    UPDATE public.household_members
    SET status = 'active', updated_at = now()
    WHERE id = v_target.id;

    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'household.member_unblocked',
      'household_member', v_target.id,
      jsonb_build_object('target_user_id', v_target.user_id)
    );
  ELSIF p_action = 'delete' THEN
    DELETE FROM public.household_members WHERE id = v_target.id;

    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'household.member_removed',
      'household_member', v_target.id,
      jsonb_build_object('target_user_id', v_target.user_id)
    );
  ELSE
    RAISE EXCEPTION 'Invalid member action: %', p_action;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_manage_household_member(uuid, uuid, text, public.household_role, uuid, text, jsonb) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_manage_household_member(uuid, uuid, text, public.household_role, uuid, text, jsonb) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_manage_household_member(uuid, uuid, text, public.household_role, uuid, text, jsonb) TO authenticated;
  END IF;
END $$;

-- ============================================================
-- 5. Declared Assets & Household Asset Holdings
-- ============================================================
ALTER TABLE public.households
  ADD COLUMN IF NOT EXISTS declared_assets text[] NOT NULL DEFAULT ARRAY['GOLD','SILVER','LAND','REAL_ESTATE']::text[];

CREATE TABLE IF NOT EXISTS public.household_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
  asset_code text NOT NULL,
  name text NOT NULL,
  quantity numeric(20, 6) NOT NULL DEFAULT 1 CHECK (quantity >= 0),
  unit text NOT NULL DEFAULT 'units',
  purchase_price_total numeric(20, 4) NOT NULL DEFAULT 0 CHECK (purchase_price_total >= 0),
  current_unit_price numeric(20, 6) NOT NULL DEFAULT 0 CHECK (current_unit_price >= 0),
  valuation_currency text NOT NULL DEFAULT 'USD',
  use_live_price boolean NOT NULL DEFAULT false,
  notes text,
  acquired_at date,
  created_by uuid REFERENCES auth.users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_household_assets_hh
  ON public.household_assets(household_id, asset_code);

ALTER TABLE public.household_assets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS household_assets_select ON public.household_assets;
CREATE POLICY household_assets_select
  ON public.household_assets FOR SELECT TO authenticated
  USING (public.is_household_member(household_id));

DROP POLICY IF EXISTS household_assets_insert ON public.household_assets;
CREATE POLICY household_assets_insert
  ON public.household_assets FOR INSERT TO authenticated
  WITH CHECK (
    public.has_household_permission(household_id, 'manage_savings')
    OR public.has_household_permission(household_id, 'manage_accounts')
  );

DROP POLICY IF EXISTS household_assets_update ON public.household_assets;
CREATE POLICY household_assets_update
  ON public.household_assets FOR UPDATE TO authenticated
  USING (
    public.has_household_permission(household_id, 'manage_savings')
    OR public.has_household_permission(household_id, 'manage_accounts')
  )
  WITH CHECK (
    public.has_household_permission(household_id, 'manage_savings')
    OR public.has_household_permission(household_id, 'manage_accounts')
  );

DROP POLICY IF EXISTS household_assets_delete ON public.household_assets;
CREATE POLICY household_assets_delete
  ON public.household_assets FOR DELETE TO authenticated
  USING (
    public.has_household_permission(household_id, 'manage_savings')
    OR public.has_household_permission(household_id, 'manage_accounts')
  );

-- ============================================================
-- 6. Envelope Schedule & Payment Cycle Fixing RPCs
-- ============================================================
CREATE OR REPLACE FUNCTION public.rpc_update_envelope_schedule(
  p_household_id uuid,
  p_envelope_id uuid,
  p_enabled boolean,
  p_target_payment_amount numeric DEFAULT NULL,
  p_payment_interval public.payment_interval DEFAULT NULL,
  p_custom_interval_months integer DEFAULT NULL,
  p_first_payment_date date DEFAULT NULL,
  p_next_payment_date date DEFAULT NULL,
  p_funding_start_date date DEFAULT NULL,
  p_monthly_contribution numeric DEFAULT NULL,
  p_clear_overdue_cycles boolean DEFAULT true
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_env record;
  v_sched_id uuid;
  v_due date;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT public.has_household_permission(p_household_id, 'manage_envelopes') THEN
    RAISE EXCEPTION 'You do not have permission to edit envelope schedules.';
  END IF;

  SELECT * INTO v_env
  FROM public.envelopes
  WHERE id = p_envelope_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_env.id IS NULL THEN
    RAISE EXCEPTION 'Envelope not found.';
  END IF;

  IF NOT p_enabled THEN
    UPDATE public.envelopes
    SET scheduled_funding_enabled = false, updated_at = now()
    WHERE id = p_envelope_id;

    DELETE FROM public.scheduled_payment_cycles
    WHERE envelope_id = p_envelope_id AND status <> 'completed';

    DELETE FROM public.envelope_funding_schedules
    WHERE envelope_id = p_envelope_id;

    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'envelope.schedule_disabled',
      'envelope', p_envelope_id, '{}'::jsonb
    );
    RETURN;
  END IF;

  v_due := COALESCE(p_next_payment_date, p_first_payment_date, current_date + interval '1 month');

  UPDATE public.envelopes
  SET scheduled_funding_enabled = true, updated_at = now()
  WHERE id = p_envelope_id;

  SELECT id INTO v_sched_id
  FROM public.envelope_funding_schedules
  WHERE envelope_id = p_envelope_id
  LIMIT 1;

  IF v_sched_id IS NOT NULL THEN
    UPDATE public.envelope_funding_schedules
    SET target_payment_amount = COALESCE(p_target_payment_amount, target_payment_amount),
        payment_interval = COALESCE(p_payment_interval, payment_interval),
        custom_interval_months = p_custom_interval_months,
        first_payment_date = COALESCE(p_first_payment_date, first_payment_date),
        next_payment_date = v_due,
        funding_start_date = COALESCE(p_funding_start_date, funding_start_date),
        monthly_contribution = COALESCE(p_monthly_contribution, monthly_contribution),
        updated_at = now()
    WHERE id = v_sched_id;
  ELSE
    INSERT INTO public.envelope_funding_schedules (
      household_id, envelope_id, target_payment_amount, payment_interval,
      custom_interval_months, first_payment_date, next_payment_date,
      funding_start_date, monthly_contribution
    ) VALUES (
      p_household_id,
      p_envelope_id,
      COALESCE(p_target_payment_amount, 0),
      COALESCE(p_payment_interval, 'monthly'),
      p_custom_interval_months,
      COALESCE(p_first_payment_date, v_due),
      v_due,
      COALESCE(p_funding_start_date, current_date),
      COALESCE(p_monthly_contribution, 0)
    ) RETURNING id INTO v_sched_id;
  END IF;

  IF p_clear_overdue_cycles THEN
    DELETE FROM public.scheduled_payment_cycles
    WHERE envelope_id = p_envelope_id AND status <> 'completed';

    INSERT INTO public.scheduled_payment_cycles (
      household_id, envelope_id, schedule_id, due_date, target_amount, currency, status
    ) VALUES (
      p_household_id,
      p_envelope_id,
      v_sched_id,
      v_due,
      COALESCE(p_target_payment_amount, 0),
      v_env.currency,
      CASE WHEN v_due < current_date THEN 'overdue' ELSE 'upcoming' END
    );
  END IF;

  PERFORM public.write_audit_log(
    p_household_id, v_uid, 'envelope.schedule_updated',
    'envelope', p_envelope_id,
    jsonb_build_object('next_payment_date', v_due, 'target_payment_amount', p_target_payment_amount)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_manage_payment_cycle(
  p_household_id uuid,
  p_cycle_id uuid,
  p_action text,
  p_new_due_date date DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_cycle record;
  v_sched record;
  v_next_due date;
  v_step interval;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  IF NOT public.has_household_permission(p_household_id, 'manage_envelopes') THEN
    RAISE EXCEPTION 'You do not have permission to manage payment cycles.';
  END IF;

  SELECT * INTO v_cycle
  FROM public.scheduled_payment_cycles
  WHERE id = p_cycle_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_cycle.id IS NULL THEN
    RAISE EXCEPTION 'Payment cycle not found.';
  END IF;

  IF p_action = 'mark_paid_already' THEN
    UPDATE public.scheduled_payment_cycles
    SET status = 'completed', paid_at = now()
    WHERE id = v_cycle.id;

    SELECT * INTO v_sched
    FROM public.envelope_funding_schedules
    WHERE id = v_cycle.schedule_id;

    IF v_sched.id IS NOT NULL THEN
      v_step := CASE v_sched.payment_interval
        WHEN 'monthly' THEN interval '1 month'
        WHEN 'quarterly' THEN interval '3 months'
        WHEN 'semiannual' THEN interval '6 months'
        WHEN 'yearly' THEN interval '1 year'
        WHEN 'custom' THEN make_interval(months => GREATEST(COALESCE(v_sched.custom_interval_months, 1), 1))
        ELSE interval '1 month'
      END;
      v_next_due := (v_cycle.due_date + v_step)::date;

      UPDATE public.envelope_funding_schedules
      SET next_payment_date = v_next_due, updated_at = now()
      WHERE id = v_sched.id;

      IF NOT EXISTS (
        SELECT 1 FROM public.scheduled_payment_cycles
        WHERE envelope_id = v_cycle.envelope_id
          AND status <> 'completed'
          AND due_date = v_next_due
      ) THEN
        INSERT INTO public.scheduled_payment_cycles (
          household_id, envelope_id, schedule_id, due_date, target_amount, currency, status
        ) VALUES (
          p_household_id, v_cycle.envelope_id, v_sched.id, v_next_due, v_cycle.target_amount, v_cycle.currency,
          CASE WHEN v_next_due < current_date THEN 'overdue' ELSE 'upcoming' END
        );
      END IF;
    END IF;

    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'envelope.cycle_marked_paid',
      'scheduled_payment_cycle', v_cycle.id,
      jsonb_build_object('due_date', v_cycle.due_date, 'next_due_date', v_next_due)
    );
  ELSIF p_action = 'reschedule' THEN
    IF p_new_due_date IS NULL THEN
      RAISE EXCEPTION 'Provide a new due date to reschedule.';
    END IF;

    UPDATE public.scheduled_payment_cycles
    SET due_date = p_new_due_date,
        status = CASE WHEN p_new_due_date < current_date THEN 'overdue' ELSE 'upcoming' END
    WHERE id = v_cycle.id;

    UPDATE public.envelope_funding_schedules
    SET next_payment_date = p_new_due_date, updated_at = now()
    WHERE id = v_cycle.schedule_id;

    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'envelope.cycle_rescheduled',
      'scheduled_payment_cycle', v_cycle.id,
      jsonb_build_object('old_due_date', v_cycle.due_date, 'new_due_date', p_new_due_date)
    );
  ELSIF p_action = 'delete' THEN
    IF v_cycle.status = 'completed' THEN
      RAISE EXCEPTION 'Completed payment cycles cannot be deleted.';
    END IF;
    DELETE FROM public.scheduled_payment_cycles WHERE id = v_cycle.id;

    PERFORM public.write_audit_log(
      p_household_id, v_uid, 'envelope.cycle_deleted',
      'scheduled_payment_cycle', v_cycle.id,
      jsonb_build_object('due_date', v_cycle.due_date)
    );
  ELSE
    RAISE EXCEPTION 'Invalid payment cycle action: %', p_action;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_update_envelope_schedule(uuid, uuid, boolean, numeric, public.payment_interval, integer, date, date, date, numeric, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.rpc_manage_payment_cycle(uuid, uuid, text, date) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_update_envelope_schedule(uuid, uuid, boolean, numeric, public.payment_interval, integer, date, date, date, numeric, boolean) FROM anon;
    REVOKE EXECUTE ON FUNCTION public.rpc_manage_payment_cycle(uuid, uuid, text, date) FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_update_envelope_schedule(uuid, uuid, boolean, numeric, public.payment_interval, integer, date, date, date, numeric, boolean) TO authenticated;
    GRANT EXECUTE ON FUNCTION public.rpc_manage_payment_cycle(uuid, uuid, text, date) TO authenticated;
  END IF;
END $$;

-- ============================================================
-- 7. Customizable Sidebar Configuration
-- ============================================================
ALTER TABLE public.user_settings
  ADD COLUMN IF NOT EXISTS sidebar_config jsonb NOT NULL DEFAULT '{"order":[],"hidden":[],"collapsed":false}'::jsonb;
