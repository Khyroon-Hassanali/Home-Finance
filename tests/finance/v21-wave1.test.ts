import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";

const OWNER_A = "20000000-0000-0000-0000-000000000001";
const MEMBER_A = "20000000-0000-0000-0000-000000000002";
const OWNER_B = "20000000-0000-0000-0000-000000000003";

describe("Migration 0021 Wave 1 (Split Expenses, Recurring Bills, Comments, Tags)", () => {
  let db: TestDb;
  let hhA: string;
  let hhB: string;
  let bankLedgerA: string;
  let groceriesEnvA: string;
  let groceriesLedgerA: string;
  let cleaningEnvA: string;
  let cleaningLedgerA: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.seedUser(OWNER_A, "Hassanali", "h@example.com");
    await db.seedUser(MEMBER_A, "Khyroon", "k@example.com");
    await db.seedUser(OWNER_B, "Other", "o@example.com");

    hhA = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_create_household('Wave1 Home', 'TZS', 1, 25) AS id`
      )
    ).rows[0]!.id;

    hhB = (
      await db.queryAsUser<{ id: string }>(
        OWNER_B,
        `SELECT public.rpc_create_household('Other Home', 'TZS', 1, 25) AS id`
      )
    ).rows[0]!.id;

    await db.pg.query(
      `INSERT INTO public.household_members (household_id, user_id, role, status)
       VALUES ($1, $2, 'member', 'active')`,
      [hhA, MEMBER_A]
    );

    const bankId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_create_financial_account($1, 'DTB', 'bank', 'TZS', 1000000) AS id`,
        [hhA]
      )
    ).rows[0]!.id;
    bankLedgerA = (
      await db.queryAsUser<{ ledger_account_id: string }>(
        OWNER_A,
        `SELECT ledger_account_id FROM public.financial_accounts WHERE id = $1`,
        [bankId]
      )
    ).rows[0]!.ledger_account_id;

    groceriesEnvA = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_create_envelope($1, 'Groceries', 'TZS', 'monthly', 'essential', 200000) AS id`,
        [hhA]
      )
    ).rows[0]!.id;
    groceriesLedgerA = (
      await db.queryAsUser<{ ledger_account_id: string }>(
        OWNER_A,
        `SELECT ledger_account_id FROM public.envelopes WHERE id = $1`,
        [groceriesEnvA]
      )
    ).rows[0]!.ledger_account_id;

    cleaningEnvA = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_create_envelope($1, 'Cleaning', 'TZS', 'monthly', 'important', 100000) AS id`,
        [hhA]
      )
    ).rows[0]!.id;
    cleaningLedgerA = (
      await db.queryAsUser<{ ledger_account_id: string }>(
        OWNER_A,
        `SELECT ledger_account_id FROM public.envelopes WHERE id = $1`,
        [cleaningEnvA]
      )
    ).rows[0]!.ledger_account_id;

    // Seed opening cash on both envelopes
    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_record_envelope_opening_balance($1, $2, 200000)`,
      [hhA, groceriesEnvA]
    );
    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_record_envelope_opening_balance($1, $2, 100000)`,
      [hhA, cleaningEnvA]
    );
  }, 30000);

  afterAll(async () => {
    await db?.close();
  });

  it("posts an atomic split expense across multiple envelopes + direct account with bank fee and tags", async () => {
    const expId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_record_split_expense(
          $1, 'TZS', 'Shoppers Supermarket Receipt', $2::jsonb, 'Shoppers', 'card',
          now(), NULL, ARRAY['#Weekly-Run', 'groceries-haul'], 'cart', 1500, $3, 'split-1'
        ) AS id`,
        [
          hhA,
          JSON.stringify([
            { envelope_id: groceriesEnvA, amount: 85000, notes: "Food" },
            { envelope_id: cleaningEnvA, amount: 25000, notes: "Soap" },
            { source_ledger_account_id: bankLedgerA, amount: 10000, notes: "Personal snack" },
          ]),
          bankLedgerA,
        ]
      )
    ).rows[0]!.id;

    const grocBal = (
      await db.queryAsUser<{ cached_balance: string }>(
        OWNER_A,
        `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
        [groceriesLedgerA]
      )
    ).rows[0]!.cached_balance;
    expect(Number(grocBal)).toBe(115000);

    const cleanBal = (
      await db.queryAsUser<{ cached_balance: string }>(
        OWNER_A,
        `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
        [cleaningLedgerA]
      )
    ).rows[0]!.cached_balance;
    expect(Number(cleanBal)).toBe(75000);

    const bankBal = (
      await db.queryAsUser<{ cached_balance: string }>(
        OWNER_A,
        `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
        [bankLedgerA]
      )
    ).rows[0]!.cached_balance;
    // 1,000,000 - 10,000 - 1,500 fee = 988,500
    expect(Number(bankBal)).toBe(988500);

    const splits = await db.queryAsUser(
      OWNER_A,
      `SELECT id FROM public.expense_splits WHERE expense_id = $1`,
      [expId]
    );
    expect(splits.rows).toHaveLength(3);

    const tags = await db.queryAsUser<{ tag: string }>(
      OWNER_A,
      `SELECT tag FROM public.transaction_tags WHERE household_id = $1 ORDER BY tag`,
      [hhA]
    );
    expect(tags.rows.map((r) => r.tag)).toEqual(["groceries-haul", "weekly-run"]);

    // Verify strict double-entry invariance
    const imbalance = await db.queryAsUser(
      OWNER_A,
      `SELECT currency FROM public.ledger_entries WHERE household_id = $1 GROUP BY currency HAVING ABS(SUM(signed_amount)) > 0.000001`,
      [hhA]
    );
    expect(imbalance.rows).toHaveLength(0);
  });

  it("pays a recurring bill, advances next due date, and fires price-hike alert", async () => {
    const billId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `INSERT INTO public.recurring_bills (
          household_id, name, merchant_name, icon, currency, expected_amount,
          frequency, next_due_date, source_ledger_account_id, created_by
        ) VALUES ($1, 'WiFi Fiber', 'TTCL', 'wifi', 'TZS', 70000, 'monthly', '2026-12-01', $2, $3)
        RETURNING id`,
        [hhA, bankLedgerA, OWNER_A]
      )
    ).rows[0]!.id;

    // Pay 85,000 (> 2% above 70,000 expected -> triggers price_hike notification!)
    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_pay_recurring_bill($1, $2, 85000, 0, now(), 'bill-pay-1')`,
      [hhA, billId]
    );

    const updated = (
      await db.queryAsUser<{ next_due_date: string; last_paid_amount: string }>(
        OWNER_A,
        `SELECT next_due_date::text, last_paid_amount FROM public.recurring_bills WHERE id = $1`,
        [billId]
      )
    ).rows[0]!;
    expect(updated.next_due_date).toBe("2027-01-01");
    expect(Number(updated.last_paid_amount)).toBe(85000);

    const notifs = await db.queryAsUser<{ category: string }>(
      MEMBER_A,
      `SELECT category FROM public.notifications WHERE user_id = $1 AND category = 'price_hike'`,
      [MEMBER_A]
    );
    expect(notifs.rows).toHaveLength(1);
  });

  it("posts transaction comments with @mentions and blocks cross-household reads", async () => {
    const txId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT id FROM public.ledger_transactions WHERE household_id = $1 LIMIT 1`,
        [hhA]
      )
    ).rows[0]!.id;

    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_add_transaction_comment($1, $2, 'Was this the supermarket trip @Khyroon?', ARRAY[$3]::uuid[])`,
      [hhA, txId, MEMBER_A]
    );

    const memberComments = await db.queryAsUser<{ body: string }>(
      MEMBER_A,
      `SELECT body FROM public.transaction_comments WHERE transaction_id = $1`,
      [txId]
    );
    expect(memberComments.rows).toHaveLength(1);

    const memberNotifs = await db.queryAsUser<{ category: string }>(
      MEMBER_A,
      `SELECT category FROM public.notifications WHERE user_id = $1 AND category = 'comment'`,
      [MEMBER_A]
    );
    expect(memberNotifs.rows).toHaveLength(1);

    // Cross-household RLS isolation
    const bTags = await db.queryAsUser(
      OWNER_B,
      `SELECT * FROM public.transaction_tags WHERE household_id = $1`,
      [hhA]
    );
    expect(bTags.rows).toHaveLength(0);

    const bComments = await db.queryAsUser(
      OWNER_B,
      `SELECT * FROM public.transaction_comments WHERE household_id = $1`,
      [hhA]
    );
    expect(bComments.rows).toHaveLength(0);

    expect(hhB).toBeTruthy();
  });
});
