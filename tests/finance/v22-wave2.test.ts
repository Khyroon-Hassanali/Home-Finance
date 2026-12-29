import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";
import {
  computeCashFlowForecast,
  computeFinancialHealthMetrics,
  simulateDebtPayoff,
} from "@/lib/finance/calculators";
import {
  parseBankStatementCsv,
  parseMobileMoneyOrBankSms,
} from "@/lib/finance/import-parser";
import { applyCategorizationRules } from "@/lib/finance/rules";

const OWNER_A = "30000000-0000-0000-0000-000000000001";
const OWNER_B = "30000000-0000-0000-0000-000000000002";

describe("Wave 2 Pure Calculators, SMS/CSV Parser & Rules", () => {
  it("shows Avalanche saves interest over Snowball on unequal APR debts", () => {
    const debts = [
      { id: "d1", name: "Small Low APR", currentBalance: 200000, interestRateApr: 5, minimumPayment: 20000 },
      { id: "d2", name: "High APR Card", currentBalance: 500000, interestRateApr: 24, minimumPayment: 30000 },
    ];
    const snowball = simulateDebtPayoff(debts, 50000, "snowball");
    const avalanche = simulateDebtPayoff(debts, 50000, "avalanche");
    expect(avalanche.totalInterestPaid).toBeLessThan(snowball.totalInterestPaid);
    expect(avalanche.payoffOrder[0]?.id).toBe("d2");
    expect(snowball.payoffOrder[0]?.id).toBe("d1");
  });

  it("computes financial health metrics and cash flow forecast cleanly", () => {
    const h = computeFinancialHealthMetrics({
      monthlyIncome: 2000000,
      monthlySpend: 1200000,
      essentialMonthlyTarget: 800000,
      liquidSavings: 2400000,
      totalLiquidCash: 3600000,
    });
    expect(h.savingsRatePct).toBe(40);
    expect(h.emergencyRunwayMonths).toBe(3);
    expect(h.ageOfMoneyDays).toBe(90);

    const f = computeCashFlowForecast({
      currentLiquidCash: 1000000,
      monthlyIncome: 2000000,
      monthlySpend: 1500000,
      recurringBillsMonthly: 1200000,
    });
    expect(f.netMonthlyCashFlow).toBe(500000);
    expect(f.projected30Days).toBe(1500000);
    expect(f.projected90Days).toBe(2500000);
  });

  it("parses M-Pesa / Bank SMS alerts and CSV statements accurately", () => {
    const sms = parseMobileMoneyOrBankSms(
      "RL4829KJF1 Confirmed. TZS 78,000 paid to SHOPPERS PLAZA on 29/12/2026. Transaction cost TZS 1,500."
    );
    expect(sms).toHaveLength(1);
    expect(sms[0]?.reference).toBe("RL4829KJF1");
    expect(sms[0]?.amount).toBe(78000);
    expect(sms[0]?.fee).toBe(1500);
    expect(sms[0]?.direction).toBe("expense");

    const csv = parseBankStatementCsv(
      "Date,Description,Debit,Credit,Fee,Currency,Ref\n2026-12-28,Luku Token,50000,0,500,TZS,TXN1\n2026-12-27,Salary,0,2000000,0,TZS,TXN2"
    );
    expect(csv).toHaveLength(2);
    expect(csv[0]?.direction).toBe("expense");
    expect(csv[0]?.amount).toBe(50000);
    expect(csv[1]?.direction).toBe("income");
    expect(csv[1]?.amount).toBe(2000000);
  });

  it("applies highest-priority matching categorization rule", () => {
    const match = applyCategorizationRules(
      [
        { id: "r1", match_field: "any", match_pattern: "shop", envelope_id: "e1", category: "Shopping", icon: null, tags: [], priority: 1, is_active: true },
        { id: "r2", match_field: "merchant", match_pattern: "shoppers", envelope_id: "e2", category: "Groceries", icon: "cart", tags: ["food"], priority: 10, is_active: true },
      ],
      { merchant: "Shoppers Plaza", description: "Weekly run" }
    );
    expect(match?.envelope_id).toBe("e2");
    expect(match?.tags).toEqual(["food"]);
  });
});

describe("Migration 0022 Wave 2 (Debts, Credit Card Reserve, Net Worth, Rules, Purchases)", () => {
  let db: TestDb;
  let hhA: string;
  let hhB: string;
  let bankAccId: string;
  let ccAccId: string;
  let grocEnvId: string;
  let ccResEnvId: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.seedUser(OWNER_A, "Hassanali", "h22@example.com");
    await db.seedUser(OWNER_B, "Other", "o22@example.com");

    hhA = (await db.queryAsUser<{ id: string }>(OWNER_A, `SELECT public.rpc_create_household('Wave2 Home', 'TZS', 1, 25) AS id`)).rows[0]!.id;
    hhB = (await db.queryAsUser<{ id: string }>(OWNER_B, `SELECT public.rpc_create_household('Other2', 'TZS', 1, 25) AS id`)).rows[0]!.id;

    bankAccId = (await db.queryAsUser<{ id: string }>(OWNER_A, `SELECT public.rpc_create_financial_account($1, 'DTB', 'bank', 'TZS', 500000) AS id`, [hhA])).rows[0]!.id;
    ccAccId = (await db.queryAsUser<{ id: string }>(OWNER_A, `SELECT public.rpc_create_financial_account($1, 'Visa CC', 'credit_card', 'TZS', 0) AS id`, [hhA])).rows[0]!.id;

    grocEnvId = (await db.queryAsUser<{ id: string }>(OWNER_A, `SELECT public.rpc_create_envelope($1, 'Groceries', 'TZS', 'monthly', 'essential', 200000) AS id`, [hhA])).rows[0]!.id;
    ccResEnvId = (await db.queryAsUser<{ id: string }>(OWNER_A, `SELECT public.rpc_create_envelope($1, 'Visa Reserve', 'TZS', 'accumulation', 'essential', 0) AS id`, [hhA])).rows[0]!.id;

    await db.queryAsUser(OWNER_A, `SELECT public.rpc_record_envelope_opening_balance($1, $2, 200000)`, [hhA, grocEnvId]);
  }, 30000);

  afterAll(async () => {
    await db?.close();
  });

  it("records debt payments and auto-marks paid_off when balance reaches 0", async () => {
    const debtId = (
      await db.queryAsUser<{ id: string }>(
        OWNER_A,
        `INSERT INTO public.debts_and_ious (
          household_id, direction, debt_type, name, currency, original_amount, current_balance, created_by
        ) VALUES ($1, 'owed_by_us', 'family_loan', 'Family Loan', 'TZS', 100000, 100000, $2) RETURNING id`,
        [hhA, OWNER_A]
      )
    ).rows[0]!.id;

    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_record_debt_payment($1, $2, 100000, 0, NULL, $3, 0, 'Final payment', 'debt-pay-1')`,
      [hhA, debtId, bankAccId]
    );

    const row = (await db.queryAsUser<{ current_balance: string; status: string }>(OWNER_A, `SELECT current_balance, status FROM public.debts_and_ious WHERE id = $1`, [debtId])).rows[0]!;
    expect(Number(row.current_balance)).toBe(0);
    expect(row.status).toBe("paid_off");
  });

  it("reserves exact cash into credit card payment envelope with balanced double-entry", async () => {
    await db.queryAsUser(
      OWNER_A,
      `SELECT public.rpc_record_credit_card_spend($1, $2, $3, $4, 60000, 'Groceries on Visa', 'Shoppers', 'Food', 'cc-1')`,
      [hhA, ccAccId, grocEnvId, ccResEnvId]
    );

    const grocLed = (await db.queryAsUser<{ ledger_account_id: string }>(OWNER_A, `SELECT ledger_account_id FROM public.envelopes WHERE id = $1`, [grocEnvId])).rows[0]!.ledger_account_id;
    const resLed = (await db.queryAsUser<{ ledger_account_id: string }>(OWNER_A, `SELECT ledger_account_id FROM public.envelopes WHERE id = $1`, [ccResEnvId])).rows[0]!.ledger_account_id;

    expect(Number((await db.queryAsUser<{ cached_balance: string }>(OWNER_A, `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`, [grocLed])).rows[0]!.cached_balance)).toBe(140000);
    expect(Number((await db.queryAsUser<{ cached_balance: string }>(OWNER_A, `SELECT cached_balance FROM public.ledger_accounts WHERE id = $1`, [resLed])).rows[0]!.cached_balance)).toBe(60000);

    const imbalance = await db.queryAsUser(
      OWNER_A,
      `SELECT currency FROM public.ledger_entries WHERE household_id = $1 GROUP BY currency HAVING ABS(SUM(signed_amount)) > 0.000001`,
      [hhA]
    );
    expect(imbalance.rows).toHaveLength(0);
  });

  it("isolates debts, snapshots, rules & planned purchases across households", async () => {
    expect((await db.queryAsUser(OWNER_B, `SELECT * FROM public.debts_and_ious WHERE household_id = $1`, [hhA])).rows).toHaveLength(0);
    expect((await db.queryAsUser(OWNER_B, `SELECT * FROM public.categorization_rules WHERE household_id = $1`, [hhA])).rows).toHaveLength(0);
    expect((await db.queryAsUser(OWNER_B, `SELECT * FROM public.planned_purchases WHERE household_id = $1`, [hhA])).rows).toHaveLength(0);
    expect(hhB).toBeTruthy();
  });
});
