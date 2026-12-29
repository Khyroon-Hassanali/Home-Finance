-- Vellum Migration 0026: Grant missing table-level privileges to authenticated role
-- Migrations 0018 & 0019 created billing_invoices, household_custom_roles, and household_assets
-- with full RLS policies enabled, but omitted explicit PostgreSQL table GRANTs to `authenticated`,
-- causing "permission denied for table household_assets" on /savings.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON public.household_assets FROM anon;
    REVOKE ALL ON public.household_custom_roles FROM anon;
    REVOKE ALL ON public.billing_invoices FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.household_assets TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON public.household_custom_roles TO authenticated;
    GRANT SELECT ON public.billing_invoices TO authenticated;
  END IF;
END $$;

DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
