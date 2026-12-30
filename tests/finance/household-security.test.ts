import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";

const OWNER_A = "aaaa1111-1111-4111-8111-111111111111";
const APPROVER_A = "aaaa2222-2222-4222-8222-222222222222";
const VIEWER_A = "aaaa3333-3333-4333-8333-333333333333";
const OWNER_B = "bbbb1111-1111-4111-8111-111111111111";

describe("Scenario 10: Household Isolation, Permissions & Non-Bypassable Approvals", () => {
  let db: TestDb;
  let hhA: string;
  let hhB: string;

  beforeEach(async () => {
    db = await createTestDb();
    await db.seedUser(OWNER_A, "Owner A", "ownera@example.com");
    await db.seedUser(APPROVER_A, "Approver A", "approvera@example.com");
    await db.seedUser(VIEWER_A, "Viewer A", "viewera@example.com");
    await db.seedUser(OWNER_B, "Owner B", "ownerb@example.com");

    hhA = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_create_household('Household Alpha', 'TZS', 1, 25) AS id`
      )
    ).rows[0]!.id;

    hhB = (
      await db.queryAsUser<{ id: string }>(
        OWNER_B,
        `SELECT public.rpc_create_household('Household Beta', 'USD', 1, 25) AS id`
      )
    ).rows[0]!.id;

    await db.pg.query(
      `INSERT INTO public.household_members (household_id, user_id, role, status) VALUES
       ($1, $2, 'approver', 'active'),
       ($1, $3, 'viewer', 'active')`,
      [hhA, APPROVER_A, VIEWER_A]
    );
  });

  afterEach(async () => {
    await db.close();
  });

  it("blocks cross-household reads and writes via PostgreSQL RLS", async () => {
    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_create_financial_account($1, 'Alpha Secret Bank', 'bank', 'TZS', 9000000, NULL, NULL, 'alpha_bank')`,
      [hhA]
    );

    // Owner B queries financial_accounts — must see ZERO rows from Household Alpha
    const seenByB = await db.queryAsUser<{ household_id: string; name: string }>(
      OWNER_B,
      `SELECT household_id, name FROM public.financial_accounts`
    );
    expect(seenByB.rows.every((r) => r.household_id === hhB)).toBe(true);
    expect(seenByB.rows.some((r) => r.name === "Alpha Secret Bank")).toBe(false);

    // Owner B cannot mutate Household Alpha via RPC
    await expect(
      db.queryAsUser(
        OWNER_B,
        `SELECT public.rpc_create_financial_account($1, 'Intruder Bank', 'bank', 'TZS', 0, NULL, NULL, 'hack_1')`,
        [hhA]
      )
    ).rejects.toThrow(/Unauthorized/i);

    // Viewer A cannot create accounts
    await expect(
      db.queryAsUser(
        VIEWER_A,
        `SELECT public.rpc_create_financial_account($1, 'Viewer Bank', 'bank', 'TZS', 0, NULL, NULL, 'view_1')`,
        [hhA]
      )
    ).rejects.toThrow(/Unauthorized/i);
  });

  it("prevents owners from bypassing self-approval and dual-approval on shared savings", async () => {
    const bankId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_create_financial_account($1, 'Alpha Bank', 'bank', 'TZS', 1000000, NULL, NULL, 'bank_sav') AS id`,
        [hhA]
      )
    ).rows[0]!.id;

    const bankLedger = (
      await db.pg.query<{ ledger_account_id: string }>(
        `SELECT ledger_account_id FROM public.financial_accounts WHERE id = $1`,
        [bankId]
      )
    ).rows[0]!.ledger_account_id;

    const savingsId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_create_savings_account($1, 'Emergency Fund', 'TZS', 'emergency', 5000000, NULL, 'Shared emergency', true, 2) AS id`,
        [hhA]
      )
    ).rows[0]!.id;

    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_contribute_savings($1, $2, $3, 500000, 'Initial deposit', 'sav_dep_1')`,
      [hhA, savingsId, bankLedger]
    );

    // Owner requests withdrawal
    const reqId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_request_savings_withdrawal($1, $2, $3, 200000, 'Car repair') AS id`,
        [hhA, savingsId, bankLedger]
      )
    ).rows[0]!.id;

    // Owner CANNOT approve own withdrawal
    await expect(
      db.queryAsUser(
        OWNER_A,
        `SELECT public.rpc_decide_savings_withdrawal($1, $2, 'approved', 'Self approving')`,
        [hhA, reqId]
      )
    ).rejects.toThrow(/cannot approve/i);

    // Execution BEFORE approval MUST fail
    await expect(
      db.queryAsUser(
        OWNER_A,
        `SELECT public.rpc_execute_savings_withdrawal($1, $2, 'exec_early')`,
        [hhA, reqId]
      )
    ).rejects.toThrow(/fully approved/i);

    // First valid approval (by Approver A) still leaves status pending_approval (needs 2!)
    const status1 = (
      await db.queryAsUser<{ status: string }>(
        APPROVER_A,
        `SELECT public.rpc_decide_savings_withdrawal($1, $2, 'approved', 'Looks valid') AS status`,
        [hhA, reqId]
      )
    ).rows[0]!.status;
    expect(status1).toBe("pending_approval");

    // Savings balance MUST remain untouched at 500,000 while pending
    const savBal = await db.pg.query<{ cached_balance: string }>(
      `SELECT la.cached_balance FROM public.savings_accounts s JOIN public.ledger_accounts la ON la.id = s.ledger_account_id WHERE s.id = $1`,
      [savingsId]
    );
    expect(Number(savBal.rows[0]!.cached_balance)).toBe(500000);
  });

  it("revokes TRUNCATE, direct append-only writes, and trigger execution from authenticated", async () => {
    const privs = await db.pg.query<{
      can_truncate_tx: boolean;
      can_truncate_hh: boolean;
      can_insert_tx: boolean;
      can_delete_tx: boolean;
      can_insert_entries: boolean;
      can_delete_audit: boolean;
      can_exec_retention_trigger: boolean;
    }>(`
      SELECT
        has_table_privilege('authenticated', 'public.ledger_transactions', 'TRUNCATE') AS can_truncate_tx,
        has_table_privilege('authenticated', 'public.households', 'TRUNCATE') AS can_truncate_hh,
        has_table_privilege('authenticated', 'public.ledger_transactions', 'INSERT') AS can_insert_tx,
        has_table_privilege('authenticated', 'public.ledger_transactions', 'DELETE') AS can_delete_tx,
        has_table_privilege('authenticated', 'public.ledger_entries', 'INSERT') AS can_insert_entries,
        has_table_privilege('authenticated', 'public.audit_logs', 'DELETE') AS can_delete_audit,
        has_function_privilege('authenticated', 'public.set_household_default_retention()', 'EXECUTE') AS can_exec_retention_trigger
    `);

    expect(privs.rows[0]).toEqual({
      can_truncate_tx: false,
      can_truncate_hh: false,
      can_insert_tx: false,
      can_delete_tx: false,
      can_insert_entries: false,
      can_delete_audit: false,
      can_exec_retention_trigger: false,
    });
  });
});
