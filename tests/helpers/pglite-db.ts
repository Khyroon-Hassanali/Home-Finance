import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import path from "node:path";

const MIGRATION_FILES = [
  "0001_extensions_and_enums.sql",
  "0002_core_schema.sql",
  "0003_rls_and_immutability.sql",
  "0004_ledger_rpc_functions.sql",
  "0005_rpc_enhancements.sql",
  "0006_supabase_hardening_and_storage.sql",
  "0007_revoke_public_rpc_and_rls_initplan.sql",
  "0008_saas_subscriptions_and_themes.sql",
  "0009_founder_unlimited_plan.sql",
  "0010_founder_billing_ops.sql",
  "0011_household_modules_and_plans.sql",
  "0012_vellum_side_income_and_currencies.sql",
  "0013_per_household_licensing_and_custom_plans.sql",
  "0014_declared_cryptos_and_catalog.sql",
  "0015_statements_account_types_visibility_and_fees.sql",
  "0016_security_hardening_and_transparent_pricing.sql",
  "0017_invitation_preview_and_pending_list.sql",
  "0018_billing_invoices_and_grace_period.sql",
  "0019_comprehensive_workspace_upgrade.sql",
  "0020_allocations_icons_opening_and_names.sql",
  "0021_splits_bills_comments_tags.sql",
  "0022_debts_networth_rules_purchases.sql",
  "0023_referrals_and_bot.sql",
  "0024_bank_monthly_fees_and_role_nav.sql",
  "0025_payment_platforms_and_retention.sql",
  "0026_grant_assets_roles_invoices.sql",
  "0027_savings_opening_balance.sql",
  "0028_member_record_income_permission.sql",
  "0029_security_and_index_hardening.sql",
  "0030_live_notifications_and_reminder_sync.sql",
  "0031_notification_push_tracking.sql",
];

export interface TestDb {
  pg: PGlite;
  seedUser: (userId: string, fullName: string, email: string) => Promise<void>;
  asUser: <T>(userId: string, fn: (exec: PGlite) => Promise<T>) => Promise<T>;
  queryAsUser: <T = Record<string, unknown>>(
    userId: string,
    sql: string,
    params?: unknown[]
  ) => Promise<{ rows: T[] }>;
  close: () => Promise<void>;
}

/**
 * Boots an in-process PostgreSQL instance (PGlite) with a Supabase-compatible
 * `auth` schema and non-superuser `authenticated` role, then executes every
 * production SQL migration verbatim.
 */
export async function createTestDb(): Promise<TestDb> {
  const pg = new PGlite();

  await pg.exec(`
    CREATE SCHEMA IF NOT EXISTS auth;

    CREATE TABLE IF NOT EXISTS auth.users (
      id uuid PRIMARY KEY,
      email text UNIQUE,
      raw_user_meta_data jsonb DEFAULT '{}'::jsonb,
      created_at timestamptz DEFAULT now()
    );

    CREATE OR REPLACE FUNCTION auth.uid()
    RETURNS uuid
    LANGUAGE sql
    STABLE
    AS $$
      SELECT NULLIF(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;

    DO $$ BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
        CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE;
      END IF;
    END $$;

    GRANT USAGE ON SCHEMA public TO authenticated;
    GRANT USAGE ON SCHEMA auth TO authenticated;
    GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
  `);

  // Provide gen_random_bytes fallback ONLY when pgcrypto isn't present in PGlite (must run before 0002)
  await pg.exec(`
    DO $$ BEGIN
      PERFORM gen_random_bytes(4);
    EXCEPTION WHEN undefined_function THEN
      CREATE OR REPLACE FUNCTION public.gen_random_bytes(len integer)
      RETURNS bytea LANGUAGE sql AS $fn$
        SELECT decode(repeat(md5(random()::text || clock_timestamp()::text), ceil(len::float / 16)::int), 'hex');
      $fn$;
    END $$;
  `);

  const migrationsDir = path.resolve(process.cwd(), "supabase/migrations");
  for (const file of MIGRATION_FILES) {
    const sql = readFileSync(path.join(migrationsDir, file), "utf8");
    // Strip pgcrypto extension line ONLY if PGlite lacks pgcrypto C extension;
    // try verbatim first, fallback only for CREATE EXTENSION line.
    try {
      await pg.exec(sql);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (file === "0001_extensions_and_enums.sql" && message.includes("pgcrypto")) {
        await pg.exec(sql.replace("CREATE EXTENSION IF NOT EXISTS pgcrypto;", "-- pgcrypto skipped in PGlite"));
      } else {
        throw new Error(`Migration ${file} failed: ${message}`);
      }
    }
  }

  await pg.exec(`
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO authenticated;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO authenticated;
    -- Keep internal posting helpers restricted even in test role
    REVOKE EXECUTE ON FUNCTION public.post_double_entry_tx(
      uuid, public.ledger_tx_type, text, numeric, text, uuid, uuid, jsonb,
      uuid, uuid, numeric, numeric, timestamptz, uuid, text, jsonb
    ) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.write_audit_log(uuid, uuid, text, text, uuid, jsonb) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.create_notification(uuid, uuid, text, text, text, text, text, uuid) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.ensure_system_ledger_account(uuid, public.ledger_account_kind, text) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.ensure_custody_ledger_account(uuid, uuid, text) FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.set_household_default_retention() FROM authenticated;
    REVOKE EXECUTE ON FUNCTION public.notify_on_ledger_transaction() FROM authenticated;
    REVOKE TRUNCATE, REFERENCES, TRIGGER ON ALL TABLES IN SCHEMA public FROM authenticated;
    REVOKE INSERT, UPDATE, DELETE ON public.ledger_transactions, public.ledger_entries, public.audit_logs FROM authenticated;
  `);

  const seedUser = async (userId: string, fullName: string, email: string) => {
    await pg.query(
      `INSERT INTO auth.users (id, email, raw_user_meta_data)
       VALUES ($1, $2, $3::jsonb) ON CONFLICT (id) DO NOTHING`,
      [userId, email, JSON.stringify({ full_name: fullName })]
    );
    await pg.query(
      `INSERT INTO public.profiles (id, full_name, email)
       VALUES ($1, $2, $3) ON CONFLICT (id) DO NOTHING`,
      [userId, fullName, email]
    );
  };

  const queryAsUser = async <T = Record<string, unknown>>(
    userId: string,
    sql: string,
    params: unknown[] = []
  ): Promise<{ rows: T[] }> => {
    await pg.exec("BEGIN");
    try {
      await pg.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
      await pg.exec("SET LOCAL ROLE authenticated");
      const result = await pg.query<T>(sql, params);
      await pg.exec("COMMIT");
      return { rows: result.rows };
    } catch (err) {
      await pg.exec("ROLLBACK");
      throw err;
    }
  };

  const asUser = async <T>(userId: string, fn: (exec: PGlite) => Promise<T>): Promise<T> => {
    await pg.exec("BEGIN");
    try {
      await pg.query(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [userId]);
      await pg.exec("SET LOCAL ROLE authenticated");
      const result = await fn(pg);
      await pg.exec("COMMIT");
      return result;
    } catch (err) {
      await pg.exec("ROLLBACK");
      throw err;
    }
  };

  return {
    pg,
    seedUser,
    asUser,
    queryAsUser,
    close: () => pg.close(),
  };
}
