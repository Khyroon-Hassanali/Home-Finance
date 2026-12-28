-- HearthLedger Migration 0006: Supabase Hardening, Explicit Grants & Storage RLS
-- 1. Set explicit search_path = public on immutability trigger functions
-- 2. Revoke anon execution on functions in public; grant authenticated table access
-- 3. Add household-scoped Storage RLS policies (SELECT, INSERT, UPDATE) for receipts bucket

CREATE OR REPLACE FUNCTION public.prevent_ledger_tx_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Completed ledger transactions cannot be deleted. Use rpc_reverse_transaction instead.';
  END IF;

  -- Only allow marking a completed transaction as reversed when linking reversed_by_transaction_id
  IF OLD.status = 'completed'
     AND NEW.status = 'reversed'
     AND OLD.reversed_by_transaction_id IS NULL
     AND NEW.reversed_by_transaction_id IS NOT NULL
     AND NEW.amount = OLD.amount
     AND NEW.currency = OLD.currency
     AND NEW.tx_type = OLD.tx_type
     AND NEW.household_id = OLD.household_id
     AND NEW.occurred_at = OLD.occurred_at
     AND NEW.description = OLD.description
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Ledger transactions are immutable. Post a reversal or adjustment transaction instead.';
END;
$$;

CREATE OR REPLACE FUNCTION public.prevent_append_only_mutation()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only and cannot be modified or deleted.', TG_TABLE_NAME;
END;
$$;

-- Role permissions (guarded for bare PostgreSQL / PGlite compatibility)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM anon;
  END IF;

  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT USAGE ON SCHEMA public TO authenticated;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
  END IF;
END $$;

-- Re-assert internal ledger helpers remain restricted from PUBLIC and authenticated
REVOKE EXECUTE ON FUNCTION public.post_double_entry_tx(
  uuid, public.ledger_tx_type, text, numeric, text, uuid, uuid, jsonb,
  uuid, uuid, numeric, numeric, timestamptz, uuid, text, jsonb
) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.write_audit_log(uuid, uuid, text, text, uuid, jsonb) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.create_notification(uuid, uuid, text, text, text, text, text, uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.ensure_system_ledger_account(uuid, public.ledger_account_kind, text) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.ensure_custody_ledger_account(uuid, uuid, text) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE EXECUTE ON FUNCTION public.post_double_entry_tx(
      uuid, public.ledger_tx_type, text, numeric, text, uuid, uuid, jsonb,
      uuid, uuid, numeric, numeric, timestamptz, uuid, text, jsonb
    ) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.write_audit_log(uuid, uuid, text, text, uuid, jsonb) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.create_notification(uuid, uuid, text, text, text, text, text, uuid) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.ensure_system_ledger_account(uuid, public.ledger_account_kind, text) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.ensure_custody_ledger_account(uuid, uuid, text) FROM authenticated;
  END IF;
END $$;

-- Household-scoped Storage RLS policies for private 'receipts' bucket
-- Storage upsert requires SELECT + INSERT + UPDATE policies.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'storage' AND table_name = 'objects'
  ) THEN
    DROP POLICY IF EXISTS "receipts_household_select" ON storage.objects;
    CREATE POLICY "receipts_household_select" ON storage.objects
      FOR SELECT TO authenticated
      USING (
        bucket_id = 'receipts'
        AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
        AND public.is_household_member(((storage.foldername(name))[1])::uuid)
      );

    DROP POLICY IF EXISTS "receipts_household_insert" ON storage.objects;
    CREATE POLICY "receipts_household_insert" ON storage.objects
      FOR INSERT TO authenticated
      WITH CHECK (
        bucket_id = 'receipts'
        AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
        AND public.is_household_member(((storage.foldername(name))[1])::uuid)
      );

    DROP POLICY IF EXISTS "receipts_household_update" ON storage.objects;
    CREATE POLICY "receipts_household_update" ON storage.objects
      FOR UPDATE TO authenticated
      USING (
        bucket_id = 'receipts'
        AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
        AND public.is_household_member(((storage.foldername(name))[1])::uuid)
      )
      WITH CHECK (
        bucket_id = 'receipts'
        AND (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
        AND public.is_household_member(((storage.foldername(name))[1])::uuid)
      );
  END IF;
END $$;
