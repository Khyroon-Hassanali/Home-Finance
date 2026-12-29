import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { getRetentionCutoffDate } from "@/lib/household/retention";
import { canPerform } from "@/lib/auth/permissions";
import {
  formatLedgerAccountName,
  getHouseholdMemberNames,
} from "@/lib/household/members";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getLiveFxRates } from "@/lib/finance/live-fx";
import { TimelineClient } from "@/components/timeline/timeline-client";

export default async function TimelinePage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "timeline")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;
  const retentionCutoff = getRetentionCutoffDate(ctx.dataRetentionPolicy);

  let txQuery = supabase
    .from("ledger_transactions")
    .select(
      "id, tx_type, status, currency, amount, exchange_rate, source_ledger_account_id, destination_ledger_account_id, initiated_by, description, occurred_at"
    )
    .eq("household_id", hid)
    .order("occurred_at", { ascending: false })
    .limit(200);
  if (retentionCutoff) {
    txQuery = txQuery.gte("occurred_at", retentionCutoff.toISOString());
  }

  let auditQuery = supabase
    .from("audit_logs")
    .select("id, actor_user_id, action, entity_type, entity_id, payload, created_at")
    .eq("household_id", hid)
    .order("created_at", { ascending: false })
    .limit(150);
  if (retentionCutoff) {
    auditQuery = auditQuery.gte("created_at", retentionCutoff.toISOString());
  }

  const [txRes, accRes, auditRes, memberNames, ratesRes] = await Promise.all([
    txQuery,
    supabase
      .from("ledger_accounts")
      .select("id, name, kind")
      .eq("household_id", hid),
    auditQuery,
    getHouseholdMemberNames(supabase, hid, ctx.user),
    supabase
      .from("exchange_rates")
      .select("base_currency, quote_currency, rate, effective_at")
      .eq("household_id", hid)
      .order("effective_at", { ascending: false }),
  ]);

  const liveFx = await getLiveFxRates(ctx.household.base_currency, ratesRes.data ?? []);

  const accNameMap = new Map(
    (accRes.data ?? []).map((a) => [
      a.id as string,
      formatLedgerAccountName(a.name as string, a.kind as string) ?? (a.name as string),
    ])
  );

  // Resolve real destination envelope names for multi-envelope allocations
  const rawTxs = txRes.data ?? [];
  const allTxIds = rawTxs.map((t) => t.id as string);
  const multiDestIds = rawTxs
    .filter((t) => t.tx_type === "envelope_allocation" && !t.destination_ledger_account_id)
    .map((t) => t.id as string);

  const allocDestLabels = new Map<string, string>();
  const tagsByTx = new Map<string, string[]>();
  const commentCounts = new Map<string, number>();

  await Promise.all([
    multiDestIds.length > 0
      ? supabase
          .from("ledger_entries")
          .select("transaction_id, ledger_account_id")
          .eq("household_id", hid)
          .eq("direction", "debit")
          .in("transaction_id", multiDestIds)
          .then(({ data: allocEntries }) => {
            const namesByTx = new Map<string, string[]>();
            for (const e of allocEntries ?? []) {
              const txId = String(e.transaction_id);
              const label = accNameMap.get(String(e.ledger_account_id)) ?? "Envelope";
              const cleanLabel = label.replace(/\s+Envelope$/i, "");
              const arr = namesByTx.get(txId) ?? [];
              if (!arr.includes(cleanLabel)) arr.push(cleanLabel);
              namesByTx.set(txId, arr);
            }
            for (const [txId, names] of namesByTx.entries()) {
              allocDestLabels.set(
                txId,
                names.length <= 2
                  ? names.join(", ")
                  : `${names.slice(0, 2).join(", ")} + ${names.length - 2} more`
              );
            }
          })
      : Promise.resolve(),
    allTxIds.length > 0
      ? supabase
          .from("transaction_tags")
          .select("transaction_id, tag")
          .eq("household_id", hid)
          .in("transaction_id", allTxIds)
          .then(({ data: tagRows }) => {
            for (const r of tagRows ?? []) {
              const txId = String(r.transaction_id);
              const list = tagsByTx.get(txId) ?? [];
              list.push(String(r.tag));
              tagsByTx.set(txId, list);
            }
          })
      : Promise.resolve(),
    allTxIds.length > 0
      ? supabase
          .from("transaction_comments")
          .select("transaction_id")
          .eq("household_id", hid)
          .in("transaction_id", allTxIds)
          .then(({ data: cRows }) => {
            for (const r of cRows ?? []) {
              const txId = String(r.transaction_id);
              commentCounts.set(txId, (commentCounts.get(txId) ?? 0) + 1);
            }
          })
      : Promise.resolve(),
  ]);

  return (
    <TimelineClient
      householdId={hid}
      userId={ctx.user.id}
      baseCurrency={ctx.household.base_currency}
      liveRatesToBase={liveFx.ratesToBase}
      canReverse={canPerform(ctx.membership, "reverse_transaction")}
      memberNames={memberNames}
      transactions={rawTxs.map((t) => ({
        id: t.id as string,
        tx_type: t.tx_type as string,
        status: t.status as string,
        currency: t.currency as string,
        amount: String(t.amount),
        exchange_rate: t.exchange_rate ? String(t.exchange_rate) : null,
        source_name: t.source_ledger_account_id
          ? (accNameMap.get(t.source_ledger_account_id as string) ?? null)
          : null,
        destination_name: t.destination_ledger_account_id
          ? (accNameMap.get(t.destination_ledger_account_id as string) ?? null)
          : (allocDestLabels.get(t.id as string) ?? null),
        initiated_by: t.initiated_by as string,
        description: t.description as string,
        occurred_at: t.occurred_at as string,
        tags: tagsByTx.get(t.id as string) ?? [],
        comment_count: commentCounts.get(t.id as string) ?? 0,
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
