import type { HouseholdRole } from "@/lib/auth/permissions";
import type { HouseholdModules } from "@/lib/household/modules";
import type { DataRetentionPolicy } from "@/lib/household/retention";

export type FinancialAccountType =
  | "bank"
  | "cash_in_hand"
  | "cash_pool"
  | "physical_savings"
  | "mobile_money"
  | "topup_card"
  | "credit_card"
  | "payment_platform"
  | "business_account"
  | "other"
  | "crypto";

export type LedgerAccountKind =
  | "bank"
  | "cash_pool"
  | "envelope"
  | "custody"
  | "savings"
  | "crypto"
  | "system_income"
  | "system_expense"
  | "system_equity"
  | "system_fx_clearing"
  | "system_fee"
  | "system_reimbursement_clearing"
  | "system_discrepancy";

export type EnvelopeType = "monthly" | "accumulation" | "flexible";
export type EnvelopePriority = "essential" | "important" | "optional";
export type RolloverRule = "return_to_pool" | "keep_in_envelope" | "custom";
export type PaymentInterval = "monthly" | "quarterly" | "semiannual" | "yearly" | "custom";
export type BudgetPeriodStatus = "planned" | "active" | "closed";

export type LedgerTxType =
  | "opening_balance"
  | "income"
  | "bank_withdrawal"
  | "account_transfer"
  | "fx_conversion"
  | "envelope_allocation"
  | "envelope_transfer"
  | "envelope_rollover"
  | "cash_advance"
  | "expense"
  | "cash_return"
  | "cash_transfer"
  | "reimbursement_earmark"
  | "reimbursement_settlement"
  | "savings_contribution"
  | "savings_withdrawal"
  | "money_request_transfer"
  | "discrepancy_adjustment"
  | "reversal"
  | "adjustment";

export type LedgerTxStatus = "pending" | "completed" | "reversed" | "failed";
export type MissionStatus = "open" | "partially_settled" | "settled" | "discrepancy";
export type CashTransferStatus = "pending" | "completed" | "rejected" | "cancelled";
export type ReimbursementStatus =
  | "pending"
  | "awaiting_cash_transfer"
  | "awaiting_confirmation"
  | "completed"
  | "rejected"
  | "cancelled";

export type SavingsType =
  | "emergency"
  | "holiday"
  | "education"
  | "investment"
  | "retirement"
  | "major_purchase"
  | "fx_savings"
  | "physical_cash"
  | "other";

export type WithdrawalStatus =
  | "pending_approval"
  | "approved"
  | "rejected"
  | "executed"
  | "cancelled";

export type MoneyRequestStatus =
  | "requested"
  | "approved"
  | "rejected"
  | "sent"
  | "received"
  | "completed"
  | "cancelled";

export interface Household {
  id: string;
  name: string;
  base_currency: string;
  budget_start_day: number;
  expected_salary_day: number;
  shared_savings_approvals: number;
  enabled_modules?: HouseholdModules;
  declared_currencies?: string[];
  declared_cryptos?: string[];
  country_code?: string;
  require_bank_charges?: boolean;
  data_retention_policy?: DataRetentionPolicy;
  hidden_features?: {
    hide_crypto?: boolean;
    hide_fx?: boolean;
    hidden_sections?: string[];
  };
  created_by: string;
  created_at: string;
}

export interface HouseholdMembership {
  id: string;
  household_id: string;
  user_id: string;
  role: HouseholdRole;
  is_super_admin?: boolean;
  status: "active" | "invited" | "suspended";
  permissions: Record<string, boolean>;
  household?: Household;
}

export interface FinancialAccountRow {
  id: string;
  household_id: string;
  ledger_account_id: string;
  name: string;
  account_type: FinancialAccountType;
  currency: string;
  opening_balance: string;
  custodian_user_id: string | null;
  description: string | null;
  is_archived: boolean;
  is_cash_pool: boolean;
  created_at: string;
  cached_balance?: string;
}

export interface ExchangeRateRow {
  id: string;
  household_id: string;
  base_currency: string;
  quote_currency: string;
  rate: string;
  source: string;
  effective_at: string;
}

export interface EnvelopeRow {
  id: string;
  household_id: string;
  ledger_account_id: string;
  name: string;
  description: string | null;
  icon: string;
  color: string;
  priority: EnvelopePriority;
  envelope_type: EnvelopeType;
  currency: string;
  monthly_target: string;
  rollover_rule: RolloverRule;
  scheduled_funding_enabled: boolean;
  status: "active" | "archived";
  cached_balance?: string;
}
