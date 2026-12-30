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

function dispatchHouseholdPush(householdId: string): void {
  if (typeof window === "undefined" || !householdId) return;
  void fetch("/api/push/dispatch", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ householdId }),
  }).catch(() => undefined);
}

export const createHouseholdSchema = z.object({
  name: z.string().trim().min(2, "Household name must be at least 2 characters").max(80),
  baseCurrency: currencySchema.default("TZS"),
  countryCode: z.string().trim().min(2).max(4).optional(),
  requireBankCharges: z.boolean().optional(),
  budgetStartDay: z.number().int().min(1).max(28).default(1),
  expectedSalaryDay: z.number().int().min(1).max(31).default(25),
  enabledModules: z
    .object({
      envelopes: z.boolean(),
      budgets: z.boolean(),
      cash_custody: z.boolean(),
      savings_approvals: z.boolean(),
      money_requests: z.boolean(),
      multi_currency: z.boolean(),
      daily_reconciliation: z.boolean(),
    })
    .optional(),
});

export const createAccountSchema = z.object({
  householdId: z.string().uuid(),
  name: z.string().trim().min(1, "Account name is required").max(80),
  accountType: z.enum([
    "bank",
    "cash_in_hand",
    "cash_pool",
    "physical_savings",
    "mobile_money",
    "topup_card",
    "credit_card",
    "payment_platform",
    "business_account",
    "other",
    "crypto",
  ]),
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
  feeAmount: nonNegativeAmountSchema.nullable().optional(),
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
    const householdId = id as string;
    const patch: Record<string, unknown> = {};
    if (data.enabledModules) patch.enabled_modules = data.enabledModules;
    if (data.countryCode) patch.country_code = data.countryCode.toUpperCase();
    if (data.requireBankCharges !== undefined) patch.require_bank_charges = data.requireBankCharges;
    if (Object.keys(patch).length > 0) {
      await this.client.from("households").update(patch).eq("id", householdId);
    }
    return householdId;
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
    dispatchHouseholdPush(data.householdId);
    return txId as string;
  }

  async transferAccounts(input: {
    householdId: string;
    fromLedgerAccountId: string;
    toLedgerAccountId: string;
    amount: number;
    exchangeRate?: number | null;
    feeAmount?: number | null;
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
      p_fee_amount: data.feeAmount === undefined ? 0 : data.feeAmount,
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

  async acceptInvitation(token: string): Promise<string> {
    const cleaned = z.string().trim().min(6, "Enter a valid invite code").parse(token);
    const { data: householdId, error } = await this.client.rpc("rpc_accept_invitation", {
      p_token: cleaned,
    });
    if (error) throw new Error(error.message);
    return householdId as string;
  }

  async allocateEnvelopes(input: {
    householdId: string;
    budgetPeriodId: string;
    allocations: Array<{ envelope_id: string; amount: number }>;
    currency: string;
    isEarly?: boolean;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      budgetPeriodId: z.string().uuid(),
      allocations: z
        .array(z.object({ envelope_id: z.string().uuid(), amount: nonNegativeAmountSchema }))
        .min(1),
      currency: currencySchema,
      isEarly: z.boolean().default(false),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const filtered = data.allocations.filter((a) => a.amount > 0);
    if (filtered.length === 0) throw new Error("Enter at least one positive allocation amount.");
    const { data: txId, error } = await this.client.rpc("rpc_allocate_envelopes", {
      p_household_id: data.householdId,
      p_budget_period_id: data.budgetPeriodId,
      p_allocations: filtered,
      p_currency: data.currency,
      p_is_early: data.isEarly,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("alloc"),
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(data.householdId);
    return txId as string;
  }

  async closeBudgetPeriod(input: {
    householdId: string;
    budgetPeriodId: string;
    nextName: string;
    nextStartDate: string;
    nextEndDate: string;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      budgetPeriodId: z.string().uuid(),
      nextName: z.string().trim().min(2).max(80),
      nextStartDate: z.string().min(8),
      nextEndDate: z.string().min(8),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const { data: nextId, error } = await this.client.rpc("rpc_close_budget_period", {
      p_household_id: data.householdId,
      p_budget_period_id: data.budgetPeriodId,
      p_next_name: data.nextName,
      p_next_start_date: data.nextStartDate,
      p_next_end_date: data.nextEndDate,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("close"),
    });
    if (error) throw new Error(error.message);
    return nextId as string;
  }

  async startSpendingMission(input: {
    householdId: string;
    sourceEnvelopeId: string;
    custodianUserId: string;
    amount: number;
    purpose: string;
    expectedCompletionDate?: string | null;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      sourceEnvelopeId: z.string().uuid(),
      custodianUserId: z.string().uuid(),
      amount: positiveAmountSchema,
      purpose: z.string().trim().min(2).max(240),
      expectedCompletionDate: z.string().nullable().optional(),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const { data: id, error } = await this.client.rpc("rpc_start_spending_mission", {
      p_household_id: data.householdId,
      p_source_envelope_id: data.sourceEnvelopeId,
      p_custodian_user_id: data.custodianUserId,
      p_amount: data.amount,
      p_purpose: data.purpose,
      p_expected_completion_date: data.expectedCompletionDate || null,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("mis"),
    });
    if (error) throw new Error(error.message);
    return id as string;
  }

  async recordExpense(input: {
    householdId: string;
    envelopeId: string | null;
    amount: number;
    currency: string;
    description: string;
    missionId?: string | null;
    sourceLedgerAccountId?: string | null;
    merchantName?: string | null;
    category?: string | null;
    paymentMethod?: string;
    occurredAt?: string;
    receiptPath?: string | null;
    idempotencyKey?: string;
    feeAmount?: number | null;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      envelopeId: z.string().uuid().nullable(),
      amount: positiveAmountSchema,
      currency: currencySchema,
      description: z.string().trim().min(2).max(240),
      missionId: z.string().uuid().nullable().optional(),
      sourceLedgerAccountId: z.string().uuid().nullable().optional(),
      merchantName: z.string().max(120).nullable().optional(),
      category: z.string().max(80).nullable().optional(),
      paymentMethod: z.string().max(40).default("cash"),
      occurredAt: z.string().optional(),
      receiptPath: z.string().max(500).nullable().optional(),
      idempotencyKey: z.string().optional(),
      feeAmount: nonNegativeAmountSchema.nullable().optional(),
    });
    const data = schema.parse(input);
    const { data: id, error } = await this.client.rpc("rpc_record_expense_v2", {
      p_household_id: data.householdId,
      p_envelope_id: data.envelopeId,
      p_amount: data.amount,
      p_currency: data.currency,
      p_description: data.description,
      p_mission_id: data.missionId ?? null,
      p_source_ledger_account_id: data.sourceLedgerAccountId ?? null,
      p_merchant_name: data.merchantName || null,
      p_category: data.category || null,
      p_payment_method: data.paymentMethod,
      p_occurred_at: data.occurredAt ?? new Date().toISOString(),
      p_receipt_path: data.receiptPath ?? null,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("exp"),
      p_fee_amount: data.feeAmount === undefined ? 0 : data.feeAmount,
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(data.householdId);
    return id as string;
  }

  async recordEnvelopeOpeningBalance(input: {
    householdId: string;
    envelopeId: string;
    amount: number;
    description?: string | null;
    occurredAt?: string;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      envelopeId: z.string().uuid(),
      amount: positiveAmountSchema,
      description: z.string().max(240).nullable().optional(),
      occurredAt: z.string().optional(),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const { data: txId, error } = await this.client.rpc("rpc_record_envelope_opening_balance", {
      p_household_id: data.householdId,
      p_envelope_id: data.envelopeId,
      p_amount: data.amount,
      p_description: data.description || null,
      p_occurred_at: data.occurredAt ?? new Date().toISOString(),
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("env_open"),
    });
    if (error) throw new Error(error.message);
    return txId as string;
  }

  async returnEnvelopeToPool(input: {
    householdId: string;
    envelopeId: string;
    amount: number;
    budgetPeriodId?: string | null;
    reason?: string | null;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      envelopeId: z.string().uuid(),
      amount: positiveAmountSchema,
      budgetPeriodId: z.string().uuid().nullable().optional(),
      reason: z.string().max(240).nullable().optional(),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const { data: txId, error } = await this.client.rpc("rpc_return_envelope_to_pool", {
      p_household_id: data.householdId,
      p_envelope_id: data.envelopeId,
      p_amount: data.amount,
      p_budget_period_id: data.budgetPeriodId ?? null,
      p_reason: data.reason || null,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("env_ret"),
    });
    if (error) throw new Error(error.message);
    return txId as string;
  }

  async deleteOrArchiveAccount(householdId: string, accountId: string): Promise<"deleted" | "archived"> {
    const { data, error } = await this.client.rpc("rpc_delete_or_archive_account", {
      p_household_id: householdId,
      p_account_id: accountId,
    });
    if (error) throw new Error(error.message);
    return data === "deleted" ? "deleted" : "archived";
  }

  async deleteOrArchiveEnvelope(householdId: string, envelopeId: string): Promise<"deleted" | "archived"> {
    const { data, error } = await this.client.rpc("rpc_delete_or_archive_envelope", {
      p_household_id: householdId,
      p_envelope_id: envelopeId,
    });
    if (error) throw new Error(error.message);
    return data === "deleted" ? "deleted" : "archived";
  }

  async deleteOrArchiveSavingsAccount(
    householdId: string,
    savingsAccountId: string
  ): Promise<"deleted" | "archived"> {
    const { data, error } = await this.client.rpc("rpc_delete_or_archive_savings_account", {
      p_household_id: householdId,
      p_savings_account_id: savingsAccountId,
    });
    if (error) throw new Error(error.message);
    return data === "deleted" ? "deleted" : "archived";
  }

  async deleteOrReverseExpense(
    householdId: string,
    expenseId: string,
    reason?: string
  ): Promise<string> {
    const { data, error } = await this.client.rpc("rpc_delete_or_reverse_expense", {
      p_household_id: householdId,
      p_expense_id: expenseId,
      p_reason: reason ?? "Expense removed by user",
    });
    if (error) throw new Error(error.message);
    return data as string;
  }

  async cancelSpendingMission(householdId: string, missionId: string): Promise<string> {
    const { data, error } = await this.client.rpc("rpc_cancel_spending_mission", {
      p_household_id: householdId,
      p_mission_id: missionId,
    });
    if (error) throw new Error(error.message);
    return data as string;
  }

  async returnMissionCash(input: {
    householdId: string;
    missionId: string;
    amount: number;
    returnToPool?: boolean;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      missionId: z.string().uuid(),
      amount: positiveAmountSchema,
      returnToPool: z.boolean().default(false),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const { data: txId, error } = await this.client.rpc("rpc_return_mission_cash", {
      p_household_id: data.householdId,
      p_mission_id: data.missionId,
      p_amount: data.amount,
      p_return_to_pool: data.returnToPool,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("ret"),
    });
    if (error) throw new Error(error.message);
    return txId as string;
  }

  async initiateCashTransfer(input: {
    householdId: string;
    toUserId: string;
    amount: number;
    currency: string;
    purpose: string;
    missionId?: string | null;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      toUserId: z.string().uuid(),
      amount: positiveAmountSchema,
      currency: currencySchema,
      purpose: z.string().trim().min(2).max(240),
      missionId: z.string().uuid().nullable().optional(),
    });
    const data = schema.parse(input);
    const { data: id, error } = await this.client.rpc("rpc_initiate_cash_transfer", {
      p_household_id: data.householdId,
      p_to_user_id: data.toUserId,
      p_amount: data.amount,
      p_currency: data.currency,
      p_purpose: data.purpose,
      p_mission_id: data.missionId ?? null,
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(data.householdId);
    return id as string;
  }

  async confirmCashTransfer(input: {
    householdId: string;
    transferId: string;
    idempotencyKey?: string;
  }): Promise<string> {
    const { data: txId, error } = await this.client.rpc("rpc_confirm_cash_transfer", {
      p_household_id: input.householdId,
      p_transfer_id: input.transferId,
      p_idempotency_key: input.idempotencyKey ?? generateIdempotencyKey("ct"),
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(input.householdId);
    return txId as string;
  }

  async rejectCashTransfer(input: {
    householdId: string;
    transferId: string;
    reason?: string;
  }): Promise<void> {
    const { error } = await this.client.rpc("rpc_reject_cash_transfer", {
      p_household_id: input.householdId,
      p_transfer_id: input.transferId,
      p_reason: input.reason ?? null,
    });
    if (error) throw new Error(error.message);
  }

  async settleReimbursement(input: {
    householdId: string;
    reimbursementId: string;
    idempotencyKey?: string;
  }): Promise<string> {
    const { data: txId, error } = await this.client.rpc("rpc_settle_reimbursement", {
      p_household_id: input.householdId,
      p_reimbursement_id: input.reimbursementId,
      p_idempotency_key: input.idempotencyKey ?? generateIdempotencyKey("reimb"),
    });
    if (error) throw new Error(error.message);
    return txId as string;
  }

  async cancelReimbursement(input: {
    householdId: string;
    reimbursementId: string;
    newStatus: "rejected" | "cancelled";
    reason?: string;
    idempotencyKey?: string;
  }): Promise<string> {
    const { data: txId, error } = await this.client.rpc("rpc_cancel_reimbursement", {
      p_household_id: input.householdId,
      p_reimbursement_id: input.reimbursementId,
      p_new_status: input.newStatus,
      p_reason: input.reason ?? null,
      p_idempotency_key: input.idempotencyKey ?? generateIdempotencyKey("reimb_cx"),
    });
    if (error) throw new Error(error.message);
    return txId as string;
  }

  async contributeSavings(input: {
    householdId: string;
    savingsAccountId: string;
    sourceLedgerAccountId: string;
    amount: number;
    description?: string;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      savingsAccountId: z.string().uuid(),
      sourceLedgerAccountId: z.string().uuid(),
      amount: positiveAmountSchema,
      description: z.string().trim().min(2).max(240).default("Savings contribution"),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const { data: txId, error } = await this.client.rpc("rpc_contribute_savings", {
      p_household_id: data.householdId,
      p_savings_account_id: data.savingsAccountId,
      p_source_ledger_account_id: data.sourceLedgerAccountId,
      p_amount: data.amount,
      p_description: data.description,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("sav_dep"),
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(data.householdId);
    return txId as string;
  }

  async requestSavingsWithdrawal(input: {
    householdId: string;
    savingsAccountId: string;
    destinationLedgerAccountId: string;
    amount: number;
    purpose: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      savingsAccountId: z.string().uuid(),
      destinationLedgerAccountId: z.string().uuid(),
      amount: positiveAmountSchema,
      purpose: z.string().trim().min(2).max(240),
    });
    const data = schema.parse(input);
    const { data: id, error } = await this.client.rpc("rpc_request_savings_withdrawal", {
      p_household_id: data.householdId,
      p_savings_account_id: data.savingsAccountId,
      p_destination_ledger_account_id: data.destinationLedgerAccountId,
      p_amount: data.amount,
      p_purpose: data.purpose,
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(data.householdId);
    return id as string;
  }

  async decideSavingsWithdrawal(input: {
    householdId: string;
    requestId: string;
    decision: "approved" | "rejected";
    comment?: string;
  }): Promise<string> {
    const { data: status, error } = await this.client.rpc("rpc_decide_savings_withdrawal", {
      p_household_id: input.householdId,
      p_request_id: input.requestId,
      p_decision: input.decision,
      p_comment: input.comment ?? null,
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(input.householdId);
    return status as string;
  }

  async executeSavingsWithdrawal(input: {
    householdId: string;
    requestId: string;
    idempotencyKey?: string;
  }): Promise<string> {
    const { data: txId, error } = await this.client.rpc("rpc_execute_savings_withdrawal", {
      p_household_id: input.householdId,
      p_request_id: input.requestId,
      p_idempotency_key: input.idempotencyKey ?? generateIdempotencyKey("sav_wd"),
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(input.householdId);
    return txId as string;
  }

  async createMoneyRequest(input: {
    householdId: string;
    recipientUserId: string;
    amount: number;
    currency: string;
    purpose: string;
    envelopeId?: string | null;
    dueDate?: string | null;
    assignToCustody?: boolean;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      recipientUserId: z.string().uuid(),
      amount: positiveAmountSchema,
      currency: currencySchema,
      purpose: z.string().trim().min(2).max(240),
      envelopeId: z.string().uuid().nullable().optional(),
      dueDate: z.string().nullable().optional(),
      assignToCustody: z.boolean().default(true),
    });
    const data = schema.parse(input);
    const { data: id, error } = await this.client.rpc("rpc_create_money_request", {
      p_household_id: data.householdId,
      p_recipient_user_id: data.recipientUserId,
      p_amount: data.amount,
      p_currency: data.currency,
      p_purpose: data.purpose,
      p_envelope_id: data.envelopeId ?? null,
      p_due_date: data.dueDate || null,
      p_assign_to_custody: data.assignToCustody,
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(data.householdId);
    return id as string;
  }

  async updateMoneyRequestStatus(input: {
    householdId: string;
    requestId: string;
    action: "approve" | "reject" | "send" | "confirm_received" | "cancel";
    sourceLedgerAccountId?: string | null;
    notes?: string | null;
    idempotencyKey?: string;
  }): Promise<string> {
    const { data: status, error } = await this.client.rpc("rpc_update_money_request_status", {
      p_household_id: input.householdId,
      p_request_id: input.requestId,
      p_action: input.action,
      p_source_ledger_account_id: input.sourceLedgerAccountId ?? null,
      p_notes: input.notes ?? null,
      p_idempotency_key: input.idempotencyKey ?? generateIdempotencyKey("mr"),
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(input.householdId);
    return status as string;
  }

  async submitReconciliation(input: {
    householdId: string;
    currency: string;
    reportedBalance: number;
    explanation?: string | null;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      currency: currencySchema,
      reportedBalance: nonNegativeAmountSchema,
      explanation: z.string().max(400).nullable().optional(),
    });
    const data = schema.parse(input);
    const { data: id, error } = await this.client.rpc("rpc_submit_reconciliation", {
      p_household_id: data.householdId,
      p_currency: data.currency,
      p_reported_balance: data.reportedBalance,
      p_explanation: data.explanation ?? null,
    });
    if (error) throw new Error(error.message);
    return id as string;
  }

  async resolveDiscrepancy(input: {
    householdId: string;
    discrepancyId: string;
    postAdjustment: boolean;
    notes?: string | null;
    idempotencyKey?: string;
  }): Promise<string | null> {
    const { data: txId, error } = await this.client.rpc("rpc_resolve_discrepancy", {
      p_household_id: input.householdId,
      p_discrepancy_id: input.discrepancyId,
      p_post_adjustment: input.postAdjustment,
      p_notes: input.notes ?? null,
      p_idempotency_key: input.idempotencyKey ?? generateIdempotencyKey("disc"),
    });
    if (error) throw new Error(error.message);
    return (txId as string | null) ?? null;
  }

  async recordSplitExpense(input: {
    householdId: string;
    currency: string;
    description: string;
    splits: Array<{
      envelope_id?: string | null;
      source_ledger_account_id?: string | null;
      amount: number;
      category?: string | null;
      notes?: string | null;
    }>;
    merchantName?: string | null;
    paymentMethod?: string;
    occurredAt?: string;
    receiptPath?: string | null;
    tags?: string[];
    icon?: string | null;
    feeAmount?: number;
    feeLedgerAccountId?: string | null;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      currency: currencySchema,
      description: z.string().trim().min(2).max(240),
      splits: z
        .array(
          z.object({
            envelope_id: z.string().uuid().nullable().optional(),
            source_ledger_account_id: z.string().uuid().nullable().optional(),
            amount: positiveAmountSchema,
            category: z.string().max(80).nullable().optional(),
            notes: z.string().max(240).nullable().optional(),
          })
        )
        .min(2, "A split expense requires at least 2 lines"),
      merchantName: z.string().max(120).nullable().optional(),
      paymentMethod: z.string().max(40).default("cash"),
      occurredAt: z.string().optional(),
      receiptPath: z.string().max(500).nullable().optional(),
      tags: z.array(z.string().max(40)).default([]),
      icon: z.string().max(40).nullable().optional(),
      feeAmount: nonNegativeAmountSchema.default(0),
      feeLedgerAccountId: z.string().uuid().nullable().optional(),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const { data: expenseId, error } = await this.client.rpc("rpc_record_split_expense", {
      p_household_id: data.householdId,
      p_currency: data.currency,
      p_description: data.description,
      p_splits: data.splits,
      p_merchant_name: data.merchantName || null,
      p_payment_method: data.paymentMethod,
      p_occurred_at: data.occurredAt ?? new Date().toISOString(),
      p_receipt_path: data.receiptPath ?? null,
      p_tags: data.tags,
      p_icon: data.icon ?? null,
      p_fee_amount: data.feeAmount,
      p_fee_ledger_account_id: data.feeLedgerAccountId ?? null,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("split"),
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(data.householdId);
    return expenseId as string;
  }

  async payRecurringBill(input: {
    householdId: string;
    billId: string;
    actualAmount?: number | null;
    feeAmount?: number;
    paidAt?: string;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      billId: z.string().uuid(),
      actualAmount: positiveAmountSchema.nullable().optional(),
      feeAmount: nonNegativeAmountSchema.default(0),
      paidAt: z.string().optional(),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const { data: expenseId, error } = await this.client.rpc("rpc_pay_recurring_bill", {
      p_household_id: data.householdId,
      p_bill_id: data.billId,
      p_actual_amount: data.actualAmount ?? null,
      p_fee_amount: data.feeAmount,
      p_paid_at: data.paidAt ?? new Date().toISOString(),
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("bill"),
    });
    if (error) throw new Error(error.message);
    dispatchHouseholdPush(data.householdId);
    return expenseId as string;
  }

  async addTransactionComment(input: {
    householdId: string;
    transactionId: string;
    body: string;
    mentionedUserIds?: string[];
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      transactionId: z.string().uuid(),
      body: z.string().trim().min(1).max(1000),
      mentionedUserIds: z.array(z.string().uuid()).default([]),
    });
    const data = schema.parse(input);
    const { data: commentId, error } = await this.client.rpc("rpc_add_transaction_comment", {
      p_household_id: data.householdId,
      p_transaction_id: data.transactionId,
      p_body: data.body,
      p_mentioned_user_ids: data.mentionedUserIds,
    });
    if (error) throw new Error(error.message);
    return commentId as string;
  }

  async recordDebtPayment(input: {
    householdId: string;
    debtId: string;
    amount: number;
    interestAmount?: number;
    sourceEnvelopeId?: string | null;
    accountId?: string | null;
    feeAmount?: number;
    notes?: string | null;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      debtId: z.string().uuid(),
      amount: positiveAmountSchema,
      interestAmount: nonNegativeAmountSchema.default(0),
      sourceEnvelopeId: z.string().uuid().nullable().optional(),
      accountId: z.string().uuid().nullable().optional(),
      feeAmount: nonNegativeAmountSchema.default(0),
      notes: z.string().max(240).nullable().optional(),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const { data: paymentId, error } = await this.client.rpc("rpc_record_debt_payment", {
      p_household_id: data.householdId,
      p_debt_id: data.debtId,
      p_amount: data.amount,
      p_interest_amount: data.interestAmount,
      p_source_envelope_id: data.sourceEnvelopeId ?? null,
      p_account_id: data.accountId ?? null,
      p_fee_amount: data.feeAmount,
      p_notes: data.notes || null,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("debt"),
    });
    if (error) throw new Error(error.message);
    return paymentId as string;
  }

  async recordCreditCardSpend(input: {
    householdId: string;
    creditCardAccountId: string;
    spendingEnvelopeId: string;
    reserveEnvelopeId: string;
    amount: number;
    description: string;
    merchantName?: string | null;
    category?: string | null;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      creditCardAccountId: z.string().uuid(),
      spendingEnvelopeId: z.string().uuid(),
      reserveEnvelopeId: z.string().uuid(),
      amount: positiveAmountSchema,
      description: z.string().trim().min(2).max(240),
      merchantName: z.string().max(120).nullable().optional(),
      category: z.string().max(80).nullable().optional(),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const { data: expenseId, error } = await this.client.rpc("rpc_record_credit_card_spend", {
      p_household_id: data.householdId,
      p_credit_card_account_id: data.creditCardAccountId,
      p_spending_envelope_id: data.spendingEnvelopeId,
      p_reserve_envelope_id: data.reserveEnvelopeId,
      p_amount: data.amount,
      p_description: data.description,
      p_merchant_name: data.merchantName || null,
      p_category: data.category || null,
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("cc"),
    });
    if (error) throw new Error(error.message);
    return expenseId as string;
  }

  async recordSavingsOpeningBalance(input: {
    householdId: string;
    savingsAccountId: string;
    amount: number;
    description?: string;
    idempotencyKey?: string;
  }): Promise<string> {
    const schema = z.object({
      householdId: z.string().uuid(),
      savingsAccountId: z.string().uuid(),
      amount: positiveAmountSchema,
      description: z.string().max(240).optional(),
      idempotencyKey: z.string().optional(),
    });
    const data = schema.parse(input);
    const { data: txId, error } = await this.client.rpc("rpc_record_savings_opening_balance", {
      p_household_id: data.householdId,
      p_savings_account_id: data.savingsAccountId,
      p_amount: data.amount,
      p_description: data.description ?? "Existing savings opening balance",
      p_idempotency_key: data.idempotencyKey ?? generateIdempotencyKey("sav-open"),
    });
    if (error) throw new Error(error.message);
    return txId as string;
  }
}
