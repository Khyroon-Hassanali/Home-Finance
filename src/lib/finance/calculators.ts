import Decimal from "decimal.js";
import { differenceInCalendarDays, differenceInCalendarMonths, addMonths, addYears } from "date-fns";
import { roundForCurrency, toDecimal } from "./money";
import type { EnvelopeType, PaymentInterval, RolloverRule } from "./types";

export interface ScheduledFundingInput {
  targetAmount: string | number;
  currentBalance: string | number;
  currency: string;
  interval: PaymentInterval;
  customIntervalMonths?: number | null;
  fundingStartDate: string | Date;
  nextPaymentDate: string | Date;
  configuredMonthlyContribution?: string | number | null;
  asOfDate?: Date;
}

export interface ScheduledFundingStatus {
  targetAmount: Decimal;
  currentBalance: Decimal;
  amountStillRequired: Decimal;
  expectedByToday: Decimal;
  fundingShortfall: Decimal;
  monthlyFundingRequirement: Decimal;
  configuredMonthlyContribution: Decimal;
  daysRemaining: number;
  monthsRemaining: number;
  totalFundingMonths: number;
  elapsedMonths: number;
  status: "on_track" | "funded" | "underfunded" | "overdue";
  suggestedCatchUpAllocation: Decimal;
  nextCyclePaymentDate: Date;
}

export function getIntervalMonths(
  interval: PaymentInterval,
  customIntervalMonths?: number | null
): number {
  switch (interval) {
    case "monthly":
      return 1;
    case "quarterly":
      return 3;
    case "semiannual":
      return 6;
    case "yearly":
      return 12;
    case "custom":
      return Math.max(1, customIntervalMonths ?? 1);
  }
}

export function computeNextPaymentDate(
  currentPaymentDate: Date,
  interval: PaymentInterval,
  customIntervalMonths?: number | null
): Date {
  if (interval === "yearly") return addYears(currentPaymentDate, 1);
  return addMonths(currentPaymentDate, getIntervalMonths(interval, customIntervalMonths));
}

/**
 * Pure, deterministic calculator for Scheduled Funding / Accumulation Envelopes.
 * Never mutates the original target or schedule.
 */
export function calculateScheduledFunding(input: ScheduledFundingInput): ScheduledFundingStatus {
  const asOf = input.asOfDate ?? new Date();
  const startDate = new Date(input.fundingStartDate);
  const dueDate = new Date(input.nextPaymentDate);

  const target = roundForCurrency(toDecimal(input.targetAmount), input.currency);
  const current = roundForCurrency(toDecimal(input.currentBalance), input.currency);
  const remaining = Decimal.max(0, target.minus(current));

  const daysRemaining = differenceInCalendarDays(dueDate, asOf);
  const totalFundingMonths = Math.max(1, differenceInCalendarMonths(dueDate, startDate));
  const rawElapsed = differenceInCalendarMonths(asOf, startDate);
  const elapsedMonths = Math.min(totalFundingMonths, Math.max(0, rawElapsed));
  const monthsRemaining = Math.max(0, differenceInCalendarMonths(dueDate, asOf));

  // Linear expected balance by today based on schedule elapsed ratio.
  const expectedRatio =
    daysRemaining <= 0
      ? new Decimal(1)
      : new Decimal(elapsedMonths).dividedBy(totalFundingMonths);

  const expectedByToday = roundForCurrency(target.times(expectedRatio), input.currency);
  const shortfall = Decimal.max(0, expectedByToday.minus(current));

  const defaultMonthly = roundForCurrency(
    target.dividedBy(totalFundingMonths),
    input.currency
  );
  const configuredMonthly =
    input.configuredMonthlyContribution !== null &&
    input.configuredMonthlyContribution !== undefined &&
    toDecimal(input.configuredMonthlyContribution).greaterThan(0)
      ? roundForCurrency(input.configuredMonthlyContribution, input.currency)
      : defaultMonthly;

  const monthlyRequirement =
    remaining.isZero()
      ? new Decimal(0)
      : monthsRemaining <= 1
        ? remaining
        : roundForCurrency(remaining.dividedBy(monthsRemaining), input.currency);

  let status: ScheduledFundingStatus["status"];
  if (current.greaterThanOrEqualTo(target)) {
    status = "funded";
  } else if (daysRemaining < 0) {
    status = "overdue";
  } else if (shortfall.greaterThan(0) || monthlyRequirement.greaterThan(configuredMonthly)) {
    status = "underfunded";
  } else {
    status = "on_track";
  }

  return {
    targetAmount: target,
    currentBalance: current,
    amountStillRequired: remaining,
    expectedByToday,
    fundingShortfall: shortfall,
    monthlyFundingRequirement: monthlyRequirement,
    configuredMonthlyContribution: configuredMonthly,
    daysRemaining,
    monthsRemaining,
    totalFundingMonths,
    elapsedMonths,
    status,
    suggestedCatchUpAllocation: shortfall,
    nextCyclePaymentDate: computeNextPaymentDate(
      dueDate,
      input.interval,
      input.customIntervalMonths
    ),
  };
}

export interface RolloverCandidate {
  id: string;
  name: string;
  envelopeType: EnvelopeType;
  rolloverRule: RolloverRule;
  currency: string;
  availableBalance: string | number;
}

export interface RolloverSummary {
  toReturn: Array<{ id: string; name: string; currency: string; amount: Decimal }>;
  preserved: Array<{ id: string; name: string; currency: string; amount: Decimal; reason: string }>;
}

/**
 * Determines which envelopes return unused balances to the Monthly Cash Pool
 * when closing a budget period.
 */
export function evaluatePeriodRollover(
  envelopes: readonly RolloverCandidate[]
): RolloverSummary {
  const toReturn: RolloverSummary["toReturn"] = [];
  const preserved: RolloverSummary["preserved"] = [];

  for (const env of envelopes) {
    const balance = roundForCurrency(toDecimal(env.availableBalance), env.currency);
    if (balance.lessThanOrEqualTo(0)) continue;

    if (env.envelopeType === "monthly" && env.rolloverRule === "return_to_pool") {
      toReturn.push({
        id: env.id,
        name: env.name,
        currency: env.currency,
        amount: balance,
      });
    } else {
      const reason =
        env.envelopeType === "accumulation"
          ? "Accumulation envelope retains balance"
          : env.rolloverRule === "keep_in_envelope"
            ? "Configured to keep balance"
            : "Custom rollover rule";
      preserved.push({
        id: env.id,
        name: env.name,
        currency: env.currency,
        amount: balance,
        reason,
      });
    }
  }

  return { toReturn, preserved };
}

export interface PoolAllocationRequirement {
  currency: string;
  poolAvailable: Decimal;
  totalRequired: Decimal;
  shortfall: Decimal;
  isSufficient: boolean;
}

export function evaluatePoolFunding(
  poolAvailable: string | number,
  requiredAllocations: ReadonlyArray<string | number>,
  currency: string
): PoolAllocationRequirement {
  const available = roundForCurrency(toDecimal(poolAvailable), currency);
  const totalRequired = roundForCurrency(
    requiredAllocations.reduce<Decimal>((acc, v) => acc.plus(toDecimal(v)), new Decimal(0)),
    currency
  );
  const shortfall = Decimal.max(0, totalRequired.minus(available));
  return {
    currency,
    poolAvailable: available,
    totalRequired,
    shortfall,
    isSufficient: available.greaterThanOrEqualTo(totalRequired),
  };
}

export interface PeriodEnvelopeFundingInput {
  monthlyTarget: string | number;
  allocatedThisPeriod: string | number;
}

export interface PeriodPoolFundingStatus {
  currency: string;
  poolAvailable: Decimal;
  totalTargets: Decimal;
  totalAllocatedThisPeriod: Decimal;
  remainingToAllocate: Decimal;
  shortfall: Decimal;
  isSufficient: boolean;
}

/**
 * Period-aware pool funding calculation: subtracts what has already been
 * allocated to each envelope during the active budget period so envelopes
 * that are already funded do NOT count as a shortfall.
 */
export function evaluatePeriodPoolFunding(
  poolAvailable: string | number,
  envelopes: ReadonlyArray<PeriodEnvelopeFundingInput>,
  currency: string
): PeriodPoolFundingStatus {
  const available = roundForCurrency(toDecimal(poolAvailable), currency);
  let totalTargets = new Decimal(0);
  let totalAllocatedThisPeriod = new Decimal(0);
  let remainingToAllocate = new Decimal(0);

  for (const env of envelopes) {
    const target = Decimal.max(0, toDecimal(env.monthlyTarget));
    const allocated = Decimal.max(0, toDecimal(env.allocatedThisPeriod));
    totalTargets = totalTargets.plus(target);
    totalAllocatedThisPeriod = totalAllocatedThisPeriod.plus(allocated);
    remainingToAllocate = remainingToAllocate.plus(Decimal.max(0, target.minus(allocated)));
  }

  totalTargets = roundForCurrency(totalTargets, currency);
  totalAllocatedThisPeriod = roundForCurrency(totalAllocatedThisPeriod, currency);
  remainingToAllocate = roundForCurrency(remainingToAllocate, currency);
  const shortfall = roundForCurrency(Decimal.max(0, remainingToAllocate.minus(available)), currency);

  return {
    currency,
    poolAvailable: available,
    totalTargets,
    totalAllocatedThisPeriod,
    remainingToAllocate,
    shortfall,
    isSufficient: available.greaterThanOrEqualTo(remainingToAllocate),
  };
}

export interface SmartAllocationEnvelope {
  id: string;
  name: string;
  priority: "essential" | "important" | "optional";
  monthlyTarget: string | number;
  allocatedThisPeriod: string | number;
}

export type SmartAllocationMode = "remaining" | "priority" | "last_period";

const PRIORITY_RANK: Record<SmartAllocationEnvelope["priority"], number> = {
  essential: 0,
  important: 1,
  optional: 2,
};

/**
 * Pure smart auto-fill calculator for allocating the Monthly Cash Pool
 * without ever exceeding the available cash in the pool.
 */
export function computeSmartAllocation(
  poolAvailable: string | number,
  envelopes: ReadonlyArray<SmartAllocationEnvelope>,
  mode: SmartAllocationMode,
  lastPeriodAmounts: Record<string, number>,
  currency: string
): Record<string, string> {
  let left = roundForCurrency(Decimal.max(0, toDecimal(poolAvailable)), currency);
  const out: Record<string, string> = {};

  const ordered = [...envelopes];
  if (mode === "priority" || mode === "remaining") {
    ordered.sort((a, b) => {
      const diff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
      return diff !== 0 ? diff : a.name.localeCompare(b.name);
    });
  }

  for (const env of ordered) {
    if (left.lessThanOrEqualTo(0)) break;
    const desired =
      mode === "last_period"
        ? Decimal.max(0, toDecimal(lastPeriodAmounts[env.id] ?? 0))
        : Decimal.max(0, toDecimal(env.monthlyTarget).minus(toDecimal(env.allocatedThisPeriod)));
    if (desired.lessThanOrEqualTo(0)) continue;

    const grant = roundForCurrency(Decimal.min(desired, left), currency);
    if (grant.greaterThan(0)) {
      out[env.id] = String(grant.toNumber());
      left = left.minus(grant);
    }
  }

  return out;
}

export type BillFrequency =
  | "weekly"
  | "biweekly"
  | "monthly"
  | "quarterly"
  | "semiannual"
  | "yearly";

export function normalizeBillMonthlyAmount(
  amount: string | number,
  frequency: BillFrequency
): number {
  const amt = toDecimal(amount);
  switch (frequency) {
    case "weekly":
      return amt.times(52).dividedBy(12).toNumber();
    case "biweekly":
      return amt.times(26).dividedBy(12).toNumber();
    case "monthly":
      return amt.toNumber();
    case "quarterly":
      return amt.dividedBy(3).toNumber();
    case "semiannual":
      return amt.dividedBy(6).toNumber();
    case "yearly":
      return amt.dividedBy(12).toNumber();
  }
}

export interface DebtItemInput {
  id: string;
  name: string;
  currentBalance: number;
  interestRateApr: number;
  minimumPayment: number;
}

export interface DebtPayoffResult {
  strategy: "snowball" | "avalanche";
  monthsToPayoff: number;
  totalInterestPaid: number;
  totalPaid: number;
  payoffOrder: Array<{ id: string; name: string; payoffMonth: number }>;
}

/**
 * Simulates Snowball (smallest balance first) vs Avalanche (highest APR first)
 * debt payoff with rollover of freed minimum payments + extra monthly contribution.
 */
export function simulateDebtPayoff(
  debts: ReadonlyArray<DebtItemInput>,
  extraMonthlyPayment: number,
  strategy: "snowball" | "avalanche"
): DebtPayoffResult {
  const state = debts
    .filter((d) => d.currentBalance > 0)
    .map((d) => ({
      id: d.id,
      name: d.name,
      balance: Math.max(0, d.currentBalance),
      apr: Math.max(0, d.interestRateApr),
      minPay: Math.max(0, d.minimumPayment),
      paidOffMonth: 0,
    }));

  if (state.length === 0) {
    return { strategy, monthsToPayoff: 0, totalInterestPaid: 0, totalPaid: 0, payoffOrder: [] };
  }

  let totalInterest = 0;
  let totalPaid = 0;
  let month = 0;
  const maxMonths = 600;
  const baseMinTotal = state.reduce((s, d) => s + d.minPay, 0);
  const monthlyBudget = Math.max(
    baseMinTotal + Math.max(0, extraMonthlyPayment),
    Math.max(0, extraMonthlyPayment) > 0 ? extraMonthlyPayment : 0
  );

  while (state.some((d) => d.balance > 0.01) && month < maxMonths) {
    month += 1;
    // 1. Accrue monthly interest
    for (const d of state) {
      if (d.balance <= 0) continue;
      const interest = (d.balance * (d.apr / 100)) / 12;
      d.balance += interest;
      totalInterest += interest;
    }

    let remainingBudget = monthlyBudget > 0 ? monthlyBudget : state.reduce((s, d) => s + Math.min(d.balance, d.minPay || d.balance), 0);

    // 2. Pay minimums first
    for (const d of state) {
      if (d.balance <= 0) continue;
      const min = d.minPay > 0 ? d.minPay : d.balance * 0.02;
      const pay = Math.min(d.balance, min, remainingBudget);
      d.balance -= pay;
      totalPaid += pay;
      remainingBudget -= pay;
      if (d.balance <= 0.01 && d.paidOffMonth === 0) {
        d.balance = 0;
        d.paidOffMonth = month;
      }
    }

    // 3. Direct leftover budget + freed minimums using chosen strategy
    const active = state.filter((d) => d.balance > 0.01);
    active.sort((a, b) =>
      strategy === "snowball"
        ? a.balance - b.balance
        : b.apr - a.apr || a.balance - b.balance
    );

    for (const d of active) {
      if (remainingBudget <= 0.001) break;
      const pay = Math.min(d.balance, remainingBudget);
      d.balance -= pay;
      totalPaid += pay;
      remainingBudget -= pay;
      if (d.balance <= 0.01 && d.paidOffMonth === 0) {
        d.balance = 0;
        d.paidOffMonth = month;
      }
    }
  }

  return {
    strategy,
    monthsToPayoff: month,
    totalInterestPaid: Math.round(totalInterest * 100) / 100,
    totalPaid: Math.round(totalPaid * 100) / 100,
    payoffOrder: state
      .filter((d) => d.paidOffMonth > 0)
      .sort((a, b) => a.paidOffMonth - b.paidOffMonth)
      .map((d) => ({ id: d.id, name: d.name, payoffMonth: d.paidOffMonth })),
  };
}

export interface FinancialHealthMetrics {
  savingsRatePct: number;
  emergencyRunwayMonths: number;
  ageOfMoneyDays: number;
}

export function computeFinancialHealthMetrics(input: {
  monthlyIncome: number;
  monthlySpend: number;
  essentialMonthlyTarget: number;
  liquidSavings: number;
  totalLiquidCash: number;
}): FinancialHealthMetrics {
  const inc = Math.max(0, input.monthlyIncome);
  const spend = Math.max(0, input.monthlySpend);
  const savingsRatePct =
    inc > 0 ? Math.round(((inc - spend) / inc) * 1000) / 10 : 0;

  const monthlyBurn =
    input.essentialMonthlyTarget > 0 ? input.essentialMonthlyTarget : spend;
  const emergencyRunwayMonths =
    monthlyBurn > 0
      ? Math.round((Math.max(0, input.liquidSavings) / monthlyBurn) * 10) / 10
      : 0;

  const avgDailySpend = spend / 30;
  const ageOfMoneyDays =
    avgDailySpend > 0
      ? Math.min(365, Math.round(Math.max(0, input.totalLiquidCash) / avgDailySpend))
      : 0;

  return { savingsRatePct, emergencyRunwayMonths, ageOfMoneyDays };
}

export function computeCashFlowForecast(input: {
  currentLiquidCash: number;
  monthlyIncome: number;
  monthlySpend: number;
  recurringBillsMonthly: number;
}) {
  const effectiveMonthlyOut = Math.max(input.monthlySpend, input.recurringBillsMonthly);
  const netMonthlyCashFlow = input.monthlyIncome - effectiveMonthlyOut;
  return {
    netMonthlyCashFlow: Math.round(netMonthlyCashFlow * 100) / 100,
    projected30Days: Math.round((input.currentLiquidCash + netMonthlyCashFlow) * 100) / 100,
    projected90Days: Math.round((input.currentLiquidCash + netMonthlyCashFlow * 3) * 100) / 100,
  };
}
