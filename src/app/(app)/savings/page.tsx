import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  SavingsClient,
  type SavingsAccountItem,
  type WithdrawalRequestItem,
} from "@/components/savings/savings-client";

export default async function SavingsPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "savings")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [savingsRes, accountsRes, requestsRes, approvalsRes, membersRes] = await Promise.all([
    supabase
      .from("savings_accounts")
      .select("*, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("status", "active")
      .order("name", { ascending: true }),
    supabase
      .from("financial_accounts")
      .select("ledger_account_id, name, currency, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("is_archived", false),
    supabase
      .from("savings_withdrawal_requests")
      .select("*")
      .eq("household_id", hid)
      .order("created_at", { ascending: false }),
    supabase
      .from("approval_records")
      .select("*")
      .eq("household_id", hid)
      .eq("entity_type", "savings_withdrawal_request")
      .order("decided_at", { ascending: true }),
    supabase
      .from("household_members")
      .select("user_id, profiles(full_name, email)")
      .eq("household_id", hid),
  ]);

  const extractBal = (rel: unknown): string => {
    if (!rel) return "0";
    if (Array.isArray(rel)) return String((rel[0] as { cached_balance?: string | number })?.cached_balance ?? "0");
    return String((rel as { cached_balance?: string | number })?.cached_balance ?? "0");
  };

  const memberNames: Record<string, string> = {};
  for (const m of membersRes.data ?? []) {
    const p = (Array.isArray(m.profiles) ? m.profiles[0] : m.profiles) as
      | { full_name?: string; email?: string }
      | null;
    memberNames[m.user_id as string] = p?.full_name ?? p?.email ?? "Member";
  }

  const savingsAccounts: SavingsAccountItem[] = (savingsRes.data ?? []).map((s) => ({
    id: s.id as string,
    ledger_account_id: s.ledger_account_id as string,
    name: s.name as string,
    savings_type: s.savings_type as SavingsAccountItem["savings_type"],
    currency: s.currency as string,
    target_amount: s.target_amount ? String(s.target_amount) : null,
    target_date: (s.target_date as string | null) ?? null,
    description: (s.description as string | null) ?? null,
    is_shared: Boolean(s.is_shared),
    required_approvals: Number(s.required_approvals),
    balance: extractBal(s.ledger_accounts),
  }));

  const savNameById = new Map(savingsAccounts.map((s) => [s.id, s.name]));

  const withdrawalRequests: WithdrawalRequestItem[] = (requestsRes.data ?? []).map((r) => ({
    id: r.id as string,
    savings_account_id: r.savings_account_id as string,
    savings_account_name: savNameById.get(r.savings_account_id as string) ?? "Savings",
    requested_by: r.requested_by as string,
    currency: r.currency as string,
    amount: String(r.amount),
    purpose: r.purpose as string,
    required_approvals: Number(r.required_approvals),
    approval_count: Number(r.approval_count),
    status: r.status as string,
    created_at: r.created_at as string,
    executed_at: (r.executed_at as string | null) ?? null,
    approvals: (approvalsRes.data ?? [])
      .filter((a) => a.entity_id === r.id)
      .map((a) => ({
        id: a.id as string,
        approver_user_id: a.approver_user_id as string,
        decision: a.decision as "approved" | "rejected",
        comment: (a.comment as string | null) ?? null,
        decided_at: a.decided_at as string,
      })),
  }));

  return (
    <SavingsClient
      householdId={hid}
      baseCurrency={ctx.household.base_currency}
      currentUserId={ctx.user.id}
      canManageSavings={canPerform(ctx.membership, "manage_savings")}
      canRequestWithdrawal={canPerform(ctx.membership, "request_savings_withdrawal")}
      canApproveWithdrawal={canPerform(ctx.membership, "approve_savings_withdrawal")}
      canExecuteWithdrawal={canPerform(ctx.membership, "execute_savings_withdrawal")}
      memberNames={memberNames}
      savingsAccounts={savingsAccounts}
      fundingAccounts={(accountsRes.data ?? []).map((a) => ({
        ledger_account_id: a.ledger_account_id as string,
        name: a.name as string,
        currency: a.currency as string,
        balance: extractBal(a.ledger_accounts),
      }))}
      withdrawalRequests={withdrawalRequests}
    />
  );
}
