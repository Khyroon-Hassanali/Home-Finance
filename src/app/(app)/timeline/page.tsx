import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getLiveFxRates } from "@/lib/finance/live-fx";
import { TimelineClient } from "@/components/timeline/timeline-client";

export default async function TimelinePage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "timeline")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [txRes, accRes, auditRes, membersRes, ratesRes] = await Promise.all([
    supabase
      .from("ledger_transactions")
      .select("id, tx_type, status, currency, amount, exchange_rate, source_ledger_account_id, destination_ledger_account_id, initiated_by, description, occurred_at")
      .eq("household_id", hid)
      .order("occurred_at", { ascending: false })
      .limit(200),
    supabase
      .from("ledger_accounts")
      .select("id, name")
      .eq("household_id", hid),
    supabase
      .from("audit_logs")
      .select("id, actor_user_id, action, entity_type, entity_id, payload, created_at")
      .eq("household_id", hid)
      .order("created_at", { ascending: false })
      .limit(150),
    supabase
      .from("household_members")
      .select("user_id, profiles(full_name, email)")
      .eq("household_id", hid),
    supabase
      .from("exchange_rates")
      .select("base_currency, quote_currency, rate, effective_at")
      .eq("household_id", hid)
      .order("effective_at", { ascending: false }),
  ]);

  const liveFx = await getLiveFxRates(ctx.household.base_currency, ratesRes.data ?? []);

  const accNameMap = new Map(
    (accRes.data ?? []).map((a) => [a.id as string, a.name as string])
  );
  const memberNames: Record<string, string> = {};
  for (const m of membersRes.data ?? []) {
    const p = (Array.isArray(m.profiles) ? m.profiles[0] : m.profiles) as
      | { full_name?: string; email?: string }
      | null;
    memberNames[m.user_id as string] = p?.full_name ?? p?.email ?? "Member";
  }

  return (
    <TimelineClient
      householdId={hid}
      baseCurrency={ctx.household.base_currency}
      liveRatesToBase={liveFx.ratesToBase}
      canReverse={canPerform(ctx.membership, "reverse_transaction")}
      memberNames={memberNames}
      transactions={(txRes.data ?? []).map((t) => ({
        id: t.id as string,
        tx_type: t.tx_type as string,
        status: t.status as string,
        currency: t.currency as string,
        amount: String(t.amount),
        exchange_rate: t.exchange_rate ? String(t.exchange_rate) : null,
        source_name: t.source_ledger_account_id ? (accNameMap.get(t.source_ledger_account_id as string) ?? null) : null,
        destination_name: t.destination_ledger_account_id ? (accNameMap.get(t.destination_ledger_account_id as string) ?? null) : null,
        initiated_by: t.initiated_by as string,
        description: t.description as string,
        occurred_at: t.occurred_at as string,
      }))}
      auditLogs={(auditRes.data ?? []).map((a) => ({
        id: a.id as string,
        actor_user_id: a.actor_user_id as string,
        action: a.action as string,
        entity_type: a.entity_type as string,
        entity_id: (a.entity_id as string | null) ?? null,
        payload: (a.payload ?? {}) as Record<string, unknown>,
        created_at: a.created_at as string,
      }))}
    />
  );
}
