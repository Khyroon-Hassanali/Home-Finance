import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";

const OWNER = "10000000-0000-4000-8000-000000000001";
const APPROVER_1 = "10000000-0000-4000-8000-000000000002";
const APPROVER_2 = "10000000-0000-4000-8000-000000000003";
const INVITEE = "10000000-0000-4000-8000-000000000004";

describe("Full Financial Scenarios (1–6 + Reconciliation + Invitations) on PostgreSQL", () => {
  let db: TestDb;
  let hhId: string;
  let periodId: string;
  let poolAccountId: string;
  let poolLedgerId: string;

  async function assertLedgerBalanced() {
    const res = await db.pg.query<{ currency: string; net: string }>(
      `SELECT currency, SUM(signed_amount) AS net
       FROM public.ledger_entries
       WHERE household_id = $1
       GROUP BY currency`,
      [hhId]
    );
    for (const row of res.rows) {
      expect(Number(row.net)).toBe(0);
    }
  }

  async function getLedgerBal(ledgerAccountId: string): Promise<number> {
    const res = await db.pg.query<{ cached_balance: string }>(
      `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
      [ledgerAccountId]
    );
    return Number(res.rows[0]?.cached_balance ?? 0);
  }

  async function getEnvLedgerId(envId: string): Promise<string> {
    const res = await db.pg.query<{ ledger_account_id: string }>(
      `SELECT ledger_account_id FROM public.envelopes WHERE id = $1`,
      [envId]
    );
    return res.rows[0]!.ledger_account_id;
  }

  async function getCustodyBal(userId: string, currency = "TZS"): Promise<number> {
    const res = await db.pg.query<{ cached_balance: string }>(
      `SELECT cached_balance FROM public.ledger_accounts
       WHERE household_id = $1 AND kind = 'custody' AND owner_user_id = $2 AND currency = $3`,
      [hhId, userId, currency]
    );
    return Number(res.rows[0]?.cached_balance ?? 0);
  }

  async function getSystemBal(kind: string, currency = "TZS"): Promise<number> {
    const res = await db.pg.query<{ cached_balance: string }>(
      `SELECT cached_balance FROM public.ledger_accounts
       WHERE household_id = $1 AND kind = $2::public.ledger_account_kind AND currency = $3 AND is_system = true`,
      [hhId, kind, currency]
    );
    return Number(res.rows[0]?.cached_balance ?? 0);
  }

  beforeEach(async () => {
    db = await createTestDb();
    await db.seedUser(OWNER, "Amina Owner", "amina@hh.test");
    await db.seedUser(APPROVER_1, "Baraa Approver 1", "baraa@hh.test");
    await db.seedUser(APPROVER_2, "Celine Approver 2", "celine@hh.test");
    await db.seedUser(INVITEE, "David Invitee", "david@hh.test");

    hhId = (
      await db.queryAsUser<{ id: string }>(
        OWNER,
        `SELECT public.rpc_create_household('Hearth Test Home', 'TZS', 1, 25) AS id`
      )
    ).rows[0]!.id;

    await db.pg.query(
      `INSERT INTO public.household_members (household_id, user_id, role, status) VALUES
       ($1, $2, 'approver', 'active'),
       ($1, $3, 'approver', 'active')`,
      [hhId, APPROVER_1, APPROVER_2]
    );

    periodId = (
      await db.pg.query<{ id: string }>(
        `SELECT id FROM public.budget_periods WHERE household_id = $1 AND status = 'active' LIMIT 1`,
        [hhId]
      )
    ).rows[0]!.id;

    const poolRow = (
      await db.pg.query<{ id: string; ledger_account_id: string }>(
        `SELECT id, ledger_account_id FROM public.financial_accounts
         WHERE household_id = $1 AND is_cash_pool = true AND currency = 'TZS'`,
        [hhId]
      )
    ).rows[0]!;
    poolAccountId = poolRow.id;
    poolLedgerId = poolRow.ledger_account_id;
  });

  afterEach(async () => {
    await db.close();
  });

  it("Scenario 1: monthly envelope allocation, spending, period close rollover, and insufficient-pool protection", async () => {
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_record_income($1, $2, 50000, 'TZS', 'Monthly Cash Withdrawal', now(), 's1_inc')`,
      [hhId, poolAccountId]
    );

    const groceriesId = (
      await db.queryAsUser<{ id: string }>(
        OWNER,
        `SELECT public.rpc_create_envelope($1, 'Groceries', 'TZS', 'monthly', 'essential', 20000) AS id`,
        [hhId]
      )
    ).rows[0]!.id;
    const groceriesLedger = await getEnvLedgerId(groceriesId);

    // Attempting to allocate more than pool balance (50,000) must fail
    await expect(
      db.queryAsUser(
        OWNER,
        `SELECT public.rpc_allocate_envelopes($1, $2, $3::jsonb, 'TZS', false, 's1_over')`,
        [hhId, periodId, JSON.stringify([{ envelope_id: groceriesId, amount: 60000 }])]
      )
    ).rejects.toThrow(/Insufficient funds/i);

    // Allocate 20,000
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_allocate_envelopes($1, $2, $3::jsonb, 'TZS', false, 's1_alloc1')`,
      [hhId, periodId, JSON.stringify([{ envelope_id: groceriesId, amount: 20000 }])]
    );
    expect(await getLedgerBal(poolLedgerId)).toBe(30000);
    expect(await getLedgerBal(groceriesLedger)).toBe(20000);

    // Spend 15,000
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_record_expense($1, $2, 15000, 'TZS', 'Weekly groceries', NULL, NULL, 'Market', 'Food', 'cash', now(), NULL, 's1_exp1')`,
      [hhId, groceriesId]
    );
    expect(await getLedgerBal(groceriesLedger)).toBe(5000);

    // Close month -> 5,000 returns to Monthly Cash Pool (30,000 + 5,000 = 35,000)
    const nextPeriodId = (
      await db.queryAsUser<{ id: string }>(
        OWNER,
        `SELECT public.rpc_close_budget_period($1, $2, 'Next Month', '2027-01-01', '2027-01-31', 's1_close') AS id`,
        [hhId, periodId]
      )
    ).rows[0]!.id;

    expect(await getLedgerBal(groceriesLedger)).toBe(0);
    expect(await getLedgerBal(poolLedgerId)).toBe(35000);

    // Allocate 20,000 for next period
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_allocate_envelopes($1, $2, $3::jsonb, 'TZS', false, 's1_alloc2')`,
      [hhId, nextPeriodId, JSON.stringify([{ envelope_id: groceriesId, amount: 20000 }])]
    );
    expect(await getLedgerBal(groceriesLedger)).toBe(20000);
    expect(await getLedgerBal(poolLedgerId)).toBe(15000);

    await assertLedgerBalanced();
  });

  it("Scenario 2: accumulation envelope preserves balance on rollover and auto-creates next payment cycle on expense", async () => {
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_record_income($1, $2, 120000, 'TZS', 'Membership reserve', now(), 's2_inc')`,
      [hhId, poolAccountId]
    );

    const memberEnvId = (
      await db.queryAsUser<{ id: string }>(
        OWNER,
        `SELECT public.rpc_create_envelope(
          $1, 'Annual Membership', 'TZS', 'accumulation', 'important', 10000, 'keep_in_envelope',
          'schedule', '#4f46e5', 'Annual club', true, 120000, 'yearly', NULL, '2027-01-31', '2026-01-31', 10000
        ) AS id`,
        [hhId]
      )
    ).rows[0]!.id;
    const envLedger = await getEnvLedgerId(memberEnvId);

    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_allocate_envelopes($1, $2, $3::jsonb, 'TZS', false, 's2_alloc')`,
      [hhId, periodId, JSON.stringify([{ envelope_id: memberEnvId, amount: 120000 }])]
    );

    // Closing period MUST preserve accumulation envelope balance!
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_close_budget_period($1, $2, 'Period 2', '2027-01-01', '2027-01-31', 's2_close')`,
      [hhId, periodId]
    );
    expect(await getLedgerBal(envLedger)).toBe(120000);

    // Record payment of 120,000 -> completes cycle & auto-creates next cycle for 2028-01-31
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_record_expense($1, $2, 120000, 'TZS', 'Annual membership renewal', NULL, NULL, 'Club', 'Membership', 'bank_transfer', now(), NULL, 's2_pay')`,
      [hhId, memberEnvId]
    );
    expect(await getLedgerBal(envLedger)).toBe(0);

    const cycles = await db.pg.query<{ due_date: string; status: string }>(
      `SELECT due_date::text, status FROM public.scheduled_payment_cycles WHERE envelope_id = $1 ORDER BY due_date ASC`,
      [memberEnvId]
    );
    expect(cycles.rows.length).toBe(2);
    expect(cycles.rows[0]?.due_date).toBe("2027-01-31");
    expect(cycles.rows[0]?.status).toBe("completed");
    expect(cycles.rows[1]?.due_date).toBe("2028-01-31");
    expect(cycles.rows[1]?.status).toBe("upcoming");

    const sched = await db.pg.query<{ next_payment_date: string }>(
      `SELECT next_payment_date::text FROM public.envelope_funding_schedules WHERE envelope_id = $1`,
      [memberEnvId]
    );
    expect(sched.rows[0]?.next_payment_date).toBe("2028-01-31");

    await assertLedgerBalanced();
  });

  it("Scenario 3: cash custody withdrawal is NOT an expense, tracks remaining cash, and settles on return", async () => {
    await db.queryAsUser(OWNER, `SELECT public.rpc_record_income($1, $2, 100000, 'TZS', 'Salary', now(), 's3_inc')`, [hhId, poolAccountId]);
    const groceriesId = (
      await db.queryAsUser<{ id: string }>(OWNER, `SELECT public.rpc_create_envelope($1, 'Groceries', 'TZS', 'monthly', 'essential', 100000) AS id`, [hhId])
    ).rows[0]!.id;
    const groceriesLedger = await getEnvLedgerId(groceriesId);
    await db.queryAsUser(OWNER, `SELECT public.rpc_allocate_envelopes($1, $2, $3::jsonb, 'TZS', false, 's3_alloc')`, [hhId, periodId, JSON.stringify([{ envelope_id: groceriesId, amount: 100000 }])]);

    // Withdraw 100,000 into custody
    const missionId = (
      await db.queryAsUser<{ id: string }>(
        OWNER,
        `SELECT public.rpc_start_spending_mission($1, $2, $3, 100000, 'Market trip', '2026-12-30', 's3_mis') AS id`,
        [hhId, groceriesId, OWNER]
      )
    ).rows[0]!.id;

    expect(await getCustodyBal(OWNER)).toBe(100000);
    expect(await getLedgerBal(groceriesLedger)).toBe(0);
    expect(await getSystemBal("system_expense")).toBe(0);

    // Spend 78,000
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_record_expense($1, $2, 78000, 'TZS', 'Groceries purchase', $3, NULL, 'Shoppers', 'Food', 'cash', now(), NULL, 's3_exp')`,
      [hhId, groceriesId, missionId]
    );
    expect(await getCustodyBal(OWNER)).toBe(22000);
    expect(await getSystemBal("system_expense")).toBe(78000);

    const misMid = await db.pg.query<{ status: string }>(`SELECT status FROM public.spending_missions WHERE id = $1`, [missionId]);
    expect(misMid.rows[0]!.status).toBe("partially_settled");

    // Return 22,000 to Groceries
    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_return_mission_cash($1, $2, 22000, false, 's3_ret')`,
      [hhId, missionId]
    );
    expect(await getCustodyBal(OWNER)).toBe(0);
    expect(await getLedgerBal(groceriesLedger)).toBe(22000);

    const misEnd = await db.pg.query<{ status: string }>(`SELECT status FROM public.spending_missions WHERE id = $1`, [missionId]);
    expect(misEnd.rows[0]!.status).toBe("settled");

    await assertLedgerBalanced();
  });

  it("Scenario 4: wrong-envelope spending creates reimbursement obligation and settles with zero duplicate spending", async () => {
    await db.queryAsUser(OWNER, `SELECT public.rpc_record_income($1, $2, 130000, 'TZS', 'Salary', now(), 's4_inc')`, [hhId, poolAccountId]);
    const groceriesId = (
      await db.queryAsUser<{ id: string }>(OWNER, `SELECT public.rpc_create_envelope($1, 'Groceries', 'TZS', 'monthly', 'essential', 100000) AS id`, [hhId])
    ).rows[0]!.id;
    const transportId = (
      await db.queryAsUser<{ id: string }>(OWNER, `SELECT public.rpc_create_envelope($1, 'Transport', 'TZS', 'monthly', 'important', 30000) AS id`, [hhId])
    ).rows[0]!.id;
    const groceriesLedger = await getEnvLedgerId(groceriesId);
    const transportLedger = await getEnvLedgerId(transportId);

    await db.queryAsUser(
      OWNER,
      `SELECT public.rpc_allocate_envelopes($1, $2, $3::jsonb, 'TZS', false, 's4_alloc')`,
      [hhId, periodId, JSON.stringify([{ envelope_id: groceriesId, amount: 100000 }, { envelope_id: transportId, amount: 30000 }])]
    );

    const missionId = (
      await db.queryAsUser<{ id: string }>(OWNER, `SELECT public.rpc_start_spending_mission($1, $2, $3, 100000, 'Groceries run', NULL, 's4_mis') AS id`, [hhId, groceriesId, OWNER])
    ).rows[0]!.id;

    // 78,000 groceries (same envelope)
    await db.queryAsUser(OWNER, `SELECT public.rpc_record_expense($1, $2, 78000, 'TZS', 'Food', $3, NULL, NULL, NULL, 'cash', now(), NULL, 's4_e1')`, [hhId, groceriesId, missionId]);
    // 10,000 transport (WRONG envelope!)
    await db.queryAsUser(OWNER, `SELECT public.rpc_record_expense($1, $2, 10000, 'TZS', 'Taxi fare', $3, NULL, NULL, NULL, 'cash', now(), NULL, 's4_e2')`, [hhId, transportId, missionId]);

    expect(await getLedgerBal(transportLedger)).toBe(20000);
    expect(await getCustodyBal(OWNER)).toBe(12000);

    const reimb = (
      await db.pg.query<{ id: string; status: string; amount: string; from_envelope_id: string; to_envelope_id: string }>(
        `SELECT id, status, amount, from_envelope_id, to_envelope_id FROM public.reimbursements WHERE household_id = $1`,
        [hhId]
      )
    ).rows[0]!;
    expect(reimb.status).toBe("pending");
    expect(Number(reimb.amount)).toBe(10000);
    expect(reimb.from_envelope_id).toBe(transportId);
    expect(reimb.to_envelope_id).toBe(groceriesId);

    // Return remaining 12,000 cash + settle 10,000 reimbursement
    await db.queryAsUser(OWNER, `SELECT public.rpc_return_mission_cash($1, $2, 12000, false, 's4_ret')`, [hhId, missionId]);
    await db.queryAsUser(OWNER, `SELECT public.rpc_settle_reimbursement($1, $2, 's4_settle')`, [hhId, reimb.id]);

    expect(await getLedgerBal(groceriesLedger)).toBe(22000);
    expect(await getLedgerBal(transportLedger)).toBe(20000);
    expect(await getCustodyBal(OWNER)).toBe(0);
    expect(await getSystemBal("system_reimbursement_clearing")).toBe(0);
    // Total expenses MUST be 88,000 (NO duplicate expense!)
    expect(await getSystemBal("system_expense")).toBe(88000);

    // Also test rpc_cancel_reimbursement releases clearing cleanly
    const mission2 = (
      await db.queryAsUser<{ id: string }>(OWNER, `SELECT public.rpc_start_spending_mission($1, $2, $3, 5000, 'Mini errand', NULL, 's4_mis2') AS id`, [hhId, groceriesId, OWNER])
    ).rows[0]!.id;
    await db.queryAsUser(OWNER, `SELECT public.rpc_record_expense($1, $2, 5000, 'TZS', 'Bus ticket', $3, NULL, NULL, NULL, 'cash', now(), NULL, 's4_e3')`, [hhId, transportId, mission2]);
    const reimb2 = (
      await db.pg.query<{ id: string }>(`SELECT id FROM public.reimbursements WHERE household_id = $1 AND status = 'pending'`, [hhId])
    ).rows[0]!.id;
    await db.queryAsUser(OWNER, `SELECT public.rpc_cancel_reimbursement($1, $2, 'cancelled', 'No reimbursement needed', 's4_cx')`, [hhId, reimb2]);
    expect(await getSystemBal("system_reimbursement_clearing")).toBe(0);
    expect(await getLedgerBal(transportLedger)).toBe(20000);

    await assertLedgerBalanced();
  });

  it("Scenario 5: shared savings dual approval, rejection safety, and separate execution state", async () => {
    const bankId = (
      await db.queryAsUser<{ id: string }>(OWNER, `SELECT public.rpc_create_financial_account($1, 'Main Bank', 'bank', 'TZS', 500000, NULL, NULL, 's5_bank') AS id`, [hhId])
    ).rows[0]!.id;
    const bankLedger = (
      await db.pg.query<{ ledger_account_id: string }>(`SELECT ledger_account_id FROM public.financial_accounts WHERE id = $1`, [bankId])
    ).rows[0]!.ledger_account_id;

    const savingsId = (
      await db.queryAsUser<{ id: string }>(OWNER, `SELECT public.rpc_create_savings_account($1, 'Emergency', 'TZS', 'emergency', 2000000, NULL, NULL, true, 2) AS id`, [hhId])
    ).rows[0]!.id;
    const savLedger = (
      await db.pg.query<{ ledger_account_id: string }>(`SELECT ledger_account_id FROM public.savings_accounts WHERE id = $1`, [savingsId])
    ).rows[0]!.ledger_account_id;

    await db.queryAsUser(OWNER, `SELECT public.rpc_contribute_savings($1, $2, $3, 500000, 'Deposit', 's5_dep')`, [hhId, savingsId, bankLedger]);

    // Withdrawal #1: rejected -> balance unchanged
    const req1 = (
      await db.queryAsUser<{ id: string }>(OWNER, `SELECT public.rpc_request_savings_withdrawal($1, $2, $3, 100000, 'Non-urgent') AS id`, [hhId, savingsId, bankLedger])
    ).rows[0]!.id;
    await db.queryAsUser(APPROVER_1, `SELECT public.rpc_decide_savings_withdrawal($1, $2, 'rejected', 'Not urgent')`, [hhId, req1]);
    expect(await getLedgerBal(savLedger)).toBe(500000);
    await expect(
      db.queryAsUser(OWNER, `SELECT public.rpc_execute_savings_withdrawal($1, $2, 's5_ex_bad')`, [hhId, req1])
    ).rejects.toThrow(/fully approved/i);

    // Withdrawal #2: Owner requests -> Approver 1 approves -> Approver 2 approves -> Owner executes
    const req2 = (
      await db.queryAsUser<{ id: string }>(OWNER, `SELECT public.rpc_request_savings_withdrawal($1, $2, $3, 100000, 'Medical bill') AS id`, [hhId, savingsId, bankLedger])
    ).rows[0]!.id;

    await expect(
      db.queryAsUser(OWNER, `SELECT public.rpc_decide_savings_withdrawal($1, $2, 'approved', 'Self')`, [hhId, req2])
    ).rejects.toThrow(/cannot approve/i);

    const st1 = (await db.queryAsUser<{ s: string }>(APPROVER_1, `SELECT public.rpc_decide_savings_withdrawal($1, $2, 'approved', 'OK 1') AS s`, [hhId, req2])).rows[0]!.s;
    expect(st1).toBe("pending_approval");
    expect(await getLedgerBal(savLedger)).toBe(500000);

    const st2 = (await db.queryAsUser<{ s: string }>(APPROVER_2, `SELECT public.rpc_decide_savings_withdrawal($1, $2, 'approved', 'OK 2') AS s`, [hhId, req2])).rows[0]!.s;
    expect(st2).toBe("approved");
    // STILL unchanged before separate execution!
    expect(await getLedgerBal(savLedger)).toBe(500000);

    await db.queryAsUser(OWNER, `SELECT public.rpc_execute_savings_withdrawal($1, $2, 's5_ex_ok')`, [hhId, req2]);
    expect(await getLedgerBal(savLedger)).toBe(400000);
    expect(await getLedgerBal(bankLedger)).toBe(100000);

    await assertLedgerBalanced();
  });

  it("Scenario 6 + Reconciliation + Invitations: money requests, peer cash transfers, discrepancy adjustment & invites", async () => {
    await db.queryAsUser(OWNER, `SELECT public.rpc_record_income($1, $2, 50000, 'TZS', 'Cash', now(), 's6_inc')`, [hhId, poolAccountId]);
    const envId = (
      await db.queryAsUser<{ id: string }>(OWNER, `SELECT public.rpc_create_envelope($1, 'Transport', 'TZS', 'monthly', 'important', 50000) AS id`, [hhId])
    ).rows[0]!.id;
    const envLedger = await getEnvLedgerId(envId);
    await db.queryAsUser(OWNER, `SELECT public.rpc_allocate_envelopes($1, $2, $3::jsonb, 'TZS', false, 's6_alloc')`, [hhId, periodId, JSON.stringify([{ envelope_id: envId, amount: 50000 }])]);

    // Money request: APPROVER_1 requests 25,000 from OWNER
    const mrId = (
      await db.queryAsUser<{ id: string }>(APPROVER_1, `SELECT public.rpc_create_money_request($1, $2, 25000, 'TZS', 'Fuel', $3, NULL, true) AS id`, [hhId, OWNER, envId])
    ).rows[0]!.id;
    await db.queryAsUser(OWNER, `SELECT public.rpc_update_money_request_status($1, $2, 'approve', NULL, NULL, NULL)`, [hhId, mrId]);
    await db.queryAsUser(OWNER, `SELECT public.rpc_update_money_request_status($1, $2, 'send', $3, NULL, NULL)`, [hhId, mrId, envLedger]);

    // Before receipt confirmation, custody MUST still be 0
    expect(await getCustodyBal(APPROVER_1)).toBe(0);

    await db.queryAsUser(APPROVER_1, `SELECT public.rpc_update_money_request_status($1, $2, 'confirm_received', NULL, NULL, 's6_mr_ok')`, [hhId, mrId]);
    expect(await getCustodyBal(APPROVER_1)).toBe(25000);

    // Peer-to-peer cash transfer: APPROVER_1 sends 10,000 to APPROVER_2
    const ctId = (
      await db.queryAsUser<{ id: string }>(APPROVER_1, `SELECT public.rpc_initiate_cash_transfer($1, $2, 10000, 'TZS', 'Split fuel cash', NULL) AS id`, [hhId, APPROVER_2])
    ).rows[0]!.id;
    expect(await getCustodyBal(APPROVER_2)).toBe(0);

    // Sender CANNOT confirm on recipient's behalf
    await expect(
      db.queryAsUser(APPROVER_1, `SELECT public.rpc_confirm_cash_transfer($1, $2, 's6_ct_bad')`, [hhId, ctId])
    ).rejects.toThrow(/intended recipient/i);

    await db.queryAsUser(APPROVER_2, `SELECT public.rpc_confirm_cash_transfer($1, $2, 's6_ct_ok')`, [hhId, ctId]);
    expect(await getCustodyBal(APPROVER_1)).toBe(15000);
    expect(await getCustodyBal(APPROVER_2)).toBe(10000);

    // Daily cash reconciliation: APPROVER_1 has 15,000 but reports 12,000 (-3,000 discrepancy)
    await db.queryAsUser(APPROVER_1, `SELECT public.rpc_submit_reconciliation($1, 'TZS', 12000, 'Lost receipt for parking')`, [hhId]);
    const disc = (
      await db.pg.query<{ id: string; amount: string; status: string }>(
        `SELECT id, amount, status FROM public.financial_discrepancies WHERE household_id = $1`,
        [hhId]
      )
    ).rows[0]!;
    expect(Number(disc.amount)).toBe(-3000);
    expect(disc.status).toBe("open");

    await db.queryAsUser(OWNER, `SELECT public.rpc_resolve_discrepancy($1, $2, true, 'Approved write-off', 's6_disc_adj')`, [hhId, disc.id]);
    expect(await getCustodyBal(APPROVER_1)).toBe(12000);

    // Upgrade household to Family (7 users) before inviting a 4th member, since Pro allows up to 3 users
    await db.pg.query(
      `UPDATE public.household_subscriptions SET plan_code = 'family_plus', status = 'active' WHERE household_id = $1`,
      [hhId]
    );

    // Tokenized invitation acceptance
    const invToken = (
      await db.queryAsUser<{ token: string }>(
        OWNER,
        `INSERT INTO public.household_invitations (household_id, email, role, invited_by)
         VALUES ($1, 'david@hh.test', 'member', $2) RETURNING token`,
        [hhId, OWNER]
      )
    ).rows[0]!.token;

    const joinedHhId = (
      await db.queryAsUser<{ id: string }>(INVITEE, `SELECT public.rpc_accept_invitation($1) AS id`, [invToken])
    ).rows[0]!.id;
    expect(joinedHhId).toBe(hhId);

    const memberCheck = await db.pg.query<{ role: string; status: string }>(
      `SELECT role, status FROM public.household_members WHERE household_id = $1 AND user_id = $2`,
      [hhId, INVITEE]
    );
    expect(memberCheck.rows[0]?.role).toBe("member");
    expect(memberCheck.rows[0]?.status).toBe("active");

    await assertLedgerBalanced();
  });
});
