import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { generateIdempotencyKey } from "@/lib/utils";
import type {
  EnvelopePriority,
  EnvelopeType,
  FinancialAccountType,
  LedgerTxType,
  PaymentInterval,
  RolloverRule,
  SavingsType,
} from "./types";

const positiveAmountSchema = z.number().finite().positive("Amount must be greater than zero");
const nonNegativeAmountSchema = z.number().finite().min(0, "Amount cannot be negative");
const currencySchema = z.string().trim().min(2).max(10).transform((s) => s.toUpperCase());

export const createHouseholdSchema = z.object({
  name: z.string().trim().min(2, "Household name must be at least 2 characters").max(80),
  baseCurrency: currencySchema.default("TZS"),
  budgetStartDay: z.number().int().min(1).max(28).default(1),
  expectedSalaryDay: z.number().int().min(1).max(31).default(25),
});

export const createAccountSchema = z.object({
  householdId: z.string().uuid(),
  name: z.string().trim().min(1, "Account name is required").max(80),
  accountType: z.enum(["bank", "cash_in_hand", "cash_pool", "physical_savings", "other", "crypto"]),
  currency: currencySchema,
  openingBalance: nonNegativeAmountSchema.default(0),
  custodianUserId: z.string().uuid().nullable().optional(),
  description: z.string().max(400).nullable().optional(),
  idempotencyKey: z.string().optional(),
});

export const recordIncomeSchema = z.object({
  householdId: z.string().uuid(),
  destinationAccountId: z.string().uuid(),
  amount: positiveAmountSchema,
  currency: currencySchema,
  description: z.string().trim().min(2, "Description is required").max(240),
  occurredAt: z.string().datetime().optional(),
  idempotencyKey: z.string().optional(),
});

export const transferAccountsSchema = z.object({
  householdId: z.string().uuid(),
  fromLedgerAccountId: z.string().uuid(),
  toLedgerAccountId: z.string().uuid(),
  amount: positiveAmountSchema,
  exchangeRate: z.number().finite().positive().nullable().optional(),
  feeAmount: nonNegativeAmountSchema.default(0),
  txType: z
    .enum(["account_transfer", "bank_withdrawal", "fx_conversion", "envelope_transfer"])
    .default("account_transfer"),
  description: z.string().trim().min(2).max(240),
  idempotencyKey: z.string().optional(),
});

export class FinancialEngine {
  constructor(private readonly client: SupabaseClient) {}

  async createHousehold(input: z.infer<typeof createHouseholdSchema>): Promise<string> {
    const data = createHouseholdSchema.parse(input);
    const { data: id, error } = await this.client.rpc("rpc_create_household", {
      p_name: data.name,
      p_base_currency: data.baseCurrency,
      p_budget_start_day: data.budgetStartDay,
      p_expected_salary_day: data.expectedSalaryDay,
    });
    if (error) throw new Error(error.message);
    return id as string;
  }

  async createFinancialAccount(input: {
    householdId: string;
    name: string;
    accountType: FinancialAccountType;
    currency: string;
    openingBalance?: number;
    custodianUserId?: string | null;
    description?: string | null;
    idempotencyKey?: string;
  }): Promise<string> {
    const data = createAccountSchema.parse(input);
    const { data: id, error } = await this.client.rpc("rpc_create_financial_account", {
      p_household_id: data.householdId,
      p_name: data.name,
      p_account_type: data.accountType,
      p_currency: data.currency,
      p_opening_balance: data.openingBalance,
      p_custodian_user_id: data.custodianUserId ?? null,
      p_description: data.description ?? null,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("acct"),
    });
    if (error) throw new Error(error.message);
    return id as string;
  }

  async recordIncome(input: z.infer<typeof recordIncomeSchema>): Promise<string> {
    const data = recordIncomeSchema.parse(input);
    const { data: txId, error } = await this.client.rpc("rpc_record_income", {
      p_household_id: data.householdId,
      p_destination_account_id: data.destinationAccountId,
      p_amount: data.amount,
      p_currency: data.currency,
      p_description: data.description,
      p_occurred_at: data.occurredAt ?? new Date().toISOString(),
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("inc"),
    });
    if (error) throw new Error(error.message);
    return txId as string;
  }

  async transferAccounts(input: {
    householdId: string;
    fromLedgerAccountId: string;
    toLedgerAccountId: string;
    amount: number;
    exchangeRate?: number | null;
    feeAmount?: number;
    txType?: Extract<
      LedgerTxType,
      "account_transfer" | "bank_withdrawal" | "fx_conversion" | "envelope_transfer"
    >;
    description: string;
    idempotencyKey?: string;
  }): Promise<string> {
    const data = transferAccountsSchema.parse(input);
    const { data: txId, error } = await this.client.rpc("rpc_transfer_accounts", {
      p_household_id: data.householdId,
      p_from_ledger_account_id: data.fromLedgerAccountId,
      p_to_ledger_account_id: data.toLedgerAccountId,
      p_amount: data.amount,
      p_exchange_rate: data.exchangeRate ?? null,
      p_fee_amount: data.feeAmount,
      p_tx_type: data.txType,
      p_description: data.description,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("trf"),
    });
    if (error) throw new Error(error.message);
    return txId as string;
  }

  async createEnvelope(input: {
    householdId: string;
    name: string;
    currency: string;
    envelopeType?: EnvelopeType;
    priority?: EnvelopePriority;
    monthlyTarget?: number;
    rolloverRule?: RolloverRule | null;
    icon?: string;
    color?: string;
    description?: string | null;
    scheduledFundingEnabled?: boolean;
    targetPaymentAmount?: number | null;
    paymentInterval?: PaymentInterval;
    customIntervalMonths?: number | null;
    firstPaymentDate?: string | null;
    fundingStartDate?: string | null;
    monthlyContribution?: number | null;
  }): Promise<string> {
    const { data: id, error } = await this.client.rpc("rpc_create_envelope", {
      p_household_id: input.householdId,
      p_name: input.name,
      p_currency: input.currency.toUpperCase(),
      p_envelope_type: input.envelopeType ?? "monthly",
      p_priority: input.priority ?? "important",
      p_monthly_target: input.monthlyTarget ?? 0,
      p_rollover_rule: input.rolloverRule ?? null,
      p_icon: input.icon ?? "wallet",
      p_color: input.color ?? "#0f766e",
      p_description: input.description ?? null,
      p_scheduled_funding_enabled: input.scheduledFundingEnabled ?? false,
      p_target_payment_amount: input.targetPaymentAmount ?? null,
      p_payment_interval: input.paymentInterval ?? "yearly",
      p_custom_interval_months: input.customIntervalMonths ?? null,
      p_first_payment_date: input.firstPaymentDate ?? null,
      p_funding_start_date: input.fundingStartDate ?? null,
      p_monthly_contribution: input.monthlyContribution ?? null,
    });
    if (error) throw new Error(error.message);
    return id as string;
  }

  async createSavingsAccount(input: {
    householdId: string;
    name: string;
    currency: string;
    savingsType?: SavingsType;
    targetAmount?: number | null;
    targetDate?: string | null;
    description?: string | null;
    isShared?: boolean;
    requiredApprovals?: number;
  }): Promise<string> {
    const { data: id, error } = await this.client.rpc("rpc_create_savings_account", {
      p_household_id: input.householdId,
      p_name: input.name,
      p_currency: input.currency.toUpperCase(),
      p_savings_type: input.savingsType ?? "emergency",
      p_target_amount: input.targetAmount ?? null,
      p_target_date: input.targetDate ?? null,
      p_description: input.description ?? null,
      p_is_shared: input.isShared ?? true,
      p_required_approvals: input.requiredApprovals ?? 2,
    });
    if (error) throw new Error(error.message);
    return id as string;
  }

  async reverseTransaction(input: {
    householdId: string;
    transactionId: string;
    reason: string;
    idempotencyKey?: string;
  }): Promise<string> {
    const { data: id, error } = await this.client.rpc("rpc_reverse_transaction", {
      p_household_id: input.householdId,
      p_transaction_id: input.transactionId,
      p_reason: input.reason,
      p_idempotency_key: input.idempotencyKey ?? generateIdempotencyKey("rev"),
    });
    if (error) throw new Error(error.message);
    return id as string;
  }
}
