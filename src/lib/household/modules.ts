export type HouseholdModuleKey =
  | "envelopes"
  | "budgets"
  | "cash_custody"
  | "savings_approvals"
  | "money_requests"
  | "multi_currency"
  | "daily_reconciliation";

export type HouseholdModules = Record<HouseholdModuleKey, boolean>;

export interface HouseholdModuleOption {
  key: HouseholdModuleKey;
  label: string;
  description: string;
  category: "planning" | "accountability" | "wealth";
}

export const DEFAULT_HOUSEHOLD_MODULES: HouseholdModules = {
  envelopes: true,
  budgets: true,
  cash_custody: true,
  savings_approvals: true,
  money_requests: true,
  multi_currency: true,
  daily_reconciliation: true,
};

export const HOUSEHOLD_MODULE_OPTIONS: HouseholdModuleOption[] = [
  {
    key: "envelopes",
    label: "Cash Envelopes & Cash Pool",
    description: "Allocate withdrawn salary cash into physical or virtual spending envelopes with rollovers.",
    category: "planning",
  },
  {
    key: "budgets",
    label: "Category Budgets & Sinking Funds",
    description: "Track monthly spending limits and scheduled upcoming payments (rent, fees, insurance).",
    category: "planning",
  },
  {
    key: "cash_custody",
    label: "Cash Custody & Spending Missions",
    description: "Track cash handed to members, unspent change, returns, and wrong-envelope reimbursements.",
    category: "accountability",
  },
  {
    key: "savings_approvals",
    label: "Savings Goals & Dual Approvals",
    description: "Manage emergency/target savings with mandatory approval workflows for withdrawals.",
    category: "wealth",
  },
  {
    key: "money_requests",
    label: "Member Money Requests",
    description: "Let household members request money, send funds, and confirm receipt.",
    category: "accountability",
  },
  {
    key: "multi_currency",
    label: "Multi-Currency & Crypto Tracking",
    description: "Hold balances in TZS, USD, EUR, GBP, KES, plus segregated BTC, ETH, and USDT.",
    category: "wealth",
  },
  {
    key: "daily_reconciliation",
    label: "Daily Cash Reconciliation",
    description: "Compare physical cash in hand against ledger expectations and log discrepancies.",
    category: "accountability",
  },
];

export const MODULE_PRESETS: Array<{
  id: string;
  label: string;
  modules: HouseholdModules;
}> = [
  {
    id: "cash_envelopes",
    label: "Cash Envelopes",
    modules: {
      envelopes: true,
      budgets: false,
      cash_custody: true,
      savings_approvals: true,
      money_requests: true,
      multi_currency: true,
      daily_reconciliation: true,
    },
  },
  {
    id: "digital_budgets",
    label: "Digital Budgets",
    modules: {
      envelopes: false,
      budgets: true,
      cash_custody: false,
      savings_approvals: true,
      money_requests: false,
      multi_currency: true,
      daily_reconciliation: false,
    },
  },
  {
    id: "full_suite",
    label: "All Features",
    modules: { ...DEFAULT_HOUSEHOLD_MODULES },
  },
];

export function normalizeHouseholdModules(raw: unknown): HouseholdModules {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_HOUSEHOLD_MODULES };
  }
  const obj = raw as Record<string, unknown>;
  return {
    envelopes: typeof obj.envelopes === "boolean" ? obj.envelopes : true,
    budgets: typeof obj.budgets === "boolean" ? obj.budgets : true,
    cash_custody: typeof obj.cash_custody === "boolean" ? obj.cash_custody : true,
    savings_approvals:
      typeof obj.savings_approvals === "boolean" ? obj.savings_approvals : true,
    money_requests: typeof obj.money_requests === "boolean" ? obj.money_requests : true,
    multi_currency: typeof obj.multi_currency === "boolean" ? obj.multi_currency : true,
    daily_reconciliation:
      typeof obj.daily_reconciliation === "boolean" ? obj.daily_reconciliation : true,
  };
}

export function getBudgetSectionLabel(modules: HouseholdModules): string {
  if (modules.envelopes && modules.budgets) return "Envelopes & Budgets";
  if (modules.envelopes) return "Envelopes";
  return "Budgets";
}
