import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getHouseholdMemberNames } from "@/lib/household/members";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import { getLiveFxRates } from "@/lib/finance/live-fx";

const querySchema = z.object({
  householdId: z.string().uuid(),
  kind: z.enum([
    "account",
    "envelope",
    "savings",
    "custody",
    "expense",
    "income_ledger",
    "side_income",
  ]),
  id: z.string().uuid(),
});

export interface StatementTransactionRow {
  id: string;
  transaction_id?: string | null;
  occurred_at: string;
  description: string;
  tx_type: string;
  direction: "debit" | "credit" | "neutral";
  amount: string;
  fee_amount: string;
  currency: string;
  paid_by_name: string;
  responsible_name: string;
  status: string;
  merchant_name?: string | null;
  category?: string | null;
  payment_method?: string | null;
  meta?: string | null;
}

export interface StatementResponsePayload {
  kind: string;
  transactionId?: string | null;
  title: string;
  subtitle: string;
  currency: string;
  primaryAmount: string;
  primaryLabel: string;
  status?: string;
  baseCurrency: string;
  liveRatesToBase: Record<string, number>;
  details: Array<{ label: string; value: string }>;
  transactions: StatementTransactionRow[];
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    const parsed = querySchema.safeParse({
      householdId: url.searchParams.get("householdId"),
      kind: url.searchParams.get("kind"),
      id: url.searchParams.get("id"),
    });

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid statement parameters." }, { status: 400 });
    }

    const { householdId, kind, id } = parsed.data;
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const rl = checkRateLimit(`statements:${getClientIp(request)}:${user.id}`, {
      limit: 120,
      windowMs: 5 * 60 * 1000,
    });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    const { data: isMember } = await supabase.rpc("is_household_member", {
      p_household_id: householdId,
    });
    if (!isMember) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const [hhRes, nameMap, ratesRes] = await Promise.all([
      supabase.from("households").select("base_currency").eq("id", householdId).single(),
      getHouseholdMemberNames(supabase, householdId, {
        id: user.id,
        fullName:
          (user.user_metadata?.full_name as string | undefined) ??
          user.email?.split("@")[0] ??
          "Member",
      }),
      supabase
        .from("exchange_rates")
        .select("base_currency, quote_currency, rate, effective_at")
        .eq("household_id", householdId)
        .order("effective_at", { ascending: false }),
    ]);

    const baseCurrency = String(hhRes.data?.base_currency ?? "TZS").toUpperCase();
    const nameOf = (uid?: string | null) => (uid ? nameMap[uid] ?? "Member" : "System");

    const liveFx = await getLiveFxRates(
      baseCurrency,
      (ratesRes.data ?? []).map((r) => ({
        base_currency: String(r.base_currency),
        quote_currency: String(r.quote_currency),
        rate: String(r.rate),
      }))
    );

    const readBal = (rel: unknown): string => {
      if (Array.isArray(rel)) {
        return String((rel[0] as { cached_balance?: string | number } | undefined)?.cached_balance ?? "0");
      }
      if (rel && typeof rel === "object") {
        return String((rel as { cached_balance?: string | number }).cached_balance ?? "0");
      }
      return "0";
    };

    const mapLedgerEntries = (rows: Array<Record<string, unknown>>): StatementTransactionRow[] =>
      rows.map((row) => {
        const tx = (Array.isArray(row.ledger_transactions)
          ? row.ledger_transactions[0]
          : row.ledger_transactions) as Record<string, unknown> | null;
        return {
          id: String(row.id),
          transaction_id: (row.transaction_id as string | null) ?? (tx?.id as string | null) ?? null,
          occurred_at: String(tx?.occurred_at ?? row.created_at),
          description: String(tx?.description ?? "Ledger entry"),
          tx_type: String(tx?.tx_type ?? "entry"),
          direction: (row.direction === "credit" ? "credit" : "debit") as "debit" | "credit",
          amount: String(row.amount ?? "0"),
          fee_amount: String(tx?.fee_amount ?? "0"),
          currency: String(row.currency ?? baseCurrency),
          paid_by_name: nameOf(tx?.initiated_by as string | null),
          responsible_name: nameOf(tx?.responsible_user_id as string | null),
          status: String(tx?.status ?? "completed"),
        };
      });

    let payload: StatementResponsePayload | null = null;

    if (kind === "account") {
      const { data: acc } = await supabase
        .from("financial_accounts")
        .select("id, name, account_type, currency, description, is_cash_pool, ledger_account_id, ledger_accounts(cached_balance)")
        .eq("id", id)
        .eq("household_id", householdId)
        .maybeSingle();

      if (!acc) return NextResponse.json({ error: "Account not found or hidden." }, { status: 404 });

      const { data: entries } = await supabase
        .from("ledger_entries")
        .select(
          "id, transaction_id, direction, amount, currency, created_at, ledger_transactions(id, description, tx_type, occurred_at, fee_amount, status, initiated_by, responsible_user_id)"
        )
        .eq("ledger_account_id", acc.ledger_account_id)
        .order("created_at", { ascending: false })
        .limit(80);

      payload = {
        kind,
        title: String(acc.name),
        subtitle: String(acc.account_type).replace(/_/g, " "),
        currency: String(acc.currency),
        primaryAmount: readBal(acc.ledger_accounts),
        primaryLabel: "Current Balance",
        baseCurrency,
        liveRatesToBase: liveFx.ratesToBase,
        details: [
          { label: "Type", value: String(acc.account_type).replace(/_/g, " ") },
          { label: "Currency", value: String(acc.currency) },
          ...(acc.description ? [{ label: "Notes", value: String(acc.description) }] : []),
        ],
        transactions: mapLedgerEntries((entries ?? []) as Array<Record<string, unknown>>),
      };
    } else if (kind === "envelope") {
      const { data: env } = await supabase
        .from("envelopes")
        .select("id, name, envelope_type, priority, currency, monthly_target, rollover_rule, description, ledger_account_id, ledger_accounts(cached_balance)")
        .eq("id", id)
        .eq("household_id", householdId)
        .maybeSingle();

      if (!env) return NextResponse.json({ error: "Envelope not found." }, { status: 404 });

      const { data: entries } = await supabase
        .from("ledger_entries")
        .select(
          "id, transaction_id, direction, amount, currency, created_at, ledger_transactions(id, description, tx_type, occurred_at, fee_amount, status, initiated_by, responsible_user_id)"
        )
        .eq("ledger_account_id", env.ledger_account_id)
        .order("created_at", { ascending: false })
        .limit(80);

      payload = {
        kind,
        title: String(env.name),
        subtitle: `${String(env.envelope_type)} · ${String(env.priority)}`,
        currency: String(env.currency),
        primaryAmount: readBal(env.ledger_accounts),
        primaryLabel: "Available Balance",
        baseCurrency,
        liveRatesToBase: liveFx.ratesToBase,
        details: [
          { label: "Monthly Target", value: `${env.monthly_target} ${env.currency}` },
          { label: "Rollover", value: String(env.rollover_rule).replace(/_/g, " ") },
          ...(env.description ? [{ label: "Description", value: String(env.description) }] : []),
        ],
        transactions: mapLedgerEntries((entries ?? []) as Array<Record<string, unknown>>),
      };
    } else if (kind === "savings") {
      const { data: sav } = await supabase
        .from("savings_accounts")
        .select("id, name, savings_type, currency, target_amount, target_date, description, is_shared, required_approvals, ledger_account_id, ledger_accounts(cached_balance)")
        .eq("id", id)
        .eq("household_id", householdId)
        .maybeSingle();

      if (!sav) return NextResponse.json({ error: "Savings account not found." }, { status: 404 });

      const { data: entries } = await supabase
        .from("ledger_entries")
        .select(
          "id, transaction_id, direction, amount, currency, created_at, ledger_transactions(id, description, tx_type, occurred_at, fee_amount, status, initiated_by, responsible_user_id)"
        )
        .eq("ledger_account_id", sav.ledger_account_id)
        .order("created_at", { ascending: false })
        .limit(80);

      payload = {
        kind,
        title: String(sav.name),
        subtitle: `${String(sav.savings_type).replace(/_/g, " ")} · ${
          sav.is_shared ? `Shared (${sav.required_approvals} approvals)` : "Individual"
        }`,
        currency: String(sav.currency),
        primaryAmount: readBal(sav.ledger_accounts),
        primaryLabel: "Saved Balance",
        baseCurrency,
        liveRatesToBase: liveFx.ratesToBase,
        details: [
          ...(sav.target_amount ? [{ label: "Goal Target", value: `${sav.target_amount} ${sav.currency}` }] : []),
          ...(sav.target_date ? [{ label: "Target Date", value: String(sav.target_date) }] : []),
          ...(sav.description ? [{ label: "Description", value: String(sav.description) }] : []),
        ],
        transactions: mapLedgerEntries((entries ?? []) as Array<Record<string, unknown>>),
      };
    } else if (kind === "custody") {
      const { data: mis } = await supabase
        .from("spending_missions")
        .select("*, envelopes:source_envelope_id(name)")
        .eq("id", id)
        .eq("household_id", householdId)
        .maybeSingle();

      if (!mis) return NextResponse.json({ error: "Spending mission not found." }, { status: 404 });

      const { data: exps } = await supabase
        .from("expenses")
        .select("id, description, amount, fee_amount, currency, merchant_name, category, payment_method, purchased_by, occurred_at")
        .eq("mission_id", id)
        .eq("household_id", householdId)
        .order("occurred_at", { ascending: false });

      const remaining =
        Number(mis.amount_withdrawn) -
        Number(mis.amount_spent) -
        Number(mis.amount_returned) -
        Number(mis.amount_transferred_out);

      const envRel = mis.envelopes as { name?: string } | Array<{ name?: string }> | null;
      const envName = Array.isArray(envRel) ? envRel[0]?.name : envRel?.name;

      payload = {
        kind,
        title: String(mis.purpose),
        subtitle: `Custodian: ${nameOf(mis.custodian_user_id)} · From ${envName ?? "Envelope"}`,
        currency: String(mis.currency),
        primaryAmount: String(Math.max(0, remaining)),
        primaryLabel: "Remaining Cash in Custody",
        status: String(mis.status),
        baseCurrency,
        liveRatesToBase: liveFx.ratesToBase,
        details: [
          { label: "Withdrawn", value: `${mis.amount_withdrawn} ${mis.currency}` },
          { label: "Spent", value: `${mis.amount_spent} ${mis.currency}` },
          { label: "Returned", value: `${mis.amount_returned} ${mis.currency}` },
          { label: "Transferred Out", value: `${mis.amount_transferred_out} ${mis.currency}` },
          ...(mis.expected_completion_date
            ? [{ label: "Due Date", value: String(mis.expected_completion_date) }]
            : []),
        ],
        transactions: [
          ...(exps ?? []).map((e) => ({
            id: String(e.id),
            occurred_at: String(e.occurred_at),
            description: String(e.description),
            tx_type: "expense",
            direction: "credit" as const,
            amount: String(e.amount),
            fee_amount: String(e.fee_amount ?? "0"),
            currency: String(e.currency),
            paid_by_name: nameOf(e.purchased_by),
            responsible_name: nameOf(mis.custodian_user_id),
            status: "completed",
            merchant_name: (e.merchant_name as string | null) ?? null,
            category: (e.category as string | null) ?? null,
            payment_method: (e.payment_method as string | null) ?? null,
          })),
          {
            id: `withdrawal-${mis.id}`,
            occurred_at: String(mis.created_at),
            description: `Cash advance withdrawn from ${envName ?? "Envelope"}`,
            tx_type: "cash_advance",
            direction: "debit" as const,
            amount: String(mis.amount_withdrawn),
            fee_amount: "0",
            currency: String(mis.currency),
            paid_by_name: nameOf(mis.custodian_user_id),
            responsible_name: nameOf(mis.custodian_user_id),
            status: "completed",
          },
        ],
      };
    } else if (kind === "expense") {
      const { data: exp } = await supabase
        .from("expenses")
        .select("*, envelopes(name), ledger_transactions(status, fee_amount, occurred_at, initiated_by, responsible_user_id)")
        .eq("id", id)
        .eq("household_id", householdId)
        .maybeSingle();

      if (!exp) return NextResponse.json({ error: "Expense not found." }, { status: 404 });

      const envRel = exp.envelopes as { name?: string } | Array<{ name?: string }> | null;
      const envName = Array.isArray(envRel) ? envRel[0]?.name : envRel?.name;
      const txRel = (Array.isArray(exp.ledger_transactions)
        ? exp.ledger_transactions[0]
        : exp.ledger_transactions) as Record<string, unknown> | null;

      payload = {
        kind,
        transactionId: exp.transaction_id ? String(exp.transaction_id) : null,
        title: String(exp.description),
        subtitle: `${envName ?? "Direct Account Expense"} · ${String(exp.payment_method).replace(/_/g, " ")}`,
        currency: String(exp.currency),
        primaryAmount: String(exp.amount),
        primaryLabel: "Expense Amount",
        status: String(txRel?.status ?? "completed"),
        baseCurrency,
        liveRatesToBase: liveFx.ratesToBase,
        details: [
          { label: "Paid By", value: nameOf(exp.purchased_by) },
          { label: "Cash Custodian", value: nameOf(exp.cash_owner_user_id) },
          { label: "Payment Method", value: String(exp.payment_method).replace(/_/g, " ") },
          ...(exp.merchant_name ? [{ label: "Merchant", value: String(exp.merchant_name) }] : []),
          ...(exp.category ? [{ label: "Category", value: String(exp.category) }] : []),
          ...(Number(exp.fee_amount ?? txRel?.fee_amount ?? 0) > 0
            ? [{ label: "Bank Charges", value: `${exp.fee_amount ?? txRel?.fee_amount} ${exp.currency}` }]
            : []),
        ],
        transactions: [
          {
            id: String(exp.id),
            occurred_at: String(exp.occurred_at),
            description: String(exp.description),
            tx_type: "expense",
            direction: "credit",
            amount: String(exp.amount),
            fee_amount: String(exp.fee_amount ?? txRel?.fee_amount ?? "0"),
            currency: String(exp.currency),
            paid_by_name: nameOf(exp.purchased_by),
            responsible_name: nameOf(exp.cash_owner_user_id),
            status: String(txRel?.status ?? "completed"),
            merchant_name: (exp.merchant_name as string | null) ?? null,
            category: (exp.category as string | null) ?? null,
            payment_method: (exp.payment_method as string | null) ?? null,
          },
        ],
      };
    } else if (kind === "income_ledger") {
      const { data: tx } = await supabase
        .from("ledger_transactions")
        .select("*")
        .eq("id", id)
        .eq("household_id", householdId)
        .maybeSingle();

      if (!tx) return NextResponse.json({ error: "Income transaction not found." }, { status: 404 });

      payload = {
        kind,
        transactionId: String(tx.id),
        title: String(tx.description),
        subtitle: "Shared Household Income",
        currency: String(tx.currency),
        primaryAmount: String(tx.amount),
        primaryLabel: "Amount Received",
        status: String(tx.status),
        baseCurrency,
        liveRatesToBase: liveFx.ratesToBase,
        details: [
          { label: "Recorded By", value: nameOf(tx.initiated_by) },
          { label: "Status", value: String(tx.status) },
          { label: "Type", value: String(tx.tx_type).replace(/_/g, " ") },
        ],
        transactions: [
          {
            id: String(tx.id),
            occurred_at: String(tx.occurred_at),
            description: String(tx.description),
            tx_type: String(tx.tx_type),
            direction: "debit",
            amount: String(tx.amount),
            fee_amount: String(tx.fee_amount ?? "0"),
            currency: String(tx.currency),
            paid_by_name: nameOf(tx.initiated_by),
            responsible_name: nameOf(tx.responsible_user_id),
            status: String(tx.status),
          },
        ],
      };
    } else if (kind === "side_income") {
      const { data: si } = await supabase
        .from("side_incomes")
        .select("*")
        .eq("id", id)
        .eq("household_id", householdId)
        .maybeSingle();

      if (!si) return NextResponse.json({ error: "Side income not found or private." }, { status: 404 });

      payload = {
        kind,
        title: String(si.source_name),
        subtitle: si.is_shared_with_household ? "Shared Side Income" : "Private Side Income (only you)",
        currency: String(si.currency),
        primaryAmount: String(si.amount),
        primaryLabel: "Amount",
        baseCurrency,
        liveRatesToBase: liveFx.ratesToBase,
        details: [
          { label: "Owner", value: nameOf(si.owner_user_id) },
          { label: "Frequency", value: String(si.frequency).replace(/_/g, " ") },
          {
            label: "Visibility",
            value: si.is_shared_with_household ? "Shared with household" : "Private (owner only)",
          },
          ...(si.notes ? [{ label: "Notes", value: String(si.notes) }] : []),
        ],
        transactions: [
          {
            id: String(si.id),
            occurred_at: String(si.received_at),
            description: String(si.source_name),
            tx_type: "side_income",
            direction: "debit",
            amount: String(si.amount),
            fee_amount: "0",
            currency: String(si.currency),
            paid_by_name: nameOf(si.owner_user_id),
            responsible_name: nameOf(si.owner_user_id),
            status: "recorded",
          },
        ],
      };
    }

    if (!payload) {
      return NextResponse.json({ error: "Unsupported statement kind." }, { status: 400 });
    }

    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load statement." },
      { status: 500 }
    );
  }
}
