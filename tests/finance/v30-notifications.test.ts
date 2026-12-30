import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";

const OWNER = "11111111-1111-4111-8111-111111111101";
const MEMBER = "22222222-2222-4222-8222-222222222202";

describe("Live notifications, ledger activity alerts & reminder sync", () => {
  let db: TestDb;
  let hhId: string;
  let bankId: string;
  let poolLedgerId: string;
  let envId: string;

  beforeEach(async () => {
    db = await createTestDb();
    await db.seedUser(OWNER, "Hassanali", "owner@example.com");
    await db.seedUser(MEMBER, "Khyroon", "member@example.com");

    hhId = (
      await db.queryAsUser<{ id: string }>(
        OWNER,
        `SELECT public.rpc_create_household('Test Family', 'TZS', 1, 25) AS id`
      )
    ).rows[0]!.id;

    await db.pg.query(
      `INSERT INTO public.household_members (household_id, user_id, role, status)
       VALUES ($1, $2, 'member', 'active')`,
      [hhId, MEMBER]
    );

    bankId = (
      await db.queryAsUser<{ id: string }>(
        OWNER,
        `SELECT public.rpc_create_financial_account($1, 'CRDB', 'bank', 'TZS', 0, NULL, NULL, 'acc_n1') AS id`,
        [hhId]
      )
    ).rows[0]!.id;

    poolLedgerId = (
      await db.pg.query<{ ledger_account_id: string }>(
        `SELECT ledger_account_id FROM public.financial_accounts
         WHERE household_id = $1 AND is_cash_pool = true AND currency = 'TZS' LIMIT 1`,
        [hhId]
      )
    ).rows[0]!.ledger_account_id;

    envId = (
      await db.queryAsUser<{ id: string }>(
        OWNER,
        `SELECT public.rpc_create_envelope($1, 'Groceries', 'TZS', 'monthly', 'essential', 50000, 'return_to_pool', 'cart', '#A4854D', NULL, false, NULL, 'monthly', NULL, NULL, NULL, NULL) AS id`,
        [hhId]
      )
    ).rows[0]!.id;
  });

  afterEach(async () => {
    await db.close();
  });

  it("creates real notifications for income, expense (other member), and depleted envelope", async () => {
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_record_income($1, $2, 100000, 'TZS', 'Monthly Salary', now(), 'inc_n1')`,
      [hhId, bankId]
    );

    const incNotifs = await db.pg.query<{ user_id: string; title: string; body: string }>(
      `SELECT user_id, title, body FROM public.notifications WHERE household_id = $1 AND title = 'Income recorded'`,
      [hhId]
    );
    expect(incNotifs.rows).toHaveLength(2);
    expect(incNotifs.rows[0]!.body).toContain("Hassanali");
    expect(incNotifs.rows[0]!.body).toContain("100,000 TZS");

    // Fund pool then allocate 20,000 to Groceries and spend all 20,000
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_record_income($1, (SELECT id FROM public.financial_accounts WHERE ledger_account_id = $2), 20000, 'TZS', 'Cash draw', now(), 'inc_n2')`,
      [hhId, poolLedgerId]
    );
    const periodId = (
      await db.pg.query<{ id: string }>(
        `SELECT id FROM public.budget_periods WHERE household_id = $1 LIMIT 1`,
        [hhId]
      )
    ).rows[0]!.id;
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_allocate_envelopes($1, $2, $3::jsonb, 'TZS', false, 'alloc_n1')`,
      [hhId, periodId, JSON.stringify([{ envelope_id: envId, amount: 20000 }])]
    );

    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_record_expense_v2($1, $2, 20000, 'TZS', 'Market run', NULL, NULL, 'Shoppers', 'Groceries', 'cash', now(), NULL, 'exp_n1', 0)`,
      [hhId, envId]
    );

    // Only MEMBER receives 'Expense recorded' (not the spender OWNER)
    const expNotifs = await db.pg.query<{ user_id: string }>(
      `SELECT user_id FROM public.notifications WHERE household_id = $1 AND title = 'Expense recorded'`,
      [hhId]
    );
    expect(expNotifs.rows.map((r) => r.user_id)).toEqual([MEMBER]);

    // Both receive 'Envelope depleted: Groceries'
    const depNotifs = await db.pg.query<{ user_id: string }>(
      `SELECT user_id FROM public.notifications WHERE household_id = $1 AND title = 'Envelope depleted: Groceries'`,
      [hhId]
    );
    expect(depNotifs.rows).toHaveLength(2);
  });

  it("syncs daily reminders idempotently and respects in_app_enabled = false", async () => {
    // Opt MEMBER out of in-app notifications
    await db.pg.query(
      `INSERT INTO public.notification_preferences (household_id, user_id, in_app_enabled)
       VALUES ($1, $2, false)
       ON CONFLICT (household_id, user_id) DO UPDATE SET in_app_enabled = false`,
      [hhId, MEMBER]
    );

    const first = await db.queryAsUser<{ res: { created: number } }>(
      OWNER,
      `SELECT public.rpc_sync_household_reminders($1) AS res`,
      [hhId]
    );
    expect(first.rows[0]!.res.created).toBeGreaterThan(0);

    // Second run same day produces 0 duplicates
    const second = await db.queryAsUser<{ res: { created: number } }>(
      OWNER,
      `SELECT public.rpc_sync_household_reminders($1) AS res`,
      [hhId]
    );
    expect(second.rows[0]!.res.created).toBe(0);

    // MEMBER received 0 notifications because in_app_enabled = false
    const memberNotifs = await db.pg.query(
      `SELECT id FROM public.notifications WHERE household_id = $1 AND user_id = $2`,
      [hhId, MEMBER]
    );
    expect(memberNotifs.rows).toHaveLength(0);

    // OWNER got the underfunded envelope reminder
    const ownerTitles = await db.pg.query<{ title: string }>(
      `SELECT title FROM public.notifications WHERE household_id = $1 AND user_id = $2`,
      [hhId, OWNER]
    );
    expect(ownerTitles.rows.some((r) => r.title.startsWith("Underfunded envelopes"))).toBe(true);
  });

  it("allows self-insert for test notifications and blocks inserting for another user", async () => {
    await db.queryAsUser(
      OWNER,
      `INSERT INTO public.notifications (household_id, user_id, category, title, body)
       VALUES ($1, $2, 'system', 'Test alert', 'Works')`,
      [hhId, OWNER]
    );

    await expect(
      db.queryAsUser(
        OWNER,
        `INSERT INTO public.notifications (household_id, user_id, category, title, body)
         VALUES ($1, $2, 'system', 'Spoofed alert', 'Should fail')`,
        [hhId, MEMBER]
      )
    ).rejects.toThrow(/row-level security/i);
  });
});
