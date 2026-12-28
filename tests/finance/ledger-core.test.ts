import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";

const USER_A = "11111111-1111-4111-8111-111111111111";

describe("Core Double-Entry Ledger Engine (PostgreSQL)", () => {
  let db: TestDb;
  let householdId: string;

  beforeEach(async () => {
    db = await createTestDb();
    await db.seedUser(USER_A, "Amina Juma", "amina@example.com");
    const res = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_create_household('Juma Household', 'TZS', 1, 25) AS id`
    );
    householdId = res.rows[0]!.id;
  });

  afterEach(async () => {
    await db.close();
  });

  it("maintains strict double-entry balance invariance across opening balance, income, and reversal", async () => {
    const accRes = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_create_financial_account($1, 'CRDB Bank', 'bank', 'TZS', 500000, NULL, 'Primary', 'open_crdb_1') AS id`,
      [householdId]
    );
    const crdbId = accRes.rows[0]!.id;

    const incRes = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_record_income($1, $2, 1200000, 'TZS', 'Monthly salary', now(), 'sal_dec_1') AS id`,
      [householdId, crdbId]
    );
    const incTxId = incRes.rows[0]!.id;

    // Verify account balance = 1,700,000
    const bal1 = await db.pg.query<{ cached_balance: string; ledger_account_id: string }>(
      `SELECT la.cached_balance, fa.ledger_account_id
       FROM public.financial_accounts fa
       JOIN public.ledger_accounts la ON la.id = fa.ledger_account_id
       WHERE fa.id = $1`,
      [crdbId]
    );
    expect(Number(bal1.rows[0]!.cached_balance)).toBe(1700000);

    // Reverse salary transaction cleanly
    await db.queryAsUser(
      USER_A,
      `SELECT public.rpc_reverse_transaction($1, $2, 'Entered twice by mistake', 'rev_sal_dec_1')`,
      [householdId, incTxId]
    );

    const bal2 = await db.pg.query<{ cached_balance: string }>(
      `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`,
      [bal1.rows[0]!.ledger_account_id]
    );
    expect(Number(bal2.rows[0]!.cached_balance)).toBe(500000);

    // Original tx status is now reversed, NOT deleted
    const origStatus = await db.pg.query<{ status: string }>(
      `SELECT status FROM public.ledger_transactions WHERE id = $1`,
      [incTxId]
    );
    expect(origStatus.rows[0]!.status).toBe("reversed");

    // Global ledger invariant: SUM(signed_amount) = 0 per currency across ALL entries
    const inv = await db.pg.query<{ currency: string; net: string }>(
      `SELECT currency, SUM(signed_amount) AS net
       FROM public.ledger_entries
       WHERE household_id = $1
       GROUP BY currency`,
      [householdId]
    );
    for (const row of inv.rows) {
      expect(Number(row.net)).toBe(0);
    }
  });

  it("enforces append-only immutability on ledger_transactions, ledger_entries, and audit_logs", async () => {
    const accRes = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_create_financial_account($1, 'NMB Bank', 'bank', 'TZS', 250000, NULL, NULL, 'open_nmb') AS id`,
      [householdId]
    );
    expect(accRes.rows[0]!.id).toBeTruthy();

    await expect(
      db.pg.query(`DELETE FROM public.ledger_transactions WHERE household_id = $1`, [householdId])
    ).rejects.toThrow(/cannot be deleted/i);

    await expect(
      db.pg.query(`UPDATE public.ledger_transactions SET amount = 999999 WHERE household_id = $1`, [householdId])
    ).rejects.toThrow(/immutable/i);

    await expect(
      db.pg.query(`DELETE FROM public.ledger_entries WHERE household_id = $1`, [householdId])
    ).rejects.toThrow(/append-only/i);

    await expect(
      db.pg.query(`DELETE FROM public.audit_logs WHERE household_id = $1`, [householdId])
    ).rejects.toThrow(/append-only/i);
  });

  it("Scenario 7: handles multi-currency TZS/USD FX conversions with fee and segregates crypto", async () => {
    const usdRes = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_create_financial_account($1, 'USD Bank', 'bank', 'USD', 500, NULL, NULL, 'open_usd') AS id`,
      [householdId]
    );
    const tzsRes = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_create_financial_account($1, 'TZS Bank', 'bank', 'TZS', 100000, NULL, NULL, 'open_tzs') AS id`,
      [householdId]
    );
    const btcRes = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_create_financial_account($1, 'Ledger BTC', 'crypto', 'BTC', 0.25, NULL, NULL, 'open_btc') AS id`,
      [householdId]
    );

    const ledgers = await db.pg.query<{ id: string; ledger_account_id: string; currency: string }>(
      `SELECT id, ledger_account_id, currency FROM public.financial_accounts WHERE id = ANY($1::uuid[])`,
      [[usdRes.rows[0]!.id, tzsRes.rows[0]!.id, btcRes.rows[0]!.id]]
    );
    const usdLedger = ledgers.rows.find((r) => r.currency === "USD")!.ledger_account_id;
    const tzsLedger = ledgers.rows.find((r) => r.currency === "TZS")!.ledger_account_id;
    const btcLedger = ledgers.rows.find((r) => r.currency === "BTC")!.ledger_account_id;

    // Cross-currency without rate must fail
    await expect(
      db.queryAsUser(
        USER_A,
        `SELECT public.rpc_transfer_accounts($1, $2, $3, 100, NULL, 0, 'fx_conversion', 'Bad FX', 'fx_bad')`,
        [householdId, usdLedger, tzsLedger]
      )
    ).rejects.toThrow(/exchange rate/i);

    // Convert 100 USD -> TZS at 2,500 with 5 USD fee
    await db.queryAsUser(
      USER_A,
      `SELECT public.rpc_transfer_accounts($1, $2, $3, 100, 2500, 5, 'fx_conversion', 'USD to TZS exchange', 'fx_good_1')`,
      [householdId, usdLedger, tzsLedger]
    );

    const balances = await db.pg.query<{ id: string; cached_balance: string }>(
      `SELECT id, cached_balance FROM public.ledger_accounts WHERE id = ANY($1::uuid[])`,
      [[usdLedger, tzsLedger, btcLedger]]
    );
    const balMap = Object.fromEntries(balances.rows.map((r) => [r.id, Number(r.cached_balance)]));
    expect(balMap[usdLedger]).toBe(395); // 500 - 100 - 5 fee
    expect(balMap[tzsLedger]).toBe(350000); // 100,000 + 250,000
    expect(balMap[btcLedger]).toBe(0.25); // untouched crypto quantity

    // Verify per-currency ledger sums equal ZERO
    const inv = await db.pg.query<{ currency: string; net: string }>(
      `SELECT currency, SUM(signed_amount) AS net FROM public.ledger_entries WHERE household_id = $1 GROUP BY currency`,
      [householdId]
    );
    expect(inv.rows.length).toBeGreaterThanOrEqual(3);
    for (const row of inv.rows) {
      expect(Number(row.net)).toBe(0);
    }
  });

  it("Scenario 8: prevents duplicate transactions using idempotency keys", async () => {
    const accRes = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_create_financial_account($1, 'Cash Box', 'cash_in_hand', 'TZS', 0, NULL, NULL, 'open_box') AS id`,
      [householdId]
    );
    const accId = accRes.rows[0]!.id;

    const first = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_record_income($1, $2, 300000, 'TZS', 'Bonus', now(), 'idem_bonus_1') AS id`,
      [householdId, accId]
    );
    const second = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_record_income($1, $2, 300000, 'TZS', 'Bonus', now(), 'idem_bonus_1') AS id`,
      [householdId, accId]
    );

    expect(second.rows[0]!.id).toBe(first.rows[0]!.id);

    const bal = await db.pg.query<{ cached_balance: string }>(
      `SELECT la.cached_balance FROM public.financial_accounts fa JOIN public.ledger_accounts la ON la.id = fa.ledger_account_id WHERE fa.id = $1`,
      [accId]
    );
    expect(Number(bal.rows[0]!.cached_balance)).toBe(300000);
  });

  it("Scenario 9: prevents overdraft and keeps balances consistent across sequential rapid transfers", async () => {
    const srcRes = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_create_financial_account($1, 'Source', 'bank', 'TZS', 100000, NULL, NULL, 'open_src') AS id`,
      [householdId]
    );
    const dstRes = await db.queryAsUser<{ id: string }>(
      USER_A,
      `SELECT public.rpc_create_financial_account($1, 'Dest', 'cash_in_hand', 'TZS', 0, NULL, NULL, 'open_dst') AS id`,
      [householdId]
    );
    const rows = await db.pg.query<{ id: string; ledger_account_id: string }>(
      `SELECT id, ledger_account_id FROM public.financial_accounts WHERE id = ANY($1::uuid[])`,
      [[srcRes.rows[0]!.id, dstRes.rows[0]!.id]]
    );
    const srcL = rows.rows.find((r) => r.id === srcRes.rows[0]!.id)!.ledger_account_id;
    const dstL = rows.rows.find((r) => r.id === dstRes.rows[0]!.id)!.ledger_account_id;

    // First transfer of 70,000 succeeds
    await db.queryAsUser(
      USER_A,
      `SELECT public.rpc_transfer_accounts($1, $2, $3, 70000, NULL, 0, 'account_transfer', 'Move 1', 'mv_1')`,
      [householdId, srcL, dstL]
    );

    // Second transfer of 70,000 MUST fail (only 30,000 left)
    await expect(
      db.queryAsUser(
        USER_A,
        `SELECT public.rpc_transfer_accounts($1, $2, $3, 70000, NULL, 0, 'account_transfer', 'Move 2', 'mv_2')`,
        [householdId, srcL, dstL]
      )
    ).rejects.toThrow(/Insufficient balance/i);

    const check = await db.pg.query<{ cached_balance: string; id: string }>(
      `SELECT id, cached_balance FROM public.ledger_accounts WHERE id = ANY($1::uuid[])`,
      [[srcL, dstL]]
    );
    const total = check.rows.reduce((sum, r) => sum + Number(r.cached_balance), 0);
    expect(total).toBe(100000);
  });
});
