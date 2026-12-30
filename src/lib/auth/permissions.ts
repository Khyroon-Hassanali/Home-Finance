export type HouseholdRole = "owner" | "approver" | "member" | "viewer";

export type Permission =
  | "manage_household"
  | "manage_members"
  | "manage_accounts"
  | "record_income"
  | "transfer_funds"
  | "manage_envelopes"
  | "allocate_budget"
  | "close_budget_period"
  | "start_mission"
  | "record_expense"
  | "transfer_cash"
  | "settle_reimbursement"
  | "manage_savings"
  | "request_savings_withdrawal"
  | "approve_savings_withdrawal"
  | "execute_savings_withdrawal"
  | "create_money_request"
  | "approve_money_request"
  | "submit_reconciliation"
  | "resolve_discrepancy"
  | "reverse_transaction"
  | "view_reports";

export const DEFAULT_ROLE_PERMISSIONS: Record<HouseholdRole, readonly Permission[]> = {
  owner: [
    "manage_household",
    "manage_members",
    "manage_accounts",
    "record_income",
    "transfer_funds",
    "manage_envelopes",
    "allocate_budget",
    "close_budget_period",
    "start_mission",
    "record_expense",
    "transfer_cash",
    "settle_reimbursement",
    "manage_savings",
    "request_savings_withdrawal",
    "approve_savings_withdrawal",
    "execute_savings_withdrawal",
    "create_money_request",
    "approve_money_request",
    "submit_reconciliation",
    "resolve_discrepancy",
    "reverse_transaction",
    "view_reports",
  ],
  approver: [
    "manage_accounts",
    "record_income",
    "transfer_funds",
    "allocate_budget",
    "start_mission",
    "record_expense",
    "transfer_cash",
    "settle_reimbursement",
    "request_savings_withdrawal",
    "approve_savings_withdrawal",
    "execute_savings_withdrawal",
    "create_money_request",
    "approve_money_request",
    "submit_reconciliation",
    "resolve_discrepancy",
    "view_reports",
  ],
  member: [
    "record_income",
    "start_mission",
    "record_expense",
    "transfer_cash",
    "settle_reimbursement",
    "request_savings_withdrawal",
    "create_money_request",
    "submit_reconciliation",
    "view_reports",
  ],
  viewer: ["view_reports"],
};

export interface HouseholdMemberPermissionContext {
  role: HouseholdRole;
  status: "active" | "invited" | "suspended";
  permissions?: Partial<Record<Permission, boolean>> | null;
}

/**
 * Evaluates whether a household member has a given permission.
 * Note: Non-bypassable invariants (e.g. non-self approval and dual approval
 * for shared savings withdrawals) are ALWAYS enforced server-side and in PostgreSQL.
 */
export function canPerform(
  member: HouseholdMemberPermissionContext | null | undefined,
  permission: Permission
): boolean {
  if (!member || member.status !== "active") return false;
  const override = member.permissions?.[permission];
  if (typeof override === "boolean") return override;
  return DEFAULT_ROLE_PERMISSIONS[member.role].includes(permission);
}

export const ROLE_LABELS: Record<HouseholdRole, string> = {
  owner: "Owner / Admin",
  approver: "Approver",
  member: "Member",
  viewer: "Viewer",
};
