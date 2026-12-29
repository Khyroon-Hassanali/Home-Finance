import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";

const OWNER_A = "10000000-0000-0000-0000-000000000001";
const MEMBER_A = "10000000-0000-0000-0000-000000000002";
const OWNER_B = "10000000-0000-0000-0000-000000000003";

describe("Migration 0020 Workflows (Revert Allocation, Opening Balance, Direct Expense, Profiles)", () => {
  let db: TestDb;
  let hhA: string;
  let hhB: string;
  let poolLedgerA: string;
  let bankAccA: string;
  let bankLedgerA: string;
  let groceriesEnvA: string;
  let groceriesLedgerA: string;
  let rentEnvA: string;
  let rentLedgerA: string;
  let periodA: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.seedUser(OWNER_A, "Hassanali", "hassan@example.com");
    await db.seedUser(MEMBER_A, "Khyroon", "khyroon@example.com");
    await db.seedUser(OWNER_B, "Stranger", "stranger@example.com");

    const hhARes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_create_household('Gulamhussein', 'TZS', 1, 25) AS id`
    );
    hhA = hhARes.rows[0]!.id;

    const hhBRes = await db.queryAsUser<{ id: string }>(
      OWNER_B,
      `SELECT public.rpc_create_household('Other Home', 'TZS', 1, 25) AS id`
    );
    hhB = hhBRes.rows[0]!.id;

    // Add MEMBER_A to hhA
    await db.pg.query(
      `INSERT INTO public.household_members (household_id, user_id, role, status)
       VALUES ($1, $2, 'member', 'active')`,
      [hhA, MEMBER_A]
    );

    const poolRes = await db.queryAsUser<{ ledger_account_id: string }>(
      OWNER_A,
      `SELECT ledger_account_id FROM public.financial_accounts
       WHERE household_id = $1 AND is_cash_pool = true`,
      [hhA]
    );
    poolLedgerA = poolRes.rows[0]!.ledger_account_id;

    const bpRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT id FROM public.budget_periods WHERE household_id = $1 LIMIT 1`,
      [hhA]
    );
    periodA = bpRes.rows[0]!.id;

    // Create bank account with 500,000 opening balance
    const bankRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_create_financial_account($1, 'DTB Bank', 'bank', 'TZS', 500000) AS id`,
      [hhA]
    );
    bankAccA = bankRes.rows[0]!.id;

    const bankLedRes = await db.queryAsUser<{ ledger_account_id: string }>(
      OWNER_A,
      `SELECT ledger_account_id FROM public.financial_accounts WHERE id = $1`,
      [bankAccA]
    );
    bankLedgerA = bankLedRes.rows[0]!.ledger_account_id;

    // Transfer 300,000 into Monthly Cash Pool
    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_transfer_accounts($1, $2, $3, 300000, NULL, 0, 'account_transfer', 'Salary to pool')`,
      [hhA, bankLedgerA, poolLedgerA]
    );

    // Create Groceries (monthly) and Rent (accumulation)
    const grocRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_create_envelope($1, 'Groceries', 'TZS', 'monthly', 'essential', 200000) AS id`,
      [hhA]
    );
    groceriesEnvA = grocRes.rows[0]!.id;
    const grocLedRes = await db.queryAsUser<{ ledger_account_id: string }>(
      OWNER_A,
      `SELECT ledger_account_id FROM public.envelopes WHERE id = $1`,
      [groceriesEnvA]
    );
    groceriesLedgerA = grocLedRes.rows[0]!.ledger_account_id;

    const rentRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_create_envelope($1, 'Rent', 'TZS', 'accumulation', 'essential', 100000) AS id`,
      [hhA]
    );
    rentEnvA = rentRes.rows[0]!.id;
    const rentLedRes = await db.queryAsUser<{ ledger_account_id: string }>(
      OWNER_A,
      `SELECT ledger_account_id FROM public.envelopes WHERE id = $1`,
      [rentEnvA]
    );
    rentLedgerA = rentLedRes.rows[0]!.ledger_account_id;
  }, 30000);

  afterAll(async () => {
    await db?.close();
  });

  it("enforces household isolation on profiles via can_view_household_profile", async () => {
    const aProfiles = await db.queryAsUser<{ id: string; full_name: string }>(
      OWNER_A,
      `SELECT id, full_name FROM public.profiles ORDER BY full_name`
    );
    expect(aProfiles.rows.map((r) => r.full_name)).toEqual(["Hassanali", "Khyroon"]);

    const bProfiles = await db.queryAsUser<{ id: string; full_name: string }>(
      OWNER_B,
      `SELECT id, full_name FROM public.profiles`
    );
    expect(bProfiles.rows.map((r) => r.full_name)).toEqual(["Stranger"]);
  });

  it("records existing physical envelope balance without touching pool or bank (idempotent)", async () => {
    const tx1 = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_record_envelope_opening_balance($1, $2, 650000, 'Previous rent cash', now(), 'rent-open-1') AS id`,
      [hhA, rentEnvA]
    );
    const tx2 = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_record_envelope_opening_balance($1, $2, 650000, 'Previous rent cash', now(), 'rent-open-1') AS id`,
      [hhA, rentEnvA]
    );
    expect(tx1.rows[0]!.id).toBe(tx2.rows[0]!.id);

    const rentBal = await db.queryAsUser<{ cached_balance: string }>(
      OWNER_A,
      `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
      [rentLedgerA]
    );
    expect(Number(rentBal.rows[0]!.cached_balance)).toBe(650000);

    const poolBal = await db.queryAsUser<{ cached_balance: string }>(
      OWNER_A,
      `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
      [poolLedgerA]
    );
    expect(Number(poolBal.rows[0]!.cached_balance)).toBe(300000);

    const bankBal = await db.queryAsUser<{ cached_balance: string }>(
      OWNER_A,
      `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
      [bankLedgerA]
    );
    expect(Number(bankBal.rows[0]!.cached_balance)).toBe(200000);
  });

  it("reverts full envelope allocation and decrements budget_periods.actual_funding", async () => {
    const allocRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_allocate_envelopes($1, $2, $3::jsonb, 'TZS', false, 'alloc-test-1') AS id`,
      [
        hhA,
        periodA,
        JSON.stringify([
          { envelope_id: groceriesEnvA, amount: 200000 },
          { envelope_id: rentEnvA, amount: 100000 },
        ]),
      ]
    );
    const allocTxId = allocRes.rows[0]!.id;

    const poolAfterAlloc = await db.queryAsUser<{ cached_balance: string }>(
      OWNER_A,
      `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
      [poolLedgerA]
    );
    expect(Number(poolAfterAlloc.rows[0]!.cached_balance)).toBe(0);

    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_reverse_transaction($1, $2, 'Wrong amount')`,
      [hhA, allocTxId]
    );

    const poolAfterRev = await db.queryAsUser<{ cached_balance: string }>(
      OWNER_A,
      `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
      [poolLedgerA]
    );
    expect(Number(poolAfterRev.rows[0]!.cached_balance)).toBe(300000);

    const bpAfterRev = await db.queryAsUser<{ actual_funding: string; allocated_at: string | null }>(
      OWNER_A,
      `SELECT actual_funding, allocated_at FROM public.budget_periods WHERE id = $1`,
      [periodA]
    );
    expect(Number(bpAfterRev.rows[0]!.actual_funding)).toBe(0);
    expect(bpAfterRev.rows[0]!.allocated_at).toBeNull();
  });

  it("blocks full allocation revert after spending and supports single-envelope return to pool", async () => {
    const allocRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_allocate_envelopes($1, $2, $3::jsonb, 'TZS', false, 'alloc-test-2') AS id`,
      [hhA, periodA, JSON.stringify([{ envelope_id: groceriesEnvA, amount: 200000 }])]
    );
    const allocTxId = allocRes.rows[0]!.id;

    // Spend 50,000 from Groceries
    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_record_expense_v2($1, $2, 50000, 'TZS', 'Market run')`,
      [hhA, groceriesEnvA]
    );

    await expect(
      db.queryAsUser(
        OWNER_A,
        `SELECT public.rpc_reverse_transaction($1, $2, 'Try full revert')`,
        [hhA, allocTxId]
      )
    ).rejects.toThrow(/already spent/i);

    // Return remaining 50,000 back to Monthly Cash Pool
    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_return_envelope_to_pool($1, $2, 50000, $3, 'Over-allocated')`,
      [hhA, groceriesEnvA, periodA]
    );

    const grocBal = await db.queryAsUser<{ cached_balance: string }>(
      OWNER_A,
      `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
      [groceriesLedgerA]
    );
    expect(Number(grocBal.rows[0]!.cached_balance)).toBe(100000);

    const poolBal = await db.queryAsUser<{ cached_balance: string }>(
      OWNER_A,
      `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
      [poolLedgerA]
    );
    expect(Number(poolBal.rows[0]!.cached_balance)).toBe(150000);

    const bpBal = await db.queryAsUser<{ actual_funding: string }>(
      OWNER_A,
      `SELECT actual_funding FROM public.budget_periods WHERE id = $1`,
      [periodA]
    );
    expect(Number(bpBal.rows[0]!.actual_funding)).toBe(150000);
  });

  it("posts direct bank expense with NO envelope and bank charges cleanly", async () => {
    const expIdRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_record_expense_v2($1, NULL, 15000, 'TZS', 'Bank maintenance fee', NULL, $2, 'DTB', 'Fees', 'bank_transfer', now(), NULL, 'dir-exp-1', 2000) AS id`,
      [hhA, bankLedgerA]
    );
    expect(expIdRes.rows[0]!.id).toBeTruthy();

    const bankBal = await db.queryAsUser<{ cached_balance: string }>(
      OWNER_A,
      `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
      [bankLedgerA]
    );
    // 200,000 - 15,000 - 2,000 fee = 183,000
    expect(Number(bankBal.rows[0]!.cached_balance)).toBe(183000);

    const expRow = await db.queryAsUser<{ envelope_id: string | null; fee_amount: string }>(
      OWNER_A,
      `SELECT envelope_id, fee_amount FROM public.expenses WHERE id = $1`,
      [expIdRes.rows[0]!.id]
    );
    expect(expRow.rows[0]!.envelope_id).toBeNull();
    expect(Number(expRow.rows[0]!.fee_amount)).toBe(2000);

    // Confirm double-entry balance invariance across hhA
    const imbalance = await db.queryAsUser<{ currency: string; net: string }>(
      OWNER_A,
      `SELECT currency, SUM(signed_amount) AS net
       FROM public.ledger_entries
       WHERE household_id = $1
       GROUP BY currency
       HAVING ABS(SUM(signed_amount)) > 0.000001`,
      [hhA]
    );
    expect(imbalance.rows).toHaveLength(0);
    // Suppress unused var lint
    expect(hhB).toBeTruthy();
  });
});
