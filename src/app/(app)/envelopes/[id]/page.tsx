import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, CalendarClock, HandCoins } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { isSectionVisible } from "@/lib/household/visibility";
import { canPerform } from "@/lib/auth/permissions";
import { getHouseholdMemberNames } from "@/lib/household/members";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { formatMoney } from "@/lib/finance/money";
import { calculateScheduledFunding } from "@/lib/finance/calculators";
import {
  EnvelopeDetailActions,
  EnvelopeRevertTxButton,
  ScheduledCyclesManager,
} from "@/components/envelopes/envelope-detail-actions";
import { EnvelopeIcon } from "@/components/envelopes/envelope-icons";
import type { EnvelopePriority, PaymentInterval } from "@/lib/finance/types";
import { formatDateTime, formatShortDate } from "@/lib/utils";

export default async function EnvelopeDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");
  if (!isSectionVisible(ctx, "envelopes")) redirect("/dashboard");

  const supabase = await createServerSupabaseClient();
  const { data: env } = await supabase
    .from("envelopes")
    .select("*, ledger_accounts(cached_balance)")
    .eq("id", id)
    .eq("household_id", ctx.household.id)
    .maybeSingle();

  if (!env) notFound();

  const rel = env.ledger_accounts as
    | { cached_balance?: string | number }
    | Array<{ cached_balance?: string | number }>
    | null;
  const available = Array.isArray(rel)
    ? String(rel[0]?.cached_balance ?? "0")
    : String(rel?.cached_balance ?? "0");

  const [schedRes, cyclesRes, missionsRes, entriesRes, memberNames, periodRes] = await Promise.all([
    supabase
      .from("envelope_funding_schedules")
      .select("*")
      .eq("envelope_id", env.id)
      .maybeSingle(),
    supabase
      .from("scheduled_payment_cycles")
      .select("*")
      .eq("envelope_id", env.id)
      .order("due_date", { ascending: false }),
    supabase
      .from("spending_missions")
      .select("id, purpose, amount_withdrawn, amount_spent, amount_returned, amount_transferred_out, status, currency")
      .eq("source_envelope_id", env.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("ledger_entries")
      .select(
        "id, transaction_id, direction, amount, currency, created_at, ledger_transactions(id, description, tx_type, status, occurred_at, initiated_by, fee_amount)"
      )
      .eq("ledger_account_id", env.ledger_account_id)
      .order("created_at", { ascending: false })
      .limit(50),
    getHouseholdMemberNames(supabase, ctx.household.id, ctx.user),
    supabase
      .from("budget_periods")
      .select("id")
      .eq("household_id", ctx.household.id)
      .eq("status", "active")
      .order("start_date", { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);

  const inCustody = (missionsRes.data ?? []).reduce((sum, m) => {
    const rem =
      Number(m.amount_withdrawn) -
      Number(m.amount_spent) -
      Number(m.amount_returned) -
      Number(m.amount_transferred_out);
    return sum + Math.max(0, rem);
  }, 0);

  const sched = schedRes.data
    ? calculateScheduledFunding({
        targetAmount: String(schedRes.data.target_payment_amount),
        currentBalance: available,
        currency: env.currency as string,
        interval: schedRes.data.payment_interval as PaymentInterval,
        customIntervalMonths: (schedRes.data.custom_interval_months as number | null) ?? null,
        fundingStartDate: schedRes.data.funding_start_date as string,
        nextPaymentDate: schedRes.data.next_payment_date as string,
        configuredMonthlyContribution: String(schedRes.data.monthly_contribution),
      })
    : null;

  const canManage = canPerform(ctx.membership, "manage_envelopes");
  const canAllocate = canPerform(ctx.membership, "allocate_budget");
  const canReverse = canPerform(ctx.membership, "reverse_transaction") || canAllocate;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button asChild variant="outline" size="icon">
            <Link href="/envelopes">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-white shadow-xs"
            style={{ backgroundColor: String(env.color ?? "#0f766e") }}
          >
            <EnvelopeIcon name={String(env.icon ?? "wallet")} className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{env.name as string}</h1>
            <p className="text-sm text-muted-foreground capitalize">
              {env.envelope_type as string} envelope · {env.priority as string} · {(env.rollover_rule as string).replace(/_/g, " ")}
            </p>
          </div>
        </div>
        <EnvelopeDetailActions
          householdId={ctx.household.id}
          currency={String(env.currency)}
          availableBalance={available}
          activePeriodId={(periodRes.data?.id as string | null) ?? null}
          canManage={canManage}
          canAllocateBudget={canAllocate}
          envelope={{
            id: String(env.id),
            name: String(env.name),
            description: (env.description as string | null) ?? null,
            icon: String(env.icon ?? "wallet"),
            color: String(env.color ?? "#0f766e"),
            priority: env.priority as EnvelopePriority,
            envelope_type: env.envelope_type as "monthly" | "accumulation" | "flexible",
            rollover_rule: env.rollover_rule as "return_to_pool" | "keep_in_envelope" | "custom",
            monthly_target: String(env.monthly_target ?? "0"),
            scheduled_funding_enabled: Boolean(env.scheduled_funding_enabled),
          }}
          schedule={
            schedRes.data
              ? {
                  target_payment_amount: String(schedRes.data.target_payment_amount),
                  payment_interval: schedRes.data.payment_interval as PaymentInterval,
                  custom_interval_months:
                    (schedRes.data.custom_interval_months as number | null) ?? null,
                  first_payment_date: String(schedRes.data.first_payment_date),
                  next_payment_date: String(schedRes.data.next_payment_date),
                  funding_start_date: String(schedRes.data.funding_start_date),
                  monthly_contribution: String(schedRes.data.monthly_contribution),
                }
              : null
          }
        />
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Available Balance</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatMoney(available, env.currency as string)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <HandCoins className="h-4 w-4 text-info" />
              In Cash Custody
            </CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatMoney(inCustody, env.currency as string)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Monthly Target</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {formatMoney(String(env.monthly_target), env.currency as string)}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      {sched && schedRes.data ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarClock className="h-5 w-5 text-primary" />
              Scheduled Funding Status
            </CardTitle>
            <CardDescription>
              Next payment due {formatShortDate(schedRes.data.next_payment_date as string)} ({sched.daysRemaining} days remaining)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 text-sm">
              <div className="rounded-lg bg-secondary/60 p-3">
                <p className="text-xs text-muted-foreground">Target</p>
                <p className="font-bold tabular-nums">{formatMoney(sched.targetAmount, env.currency as string)}</p>
              </div>
              <div className="rounded-lg bg-secondary/60 p-3">
                <p className="text-xs text-muted-foreground">Expected by Today</p>
                <p className="font-bold tabular-nums">{formatMoney(sched.expectedByToday, env.currency as string)}</p>
              </div>
              <div className="rounded-lg bg-secondary/60 p-3">
                <p className="text-xs text-muted-foreground">Shortfall</p>
                <p className="font-bold tabular-nums text-warning">{formatMoney(sched.fundingShortfall, env.currency as string)}</p>
              </div>
              <div className="rounded-lg bg-secondary/60 p-3">
                <p className="text-xs text-muted-foreground">Monthly Needed</p>
                <p className="font-bold tabular-nums">{formatMoney(sched.monthlyFundingRequirement, env.currency as string)}</p>
              </div>
            </div>

            <ScheduledCyclesManager
              householdId={ctx.household.id}
              canManage={canManage}
              cycles={(cyclesRes.data ?? []).map((c) => ({
                id: String(c.id),
                due_date: String(c.due_date),
                target_amount: String(c.target_amount),
                currency: String(c.currency),
                status: String(c.status),
                paid_at: (c.paid_at as string | null) ?? null,
              }))}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>Recent Envelope Transactions</CardTitle>
          <CardDescription>Immutable double-entry movements touching this envelope</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Activity</TableHead>
                <TableHead>By</TableHead>
                <TableHead>Direction</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                {canReverse ? <TableHead className="text-right">Action</TableHead> : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {(entriesRes.data ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={canReverse ? 6 : 5} className="text-center text-muted-foreground py-6">
                    No ledger entries yet for this envelope.
                  </TableCell>
                </TableRow>
              ) : (
                (entriesRes.data ?? []).map((entry) => {
                  const tx = (
                    Array.isArray(entry.ledger_transactions)
                      ? entry.ledger_transactions[0]
                      : entry.ledger_transactions
                  ) as {
                    id?: string;
                    description?: string;
                    tx_type?: string;
                    status?: string;
                    occurred_at?: string;
                    initiated_by?: string;
                    fee_amount?: string | number;
                  } | null;
                  const parentTxId = tx?.id ?? (entry.transaction_id as string | null) ?? null;
                  const isRevertible =
                    Boolean(parentTxId) &&
                    tx?.status === "completed" &&
                    (tx?.tx_type === "envelope_allocation" || tx?.tx_type === "opening_balance");

                  return (
                    <TableRow key={entry.id as string}>
                      <TableCell className="text-muted-foreground whitespace-nowrap">
                        {formatDateTime(tx?.occurred_at ?? (entry.created_at as string))}
                      </TableCell>
                      <TableCell>
                        <p className="font-medium">{tx?.description ?? "Entry"}</p>
                        <p className="text-xs text-muted-foreground capitalize">
                          {(tx?.tx_type ?? "").replace(/_/g, " ")}
                          {tx?.status === "reversed" ? " · Reversed" : ""}
                          {Number(tx?.fee_amount ?? 0) > 0
                            ? ` · Bank fee: ${formatMoney(tx?.fee_amount, entry.currency as string)}`
                            : ""}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                        {(tx?.initiated_by && memberNames[tx.initiated_by]) || "System"}
                      </TableCell>
                      <TableCell>
                        <Badge variant={entry.direction === "debit" ? "success" : "secondary"}>
                          {entry.direction === "debit" ? "In (+)" : "Out (-)"}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-semibold tabular-nums">
                        {formatMoney(String(entry.amount), entry.currency as string)}
                      </TableCell>
                      {canReverse ? (
                        <TableCell className="text-right">
                          {isRevertible && parentTxId ? (
                            <EnvelopeRevertTxButton
                              householdId={ctx.household.id}
                              transactionId={parentTxId}
                              txType={String(tx?.tx_type)}
                              description={tx?.description ?? "Transaction"}
                              amountLabel={formatMoney(String(entry.amount), entry.currency as string)}
                            />
                          ) : null}
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
