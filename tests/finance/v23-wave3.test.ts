import { createHash } from "node:crypto";
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";
import { answerHouseholdQuestion, type HouseholdQaSnapshot } from "@/lib/ai/household-qa";
import { parseQuickLogMessage } from "@/lib/finance/quick-log-parser";

const OWNER_A = "40000000-0000-0000-0000-000000000001";
const OWNER_B = "40000000-0000-0000-0000-000000000002";

const SAMPLE_SNAPSHOT: HouseholdQaSnapshot = {
  baseCurrency: "TZS",
  liquidAccountsTotal: 1500000,
  cashPoolTotal: 400000,
  envelopesTotal: 750000,
  savingsTotal: 3000000,
  debtsOwedTotal: 600000,
  debtsReceivableTotal: 100000,
  netWorth: 5150000,
  spend30d: 1000000,
  income30d: 2000000,
  envelopes: [
    { name: "Groceries", balance: 300000, target: 500000, priority: "essential" },
    { name: "Transport", balance: 200000, target: 200000, priority: "essential" },
    { name: "Rent", balance: 250000, target: 800000, priority: "essential" },
  ],
  expenses30d: [
    {
      description: "Weekly shop",
      merchant: "Shoppers Plaza",
      category: "Food",
      envelopeName: "Groceries",
      amountBase: 650000,
    },
    {
      description: "Fuel refill",
      merchant: "TotalEnergies",
      category: "Fuel",
      envelopeName: "Transport",
      amountBase: 350000,
    },
  ],
  upcomingBills: [
    { name: "Internet Fiber", amountBase: 90000, nextDueDate: "2027-01-05", frequency: "monthly" },
    { name: "Water Utility", amountBase: 40000, nextDueDate: "2027-01-12", frequency: "monthly" },
  ],
  debts: [
    { name: "Credit Card", direction: "owed_by_us", balanceBase: 600000, apr: 22 },
    { name: "Friend Loan", direction: "owed_to_us", balanceBase: 100000, apr: 0 },
  ],
};

describe("Wave 3 Pure Engines: Ask Vellum Q&A & Quick-Log Bot Parser", () => {
  it("answers affordability, spending, shortfalls, bills, debts, and net worth accurately", () => {
    const affordYes = answerHouseholdQuestion("Can we afford 200,000 from Groceries?", SAMPLE_SNAPSHOT);
    expect(affordYes.answer.toLowerCase()).toContain("yes");
    expect(affordYes.suggestedRoute).toBe("/envelopes");

    const affordNo = answerHouseholdQuestion("Can we afford 500,000 from Groceries?", SAMPLE_SNAPSHOT);
    expect(affordNo.answer.toLowerCase()).toContain("not from");

    const spend = answerHouseholdQuestion("How much did we spend this month?", SAMPLE_SNAPSHOT);
    expect(spend.answer).toContain("1,000,000");
    expect(spend.answer).toContain("Shoppers Plaza");

    const shortfalls = answerHouseholdQuestion("Which envelopes are underfunded?", SAMPLE_SNAPSHOT);
    expect(shortfalls.answer).toContain("2 underfunded");
    expect(shortfalls.answer).toContain("Rent");

    const bills = answerHouseholdQuestion("What bills are due soon?", SAMPLE_SNAPSHOT);
    expect(bills.answer).toContain("Internet Fiber");

    const debts = answerHouseholdQuestion("How much debt do we owe?", SAMPLE_SNAPSHOT);
    expect(debts.answer).toContain("600,000");
    expect(debts.answer).toContain("22% APR");

    const nw = answerHouseholdQuestion("What is our net worth and runway?", SAMPLE_SNAPSHOT);
    expect(nw.answer).toContain("5,150,000");
    expect(nw.answer).toContain("3.0 months");
  });

  it("parses shorthand chat commands, currency prefixes, hashtags, and SMS alerts", () => {
    const s1 = parseQuickLogMessage("78000 groceries shoppers #weekly #Food", "TZS");
    expect(s1).not.toBeNull();
    expect(s1?.amount).toBe(78000);
    expect(s1?.currency).toBe("TZS");
    expect(s1?.keyword).toBe("groceries");
    expect(s1?.tags).toEqual(["weekly", "food"]);

    const s2 = parseQuickLogMessage("USD 25.50 uber airport #travel", "TZS");
    expect(s2?.amount).toBe(25.5);
    expect(s2?.currency).toBe("USD");
    expect(s2?.tags).toEqual(["travel"]);

    const sms = parseQuickLogMessage(
      "RL4829KJF1 Confirmed. TZS 45,000 paid to SHOPPERS PLAZA on 29/12/2026. New balance TZS 500,000.",
      "TZS"
    );
    expect(sms?.source).toBe("sms");
    expect(sms?.amount).toBe(45000);
    expect(sms?.currency).toBe("TZS");

    expect(parseQuickLogMessage("hello there no numbers", "TZS")).toBeNull();
  });
});

describe("Wave 3 Database Migration 0023: Referrals & Quick-Log Bot RPC", () => {
  let db: TestDb;
  let hhA: string;
  let hhB: string;
  let bankAcctA: string;
  let envGroceriesA: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.seedUser(OWNER_A, "Alice Referrer", "alice@vellum.test");
    await db.seedUser(OWNER_B, "Bob Referred", "bob@vellum.test");

    const resA = await db.queryAsUser<{ rpc_create_household: string }>(
      OWNER_A,
      `SELECT public.rpc_create_household('Household A', 'TZS', 1, 25)`
    );
    hhA = resA.rows[0]!.rpc_create_household;

    const resB = await db.queryAsUser<{ rpc_create_household: string }>(
      OWNER_B,
      `SELECT public.rpc_create_household('Household B', 'TZS', 1, 25)`
    );
    hhB = resB.rows[0]!.rpc_create_household;

    const acctRes = await db.queryAsUser<{ rpc_create_financial_account: string }>(
      OWNER_A,
      `SELECT public.rpc_create_financial_account($1, 'CRDB Main', 'bank', 'TZS', 500000)`,
      [hhA]
    );
    bankAcctA = acctRes.rows[0]!.rpc_create_financial_account;

    const envRes = await db.queryAsUser<{ rpc_create_envelope: string }>(
      OWNER_A,
      `SELECT public.rpc_create_envelope($1, 'Groceries', 'TZS', 'monthly', 'essential', 200000)`,
      [hhA]
    );
    envGroceriesA = envRes.rows[0]!.rpc_create_envelope;
  }, 30000);

  afterAll(async () => {
    await db.close();
  });

  it("generates deterministic household referral codes and credits both households +30 days", async () => {
    const codeRes1 = await db.queryAsUser<{ rpc_get_or_create_referral_code: string }>(
      OWNER_A,
      `SELECT public.rpc_get_or_create_referral_code($1)`,
      [hhA]
    );
    const code = codeRes1.rows[0]!.rpc_get_or_create_referral_code;
    expect(code).toMatch(/^VLM-[A-Z0-9]{6}$/);

    const codeRes2 = await db.queryAsUser<{ rpc_get_or_create_referral_code: string }>(
      OWNER_A,
      `SELECT public.rpc_get_or_create_referral_code($1)`,
      [hhA]
    );
    expect(codeRes2.rows[0]!.rpc_get_or_create_referral_code).toBe(code);

    // Self-referral must fail
    await expect(
      db.queryAsUser(OWNER_A, `SELECT public.rpc_redeem_referral_code($1, $2)`, [code, hhA])
    ).rejects.toThrow(/own household/i);

    const beforeA = await db.pg.query<{ trial_ends_at: string }>(
      `SELECT trial_ends_at FROM public.household_subscriptions WHERE household_id = $1`,
      [hhA]
    );
    const beforeB = await db.pg.query<{ trial_ends_at: string }>(
      `SELECT trial_ends_at FROM public.household_subscriptions WHERE household_id = $1`,
      [hhB]
    );

    const redeemRes = await db.queryAsUser<{ rpc_redeem_referral_code: boolean }>(
      OWNER_B,
      `SELECT public.rpc_redeem_referral_code($1, $2)`,
      [code.toLowerCase(), hhB]
    );
    expect(redeemRes.rows[0]!.rpc_redeem_referral_code).toBe(true);

    const afterA = await db.pg.query<{ trial_ends_at: string }>(
      `SELECT trial_ends_at FROM public.household_subscriptions WHERE household_id = $1`,
      [hhA]
    );
    const afterB = await db.pg.query<{ trial_ends_at: string }>(
      `SELECT trial_ends_at FROM public.household_subscriptions WHERE household_id = $1`,
      [hhB]
    );

    const deltaDaysA =
      (new Date(afterA.rows[0]!.trial_ends_at).getTime() -
        new Date(beforeA.rows[0]!.trial_ends_at).getTime()) /
      86_400_000;
    const deltaDaysB =
      (new Date(afterB.rows[0]!.trial_ends_at).getTime() -
        new Date(beforeB.rows[0]!.trial_ends_at).getTime()) /
      86_400_000;

    expect(Math.round(deltaDaysA)).toBe(30);
    expect(Math.round(deltaDaysB)).toBe(30);

    // Double redemption by same referred household must fail
    await expect(
      db.queryAsUser(OWNER_B, `SELECT public.rpc_redeem_referral_code($1, $2)`, [code, hhB])
    ).rejects.toThrow(/already redeemed/i);
  });

  it("enforces bot_integrations RLS isolation and posts idempotent balanced expenses via rpc_bot_record_expense", async () => {
    const plainToken = "vlm_bot_testtoken_1234567890abcdef";
    const tokenHash = createHash("sha256").update(plainToken).digest("hex");

    const insertRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `INSERT INTO public.bot_integrations (household_id, user_id, platform, label, api_token_hash, default_account_id)
       VALUES ($1, $2, 'telegram', 'Alice TG', $3, $4)
       RETURNING id`,
      [hhA, OWNER_A, tokenHash, bankAcctA]
    );
    const botId = insertRes.rows[0]!.id;

    // User B cannot view or delete User A's bot token
    const bView = await db.queryAsUser(OWNER_B, `SELECT id FROM public.bot_integrations`);
    expect(bView.rows).toHaveLength(0);
    await db.queryAsUser(OWNER_B, `DELETE FROM public.bot_integrations WHERE id = $1`, [botId]);
    const aStillThere = await db.queryAsUser(OWNER_A, `SELECT id FROM public.bot_integrations`);
    expect(aStillThere.rows).toHaveLength(1);

    // Invalid token rejected
    await expect(
      db.pg.query(
        `SELECT public.rpc_bot_record_expense('bad_hash', 10000, 'TZS', 'Hack', NULL, NULL, NULL, '{}'::text[], NULL)`
      )
    ).rejects.toThrow(/Invalid or revoked/i);

    // Valid token records balanced double-entry expense + tags
    const res1 = await db.pg.query<{ rpc_bot_record_expense: { expense_id: string; transaction_id: string; deduplicated: boolean } }>(
      `SELECT public.rpc_bot_record_expense($1, 45000, 'TZS', 'Fresh fruit', $2, 'Shoppers', 'Groceries', ARRAY['weekly', 'bot'], 'tg-msg-1')`,
      [tokenHash, envGroceriesA]
    );
    expect(res1.rows[0]!.rpc_bot_record_expense.deduplicated).toBe(false);
    expect(res1.rows[0]!.rpc_bot_record_expense.expense_id).toBeTruthy();

    // Idempotent retry returns deduplicated=true without creating duplicate entry
    const res2 = await db.pg.query<{ rpc_bot_record_expense: { expense_id: string; deduplicated: boolean } }>(
      `SELECT public.rpc_bot_record_expense($1, 45000, 'TZS', 'Fresh fruit', $2, 'Shoppers', 'Groceries', ARRAY['weekly', 'bot'], 'tg-msg-1')`,
      [tokenHash, envGroceriesA]
    );
    expect(res2.rows[0]!.rpc_bot_record_expense.deduplicated).toBe(true);
    expect(res2.rows[0]!.rpc_bot_record_expense.expense_id).toBe(
      res1.rows[0]!.rpc_bot_record_expense.expense_id
    );

    const txSum = await db.pg.query<{ net: string }>(
      `SELECT COALESCE(SUM(signed_amount), 0)::text AS net FROM public.ledger_entries WHERE transaction_id = $1`,
      [res1.rows[0]!.rpc_bot_record_expense.transaction_id]
    );
    expect(Number(txSum.rows[0]!.net)).toBe(0);

    const tagsRes = await db.pg.query<{ tag: string }>(
      `SELECT tag FROM public.transaction_tags WHERE transaction_id = $1 ORDER BY tag`,
      [res1.rows[0]!.rpc_bot_record_expense.transaction_id]
    );
    expect(tagsRes.rows.map((r) => r.tag)).toEqual(["bot", "weekly"]);
  });
});
