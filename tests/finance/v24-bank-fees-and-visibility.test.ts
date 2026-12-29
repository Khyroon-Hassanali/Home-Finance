import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";
import {
  getHiddenSectionsForRole,
  isSectionVisible,
  normalizeHiddenFeatures,
} from "@/lib/household/visibility";

const OWNER_A = "50000000-0000-0000-0000-000000000001";

describe("Role-based Sidebar Visibility", () => {
  it("normalizes role_hidden_sections and computes visibility per role cleanly", () => {
    const hf = normalizeHiddenFeatures({
      hide_crypto: true,
      hidden_sections: ["reports", "invalid_key"],
      role_hidden_sections: {
        viewer: ["expenses", "debts"],
        member: ["accounts", "bad_section"],
        owner: ["accounts"], // ignored: owners cannot be hidden from
      },
    });

    expect(hf.hide_crypto).toBe(true);
    expect(hf.hidden_sections).toEqual(["reports"]);
    expect(hf.role_hidden_sections).toEqual({
      viewer: ["expenses", "debts"],
      member: ["accounts"],
    });

    // Super admin sees everything
    expect(getHiddenSectionsForRole(hf, "viewer", true)).toEqual([]);
    expect(isSectionVisible({ isSuperAdmin: true, hiddenFeatures: hf }, "expenses", "viewer")).toBe(true);

    // Viewer sees union of global hidden_sections + viewer-specific hidden sections
    expect(getHiddenSectionsForRole(hf, "viewer", false).sort()).toEqual([
      "debts",
      "expenses",
      "reports",
    ]);
    expect(isSectionVisible({ isSuperAdmin: false, hiddenFeatures: hf }, "accounts", "member")).toBe(false);
    expect(isSectionVisible({ isSuperAdmin: false, hiddenFeatures: hf }, "accounts", "approver")).toBe(true);
  });
});

describe("Migration 0024: Automated Bank Monthly Charges", () => {
  let db: TestDb;
  let hhId: string;
  let bankMidId: string;
  let bankEndId: string;
  let bankDisabledId: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.seedUser(OWNER_A, "Alice Bank", "alice24@vellum.test");

    hhId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_create_household('Bank Fee Home', 'TZS', 1, 25) AS id`
      )
    ).rows[0]!.id;

    bankMidId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_create_financial_account($1, 'CRDB Main', 'bank', 'TZS', 200000) AS id`,
        [hhId]
      )
    ).rows[0]!.id;

    bankEndId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_create_financial_account($1, 'NMB Savings', 'bank', 'TZS', 100000) AS id`,
        [hhId]
      )
    ).rows[0]!.id;

    bankDisabledId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `SELECT public.rpc_create_financial_account($1, 'Cash Wallet', 'cash_in_hand', 'TZS', 50000) AS id`,
        [hhId]
      )
    ).rows[0]!.id;

    await db.queryAsUser(
      OWNER_A,
      `UPDATE public.financial_accounts
       SET monthly_fee_enabled = true, monthly_fee_amount = 15000, monthly_fee_day = 15, monthly_fee_description = 'CRDB monthly fee'
       WHERE id = $1`,
      [bankMidId]
    );

    await db.queryAsUser(
      OWNER_A,
      `UPDATE public.financial_accounts
       SET monthly_fee_enabled = true, monthly_fee_amount = 5000, monthly_fee_day = 31, monthly_fee_description = 'NMB month-end fee'
       WHERE id = $1`,
      [bankEndId]
    );
  }, 30000);

  afterAll(async () => {
    await db?.close();
  });

  it("does not deduct before due day, deducts once on due day, clamps day 31 in Feb, and never double-charges", async () => {
    // 1. Before day 15 -> 0 charges
    const rEarly = await db.queryAsUser<{ res: { processed_count: number } }>(
      OWNER_A,
      `SELECT public.rpc_process_due_bank_monthly_fees($1, '2026-12-10'::date) AS res`,
      [hhId]
    );
    expect(rEarly.rows[0]!.res.processed_count).toBe(0);

    // 2. On day 15 -> CRDB deducted (15,000), NMB (day 31) NOT yet
    const rMid = await db.queryAsUser<{ res: { processed_count: number } }>(
      OWNER_A,
      `SELECT public.rpc_process_due_bank_monthly_fees($1, '2026-12-15'::date) AS res`,
      [hhId]
    );
    expect(rMid.rows[0]!.res.processed_count).toBe(1);

    const crdbBal = await db.queryAsUser<{ bal: string }>(
      OWNER_A,
      `SELECT la.cached_balance::text AS bal
       FROM public.financial_accounts fa
       JOIN public.ledger_accounts la ON la.id = fa.ledger_account_id
       WHERE fa.id = $1`,
      [bankMidId]
    );
    expect(Number(crdbBal.rows[0]!.bal)).toBe(185000);

    // 3. Calling again on day 20 in same month -> 0 duplicate charges
    const rDup = await db.queryAsUser<{ res: { processed_count: number } }>(
      OWNER_A,
      `SELECT public.rpc_process_due_bank_monthly_fees($1, '2026-12-20'::date) AS res`,
      [hhId]
    );
    expect(rDup.rows[0]!.res.processed_count).toBe(0);

    // 4. Verify balanced double-entry & notification
    const expRow = await db.pg.query<{ transaction_id: string; category: string; amount: string }>(
      `SELECT transaction_id, category, amount::text FROM public.expenses WHERE household_id = $1 AND payment_method = 'bank_auto_fee'`,
      [hhId]
    );
    expect(expRow.rows).toHaveLength(1);
    expect(expRow.rows[0]!.category).toBe("Bank Fees");
    expect(Number(expRow.rows[0]!.amount)).toBe(15000);

    const netSum = await db.pg.query<{ net: string }>(
      `SELECT COALESCE(SUM(signed_amount), 0)::text AS net FROM public.ledger_entries WHERE transaction_id = $1`,
      [expRow.rows[0]!.transaction_id]
    );
    expect(Number(netSum.rows[0]!.net)).toBe(0);

    const notifCount = await db.pg.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM public.notifications WHERE household_id = $1 AND category = 'bank_monthly_fee'`,
      [hhId]
    );
    expect(Number(notifCount.rows[0]!.cnt)).toBe(1);

    // 5. Non-leap Feb 28 clamps day 31 and charges BOTH enabled accounts for 2027-02 (disabled untouched)
    const rFeb = await db.queryAsUser<{ res: { processed_count: number } }>(
      OWNER_A,
      `SELECT public.rpc_process_due_bank_monthly_fees($1, '2027-02-28'::date) AS res`,
      [hhId]
    );
    expect(rFeb.rows[0]!.res.processed_count).toBe(2);

    const nmbBal = await db.queryAsUser<{ bal: string }>(
      OWNER_A,
      `SELECT la.cached_balance::text AS bal
       FROM public.financial_accounts fa
       JOIN public.ledger_accounts la ON la.id = fa.ledger_account_id
       WHERE fa.id = $1`,
      [bankEndId]
    );
    expect(Number(nmbBal.rows[0]!.bal)).toBe(95000);

    const cashBal = await db.queryAsUser<{ bal: string }>(
      OWNER_A,
      `SELECT la.cached_balance::text AS bal
       FROM public.financial_accounts fa
       JOIN public.ledger_accounts la ON la.id = fa.ledger_account_id
       WHERE fa.id = $1`,
      [bankDisabledId]
    );
    expect(Number(cashBal.rows[0]!.bal)).toBe(50000);
  });
});
