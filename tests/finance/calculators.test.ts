import { describe, it, expect } from "vitest";
import {
  consolidateFiatBalances,
  convertAmount,
  formatMoney,
} from "@/lib/finance/money";
import {
  calculateScheduledFunding,
  computeSmartAllocation,
  evaluatePeriodPoolFunding,
  evaluatePeriodRollover,
  evaluatePoolFunding,
  normalizeBillMonthlyAmount,
} from "@/lib/finance/calculators";

describe("Money & Multi-Currency Helpers", () => {
  const rates = [
    { base_currency: "USD", quote_currency: "TZS", rate: "2500" },
    { base_currency: "EUR", quote_currency: "TZS", rate: "2700" },
  ];

  it("converts direct and inverse exchange rates accurately", () => {
    const direct = convertAmount(100, "USD", "TZS", rates);
    expect(direct?.converted.toNumber()).toBe(250000);

    const inverse = convertAmount(250000, "TZS", "USD", rates);
    expect(inverse?.converted.toNumber()).toBe(100);

    // Missing pair never silently assumes 1:1
    expect(convertAmount(100, "GBP", "TZS", rates)).toBeNull();
  });

  it("separates crypto holdings from consolidated fiat totals", () => {
    const summary = consolidateFiatBalances(
      [
        { currency: "TZS", balance: "1000000" },
        { currency: "USD", balance: "200" },
        { currency: "GBP", balance: "50" }, // no rate
        { currency: "BTC", balance: "0.5" },
        { currency: "USDT", balance: "1000" },
      ],
      "TZS",
      rates
    );

    expect(summary.baseTotal.toNumber()).toBe(1500000);
    expect(summary.unconvertedCurrencies).toEqual(["GBP"]);
    expect(summary.cryptoByCurrency.BTC?.toNumber()).toBe(0.5);
    expect(summary.cryptoByCurrency.USDT?.toNumber()).toBe(1000);
  });

  it("formats TZS and BTC cleanly", () => {
    expect(formatMoney(150000, "TZS")).toBe("TSh 150,000");
    expect(formatMoney(0.25, "BTC")).toBe("0.25 BTC");
  });
});

describe("Scheduled Funding & Rollover Calculators", () => {
  it("calculates annual membership expected balance and shortfall (Scenario 2)", () => {
    const status = calculateScheduledFunding({
      targetAmount: 120000,
      currentBalance: 40000,
      currency: "TZS",
      interval: "yearly",
      fundingStartDate: "2026-01-31",
      nextPaymentDate: "2027-01-31",
      configuredMonthlyContribution: 10000,
      asOfDate: new Date("2026-07-31"),
    });

    expect(status.totalFundingMonths).toBe(12);
    expect(status.elapsedMonths).toBe(6);
    expect(status.expectedByToday.toNumber()).toBe(60000);
    expect(status.fundingShortfall.toNumber()).toBe(20000);
    expect(status.amountStillRequired.toNumber()).toBe(80000);
    expect(status.status).toBe("underfunded");
  });

  it("identifies only eligible monthly envelopes for pool rollover", () => {
    const result = evaluatePeriodRollover([
      {
        id: "1",
        name: "Groceries",
        envelopeType: "monthly",
        rolloverRule: "return_to_pool",
        currency: "TZS",
        availableBalance: 5000,
      },
      {
        id: "2",
        name: "Annual Membership",
        envelopeType: "accumulation",
        rolloverRule: "keep_in_envelope",
        currency: "TZS",
        availableBalance: 60000,
      },
      {
        id: "3",
        name: "Flexible Fun",
        envelopeType: "monthly",
        rolloverRule: "keep_in_envelope",
        currency: "TZS",
        availableBalance: 12000,
      },
    ]);

    expect(result.toReturn.map((r) => r.name)).toEqual(["Groceries"]);
    expect(result.toReturn[0]?.amount.toNumber()).toBe(5000);
    expect(result.preserved.map((p) => p.name)).toEqual([
      "Annual Membership",
      "Flexible Fun",
    ]);
  });

  it("flags Monthly Cash Pool shortfall without fabricating cash", () => {
    const check = evaluatePoolFunding(50000, [30000, 40000], "TZS");
    expect(check.isSufficient).toBe(false);
    expect(check.totalRequired.toNumber()).toBe(70000);
    expect(check.shortfall.toNumber()).toBe(20000);
  });

  it("subtracts allocated amounts when computing active-period pool shortfall", () => {
    // Fully allocated envelopes show 0 shortfall even when pool cash is spent down to 0
    const fullyFunded = evaluatePeriodPoolFunding(
      25000,
      [
        { monthlyTarget: 1000000, allocatedThisPeriod: 1000000 },
        { monthlyTarget: 200000, allocatedThisPeriod: 200000 },
      ],
      "TZS"
    );
    expect(fullyFunded.totalTargets.toNumber()).toBe(1200000);
    expect(fullyFunded.totalAllocatedThisPeriod.toNumber()).toBe(1200000);
    expect(fullyFunded.remainingToAllocate.toNumber()).toBe(0);
    expect(fullyFunded.shortfall.toNumber()).toBe(0);
    expect(fullyFunded.isSufficient).toBe(true);

    // Partially funded envelopes only count the remaining unallocated gap
    const partiallyFunded = evaluatePeriodPoolFunding(
      50000,
      [
        { monthlyTarget: 100000, allocatedThisPeriod: 100000 },
        { monthlyTarget: 80000, allocatedThisPeriod: 0 },
      ],
      "TZS"
    );
    expect(partiallyFunded.remainingToAllocate.toNumber()).toBe(80000);
    expect(partiallyFunded.shortfall.toNumber()).toBe(30000);
    expect(partiallyFunded.isSufficient).toBe(false);
  });

  it("auto-fills allocations prioritizing Essential envelopes without exceeding pool", () => {
    const filled = computeSmartAllocation(
      250000,
      [
        { id: "opt", name: "Fun", priority: "optional", monthlyTarget: 100000, allocatedThisPeriod: 0 },
        { id: "ess", name: "Rent", priority: "essential", monthlyTarget: 200000, allocatedThisPeriod: 0 },
        { id: "imp", name: "WiFi", priority: "important", monthlyTarget: 100000, allocatedThisPeriod: 0 },
      ],
      "priority",
      {},
      "TZS"
    );
    expect(filled.ess).toBe("200000");
    expect(filled.imp).toBe("50000");
    expect(filled.opt).toBeUndefined();
  });

  it("normalizes recurring bill frequencies into monthly fixed burn", () => {
    expect(normalizeBillMonthlyAmount(1200000, "yearly")).toBe(100000);
    expect(normalizeBillMonthlyAmount(300000, "quarterly")).toBe(100000);
    expect(normalizeBillMonthlyAmount(60000, "monthly")).toBe(60000);
    expect(Math.round(normalizeBillMonthlyAmount(10000, "weekly"))).toBe(43333);
  });
});
