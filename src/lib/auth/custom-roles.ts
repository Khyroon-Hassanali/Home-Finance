import {
  DEFAULT_ROLE_PERMISSIONS,
  type HouseholdRole,
  type Permission,
} from "@/lib/auth/permissions";

export type FeatureKey =
  | "accounts"
  | "income"
  | "envelopes"
  | "custody"
  | "reimbursements"
  | "savings"
  | "expenses"
  | "requests"
  | "timeline"
  | "reports"
  | "members"
  | "settings";

export interface FeatureCrud {
  view: boolean;
  create: boolean;
  edit: boolean;
  delete: boolean;
}

export type FeaturePermissionMatrix = Record<FeatureKey, FeatureCrud>;

export interface CustomRoleRecord {
  id: string;
  household_id: string;
  name: string;
  description: string | null;
  base_role: HouseholdRole;
  feature_permissions: FeaturePermissionMatrix;
}

export interface FeaturePermissionSpec {
  key: FeatureKey;
  label: string;
  description: string;
  permissions: {
    view?: Permission[];
    create?: Permission[];
    edit?: Permission[];
    delete?: Permission[];
  };
}

export const FEATURE_PERMISSION_SPECS: readonly FeaturePermissionSpec[] = [
  {
    key: "accounts",
    label: "Accounts & FX",
    description: "Bank accounts, cash, mobile money, topup cards & transfers",
    permissions: {
      view: ["view_reports"],
      create: ["manage_accounts"],
      edit: ["manage_accounts", "transfer_funds"],
      delete: ["manage_accounts"],
    },
  },
  {
    key: "income",
    label: "Income",
    description: "Household salary and shared income entries",
    permissions: {
      view: ["view_reports"],
      create: ["record_income"],
      edit: ["record_income"],
      delete: ["reverse_transaction"],
    },
  },
  {
    key: "envelopes",
    label: "Envelopes & Budgets",
    description: "Monthly envelopes, sinking funds, schedules & rollover",
    permissions: {
      view: ["view_reports"],
      create: ["manage_envelopes"],
      edit: ["manage_envelopes", "allocate_budget", "close_budget_period"],
      delete: ["manage_envelopes"],
    },
  },
  {
    key: "custody",
    label: "Cash Custody & Missions",
    description: "Spending missions, cash advances & reconciliation",
    permissions: {
      view: ["view_reports"],
      create: ["start_mission", "transfer_cash"],
      edit: ["submit_reconciliation", "resolve_discrepancy"],
      delete: ["resolve_discrepancy"],
    },
  },
  {
    key: "reimbursements",
    label: "Reimbursements",
    description: "Wrong-envelope reimbursement obligations & settlements",
    permissions: {
      view: ["view_reports"],
      create: ["settle_reimbursement"],
      edit: ["settle_reimbursement"],
      delete: ["settle_reimbursement"],
    },
  },
  {
    key: "savings",
    label: "Savings & Assets",
    description: "Savings goals, assets portfolio, contributions & withdrawal approvals",
    permissions: {
      view: ["view_reports"],
      create: ["manage_savings", "request_savings_withdrawal"],
      edit: ["manage_savings", "approve_savings_withdrawal", "execute_savings_withdrawal"],
      delete: ["manage_savings"],
    },
  },
  {
    key: "expenses",
    label: "Expenses",
    description: "Recording purchases, bills, receipts & adjustments",
    permissions: {
      view: ["view_reports"],
      create: ["record_expense"],
      edit: ["record_expense"],
      delete: ["reverse_transaction"],
    },
  },
  {
    key: "requests",
    label: "Money Requests",
    description: "Requesting money from household members & approvals",
    permissions: {
      view: ["view_reports"],
      create: ["create_money_request"],
      edit: ["approve_money_request"],
      delete: ["approve_money_request"],
    },
  },
  {
    key: "timeline",
    label: "Ledger & Audit Trail",
    description: "Immutable transaction history and reversals",
    permissions: {
      view: ["view_reports"],
      delete: ["reverse_transaction"],
    },
  },
  {
    key: "reports",
    label: "Reports & Exports",
    description: "Financial analytics and CSV / Excel / PDF exports",
    permissions: {
      view: ["view_reports"],
    },
  },
  {
    key: "members",
    label: "Users & Invitations",
    description: "Manage members, custom roles, blocks & invitations",
    permissions: {
      view: ["manage_members"],
      create: ["manage_members"],
      edit: ["manage_members"],
      delete: ["manage_members"],
    },
  },
  {
    key: "settings",
    label: "Household Settings",
    description: "Country, modules, currencies, assets & bank charge rules",
    permissions: {
      view: ["manage_household"],
      edit: ["manage_household"],
    },
  },
];

export function emptyFeatureMatrix(): FeaturePermissionMatrix {
  const out = {} as FeaturePermissionMatrix;
  for (const spec of FEATURE_PERMISSION_SPECS) {
    out[spec.key] = { view: false, create: false, edit: false, delete: false };
  }
  return out;
}

export function defaultFeatureMatrix(baseRole: HouseholdRole): FeaturePermissionMatrix {
  const allowed = new Set<Permission>(DEFAULT_ROLE_PERMISSIONS[baseRole]);
  const out = emptyFeatureMatrix();
  for (const spec of FEATURE_PERMISSION_SPECS) {
    out[spec.key] = {
      view: (spec.permissions.view ?? []).some((p) => allowed.has(p)),
      create: (spec.permissions.create ?? []).some((p) => allowed.has(p)),
      edit: (spec.permissions.edit ?? []).some((p) => allowed.has(p)),
      delete: (spec.permissions.delete ?? []).some((p) => allowed.has(p)),
    };
  }
  return out;
}

/**
 * Compiles a 12-feature CRUD checkbox matrix into the flat PostgreSQL
 * `household_members.permissions` override map used by `has_household_permission`.
 */
export function compileFeatureMatrixToPermissions(
  matrix: FeaturePermissionMatrix
): Partial<Record<Permission, boolean>> {
  const map: Partial<Record<Permission, boolean>> = {};
  for (const spec of FEATURE_PERMISSION_SPECS) {
    const crud = matrix[spec.key];
    if (!crud) continue;
    for (const action of ["view", "create", "edit", "delete"] as const) {
      const perms = spec.permissions[action];
      if (!perms) continue;
      for (const p of perms) {
        map[p] = Boolean(map[p]) || Boolean(crud[action]);
      }
    }
  }
  return map;
}
