import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { RequestsClient } from "@/components/requests/requests-client";

export default async function RequestsPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "requests")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [membersRes, envRes, accRes, reqRes] = await Promise.all([
    supabase
      .from("household_members")
      .select("user_id, profiles(full_name, email)")
      .eq("household_id", hid)
      .eq("status", "active"),
    supabase
      .from("envelopes")
      .select("id, name, currency, ledger_account_id")
      .eq("household_id", hid)
      .eq("status", "active")
      .order("name", { ascending: true }),
    supabase
      .from("financial_accounts")
      .select("ledger_account_id, name, currency")
      .eq("household_id", hid)
      .eq("is_archived", false),
    supabase
      .from("money_requests")
      .select("*")
      .eq("household_id", hid)
      .order("created_at", { ascending: false }),
  ]);

  const envNameById = new Map(
    (envRes.data ?? []).map((e) => [e.id as string, e.name as string])
  );

  const members = (membersRes.data ?? []).map((m) => {
    const p = (Array.isArray(m.profiles) ? m.profiles[0] : m.profiles) as
      | { full_name?: string; email?: string }
      | null;
    return {
      user_id: m.user_id as string,
      full_name: p?.full_name ?? p?.email ?? "Member",
    };
  });

  return (
    <RequestsClient
      householdId={hid}
      baseCurrency={ctx.household.base_currency}
      currentUserId={ctx.user.id}
      canCreate={canPerform(ctx.membership, "create_money_request")}
      canTransfer={canPerform(ctx.membership, "transfer_funds")}
      members={members}
      envelopes={(envRes.data ?? []).map((e) => ({
        id: e.id as string,
        name: e.name as string,
        currency: e.currency as string,
        ledger_account_id: e.ledger_account_id as string,
      }))}
      accounts={(accRes.data ?? []).map((a) => ({
        ledger_account_id: a.ledger_account_id as string,
        name: a.name as string,
        currency: a.currency as string,
      }))}
      requests={(reqRes.data ?? []).map((r) => ({
        id: r.id as string,
        requester_user_id: r.requester_user_id as string,
        recipient_user_id: r.recipient_user_id as string,
        envelope_id: (r.envelope_id as string | null) ?? null,
        envelope_name: r.envelope_id ? (envNameById.get(r.envelope_id as string) ?? null) : null,
        currency: r.currency as string,
        amount: String(r.amount),
        purpose: r.purpose as string,
        due_date: (r.due_date as string | null) ?? null,
        status: r.status as string,
        created_at: r.created_at as string,
      }))}
    />
  );
}
