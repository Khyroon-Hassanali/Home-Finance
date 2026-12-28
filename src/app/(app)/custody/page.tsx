import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { CustodyClient } from "@/components/custody/custody-client";

export default async function CustodyPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "custody")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [
    membersRes,
    custodyRes,
    envelopesRes,
    missionsRes,
    transfersRes,
    reimbRes,
    reconRes,
    discRes,
  ] = await Promise.all([
    supabase
      .from("household_members")
      .select("user_id, profiles(full_name, email)")
      .eq("household_id", hid)
      .eq("status", "active"),
    supabase
      .from("ledger_accounts")
      .select("owner_user_id, currency, cached_balance")
      .eq("household_id", hid)
      .eq("kind", "custody"),
    supabase
      .from("envelopes")
      .select("id, name, currency, ledger_accounts(cached_balance)")
      .eq("household_id", hid)
      .eq("status", "active")
      .order("name", { ascending: true }),
    supabase
      .from("spending_missions")
      .select("*")
      .eq("household_id", hid)
      .order("created_at", { ascending: false }),
    supabase
      .from("cash_transfers")
      .select("*")
      .eq("household_id", hid)
      .order("created_at", { ascending: false }),
    supabase
      .from("reimbursements")
      .select("*")
      .eq("household_id", hid)
      .order("created_at", { ascending: false }),
    supabase
      .from("reconciliation_records")
      .select("*")
      .eq("household_id", hid)
      .order("reconciled_at", { ascending: false })
      .limit(30),
    supabase
      .from("financial_discrepancies")
      .select("*")
      .eq("household_id", hid)
      .order("created_at", { ascending: false }),
  ]);

  const extractBal = (rel: unknown): string => {
    if (!rel) return "0";
    if (Array.isArray(rel)) return String((rel[0] as { cached_balance?: string | number })?.cached_balance ?? "0");
    return String((rel as { cached_balance?: string | number })?.cached_balance ?? "0");
  };

  const envNameById = new Map(
    (envelopesRes.data ?? []).map((e) => [e.id as string, e.name as string])
  );

  const members = (membersRes.data ?? []).map((m) => {
    const p = (Array.isArray(m.profiles) ? m.profiles[0] : m.profiles) as
      | { full_name?: string; email?: string }
      | null;
    return {
      user_id: m.user_id as string,
      full_name: p?.full_name ?? p?.email ?? "Member",
      email: p?.email ?? "",
    };
  });

  return (
    <CustodyClient
      householdId={hid}
      baseCurrency={ctx.household.base_currency}
      currentUserId={ctx.user.id}
      canStartMission={canPerform(ctx.membership, "start_mission")}
      canManageEnvelopes={canPerform(ctx.membership, "manage_envelopes")}
      canTransferCash={canPerform(ctx.membership, "transfer_cash")}
      canSettleReimbursement={canPerform(ctx.membership, "settle_reimbursement")}
      canSubmitReconciliation={canPerform(ctx.membership, "submit_reconciliation")}
      canResolveDiscrepancy={canPerform(ctx.membership, "resolve_discrepancy")}
      members={members}
      custodyBalances={(custodyRes.data ?? []).map((c) => ({
        user_id: c.owner_user_id as string,
        currency: c.currency as string,
        balance: String(c.cached_balance),
      }))}
      envelopes={(envelopesRes.data ?? []).map((e) => ({
        id: e.id as string,
        name: e.name as string,
        currency: e.currency as string,
        balance: extractBal(e.ledger_accounts),
      }))}
      missions={(missionsRes.data ?? []).map((m) => ({
        id: m.id as string,
        source_envelope_id: m.source_envelope_id as string,
        source_envelope_name: envNameById.get(m.source_envelope_id as string) ?? "Envelope",
        custodian_user_id: m.custodian_user_id as string,
        currency: m.currency as string,
        amount_withdrawn: String(m.amount_withdrawn),
        amount_spent: String(m.amount_spent),
        amount_returned: String(m.amount_returned),
        amount_transferred_out: String(m.amount_transferred_out),
        purpose: m.purpose as string,
        expected_completion_date: (m.expected_completion_date as string | null) ?? null,
        status: m.status as string,
        created_at: m.created_at as string,
      }))}
      cashTransfers={(transfersRes.data ?? []).map((t) => ({
        id: t.id as string,
        from_user_id: t.from_user_id as string,
        to_user_id: t.to_user_id as string,
        currency: t.currency as string,
        amount: String(t.amount),
        purpose: t.purpose as string,
        status: t.status as string,
        created_at: t.created_at as string,
      }))}
      reimbursements={(reimbRes.data ?? []).map((r) => ({
        id: r.id as string,
        from_envelope_name: envNameById.get(r.from_envelope_id as string) ?? "Envelope",
        to_envelope_name: envNameById.get(r.to_envelope_id as string) ?? "Envelope",
        responsible_user_id: r.responsible_user_id as string,
        currency: r.currency as string,
        amount: String(r.amount),
        status: r.status as string,
        notes: (r.notes as string | null) ?? null,
        created_at: r.created_at as string,
      }))}
      reconciliations={(reconRes.data ?? []).map((r) => ({
        id: r.id as string,
        user_id: r.user_id as string,
        currency: r.currency as string,
        calculated_balance: String(r.calculated_balance),
        reported_balance: String(r.reported_balance),
        difference: String(r.difference),
        explanation: (r.explanation as string | null) ?? null,
        status: r.status as string,
        reconciled_at: r.reconciled_at as string,
      }))}
      discrepancies={(discRes.data ?? []).map((d) => ({
        id: d.id as string,
        user_id: d.user_id as string,
        currency: d.currency as string,
        amount: String(d.amount),
        explanation: (d.explanation as string | null) ?? null,
        status: d.status as string,
        created_at: d.created_at as string,
      }))}
    />
  );
}
