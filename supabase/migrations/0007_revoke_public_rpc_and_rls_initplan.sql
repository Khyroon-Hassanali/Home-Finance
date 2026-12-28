-- HearthLedger Migration 0007: Eliminate anon RPC exposure & optimize auth.uid() RLS initplans
-- 1. Revoke EXECUTE on all public functions from PUBLIC and anon (inheritance fix),
--    then grant EXECUTE exclusively to authenticated for public RPCs & RLS helpers.
--    Internal double-entry helpers remain strictly uncallable by clients.
-- 2. Wrap auth.uid() as (select auth.uid()) in RLS policies to eliminate per-row re-evaluation.

-- 1. Close PUBLIC/anon execute inheritance on every function in public schema
DO $$
DECLARE
  v_fn record;
BEGIN
  FOR v_fn IN
    SELECT p.oid::regprocedure AS sig, p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (
        p.proname LIKE 'rpc\_%'
        OR p.proname IN (
          'is_household_member',
          'get_household_role',
          'has_household_permission',
          'post_double_entry_tx',
          'write_audit_log',
          'create_notification',
          'ensure_system_ledger_account',
          'ensure_custody_ledger_account'
        )
      )
  LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC', v_fn.sig);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM anon', v_fn.sig);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      IF v_fn.proname LIKE 'rpc\_%'
         OR v_fn.proname IN ('is_household_member', 'get_household_role', 'has_household_permission')
      THEN
        EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', v_fn.sig);
      ELSE
        EXECUTE format('REVOKE EXECUTE ON FUNCTION %s FROM authenticated', v_fn.sig);
      END IF;
    END IF;
  END LOOP;
END $$;

-- 2. Optimize RLS policies with (select auth.uid()) initplan caching
DROP POLICY IF EXISTS profiles_select ON public.profiles;
CREATE POLICY profiles_select ON public.profiles FOR SELECT TO authenticated USING (
  id = (select auth.uid())
  OR EXISTS (
    SELECT 1 FROM public.household_members m1
    JOIN public.household_members m2 ON m1.household_id = m2.household_id
    WHERE m1.user_id = (select auth.uid()) AND m1.status = 'active'
      AND m2.user_id = profiles.id AND m2.status = 'active'
  )
);

DROP POLICY IF EXISTS profiles_insert_self ON public.profiles;
CREATE POLICY profiles_insert_self ON public.profiles FOR INSERT TO authenticated
  WITH CHECK (id = (select auth.uid()));

DROP POLICY IF EXISTS profiles_update_self ON public.profiles;
CREATE POLICY profiles_update_self ON public.profiles FOR UPDATE TO authenticated
  USING (id = (select auth.uid())) WITH CHECK (id = (select auth.uid()));

DROP POLICY IF EXISTS user_settings_all_self ON public.user_settings;
CREATE POLICY user_settings_all_self ON public.user_settings FOR ALL TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS household_members_select ON public.household_members;
CREATE POLICY household_members_select ON public.household_members FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR public.is_household_member(household_id));

DROP POLICY IF EXISTS notifications_select_self ON public.notifications;
CREATE POLICY notifications_select_self ON public.notifications FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()));

DROP POLICY IF EXISTS notifications_update_self ON public.notifications;
CREATE POLICY notifications_update_self ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));

DROP POLICY IF EXISTS notif_prefs_self ON public.notification_preferences;
CREATE POLICY notif_prefs_self ON public.notification_preferences FOR ALL TO authenticated
  USING (user_id = (select auth.uid()) AND public.is_household_member(household_id))
  WITH CHECK (user_id = (select auth.uid()) AND public.is_household_member(household_id));
