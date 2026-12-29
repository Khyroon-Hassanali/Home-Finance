import { NextResponse } from "next/server";
import { z } from "zod";
import { subDays } from "date-fns";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";
import { getLiveFxRates, liveRatesToRecords } from "@/lib/finance/live-fx";
import { convertAmount, isCryptoCurrency } from "@/lib/finance/money";
import {
  answerHouseholdQuestion,
  type HouseholdQaSnapshot,
} from "@/lib/ai/household-qa";

const askSchema = z.object({
  householdId: z.string().uuid(),
  question: z.string().trim().min(2).max(400),
});

function extractBal(rel: unknown): string {
  if (!rel) return "0";
  if (Array.isArray(rel)) {
    return String((rel[0] as { cached_balance?: string | number })?.cached_balance ?? "0");
  }
  return String((rel as { cached_balance?: string | number })?.cached_balance ?? "0");
}

async function enhanceWithLlm(
  question: string,
  snapshot: HouseholdQaSnapshot,
  fallbackAnswer: string
): Promise<{ text: string; mode: "llm" | "deterministic" }> {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const openaiKey = process.env.OPENAI_API_KEY?.trim();
  if (!geminiKey && !openaiKey) {
    return { text: fallbackAnswer, mode: "deterministic" };
  }

  const systemPrompt =
    "You are Vellum, a concise and trustworthy household financial assistant. Answer strictly using the provided JSON household snapshot. NEVER invent, guess, or alter any number or currency. Keep your reply under 4 crisp sentences in plain helpful prose.";
  const userContent = `Snapshot:\n${JSON.stringify(snapshot)}\n\nQuestion: ${question}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);

  try {
    if (geminiKey) {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: controller.signal,
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: [{ parts: [{ text: userContent }] }],
            generationConfig: { temperature: 0.2, maxOutputTokens: 280 },
          }),
        }
      );
      if (res.ok) {
        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        const out = json.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
        if (out) return { text: out, mode: "llm" };
      }
    } else if (openaiKey) {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${openaiKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          model: "gpt-4o-mini",
          temperature: 0.2,
          max_tokens: 280,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userContent },
          ],
        }),
      });
      if (res.ok) {
        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        const out = json.choices?.[0]?.message?.content?.trim();
        if (out) return { text: out, mode: "llm" };
      }
    }
  } catch {
    // Graceful fallback to deterministic answer
  } finally {
    clearTimeout(timeout);
  }

  return { text: fallbackAnswer, mode: "deterministic" };
}

export async function POST(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const rl = checkRateLimit(`ask-vellum:${user.id}`, { limit: 20, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    const body = await request.json().catch(() => null);
    const parsed = askSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Please ask a question (2–400 characters)." },
        { status: 400 }
      );
    }

    const { householdId, question } = parsed.data;
    const sinceIso = subDays(new Date(), 30).toISOString();

    // Verify membership + fetch live household financial snapshot in parallel (RLS-enforced)
    const [
      hhRes,
      accountsRes,
      envelopesRes,
      savingsRes,
      expensesRes,
      incomeRes,
      billsRes,
      debtsRes,
      ratesRes,
    ] = await Promise.all([
      supabase
        .from("households")
        .select("id, base_currency")
        .eq("id", householdId)
        .maybeSingle(),
      supabase
        .from("financial_accounts")
        .select("name, account_type, currency, is_cash_pool, ledger_accounts(cached_balance)")
        .eq("household_id", householdId)
        .eq("is_archived", false),
      supabase
        .from("envelopes")
        .select("id, name, priority, currency, monthly_target, ledger_accounts(cached_balance)")
        .eq("household_id", householdId)
        .eq("status", "active"),
      supabase
        .from("savings_accounts")
        .select("name, currency, ledger_accounts(cached_balance)")
        .eq("household_id", householdId)
        .eq("status", "active"),
      supabase
        .from("expenses")
        .select("description, merchant_name, category, envelope_id, amount, currency")
        .eq("household_id", householdId)
        .gte("occurred_at", sinceIso),
      supabase
        .from("ledger_transactions")
        .select("amount, currency")
        .eq("household_id", householdId)
        .eq("tx_type", "income")
        .eq("status", "completed")
        .gte("occurred_at", sinceIso),
      supabase
        .from("recurring_bills")
        .select("name, expected_amount, currency, next_due_date, frequency")
        .eq("household_id", householdId)
        .eq("status", "active"),
      supabase
        .from("debts_and_ious")
        .select("name, direction, current_balance, currency, interest_rate_apr")
        .eq("household_id", householdId)
        .eq("status", "active"),
      supabase
        .from("exchange_rates")
        .select("base_currency, quote_currency, rate, effective_at")
        .eq("household_id", householdId)
        .order("effective_at", { ascending: false }),
    ]);

    if (!hhRes.data) {
      return NextResponse.json({ error: "Household not found or access denied." }, { status: 403 });
    }

    const baseCcy = hhRes.data.base_currency as string;
    const savedRates = ratesRes.data ?? [];
    const liveFx = await getLiveFxRates(baseCcy, savedRates);
    const rates = [...savedRates, ...liveRatesToRecords(baseCcy, liveFx.ratesToBase)];

    const toBase = (amt: string | number, ccy: string): number => {
      const conv = convertAmount(String(amt), ccy, baseCcy, rates);
      return conv ? conv.converted.toNumber() : ccy === baseCcy ? Number(amt || 0) : 0;
    };

    const accounts = accountsRes.data ?? [];
    const liquidAccountsTotal = accounts
      .filter((a) => !a.is_cash_pool && !isCryptoCurrency(a.currency) && a.account_type !== "crypto")
      .reduce((s, a) => s + toBase(extractBal(a.ledger_accounts), a.currency), 0);

    const cashPoolTotal = accounts
      .filter((a) => a.is_cash_pool)
      .reduce((s, a) => s + toBase(extractBal(a.ledger_accounts), a.currency), 0);

    const envRows = envelopesRes.data ?? [];
    const envNameById = new Map(envRows.map((e) => [e.id as string, String(e.name)]));
    const envelopes = envRows.map((e) => ({
      name: String(e.name),
      balance: toBase(extractBal(e.ledger_accounts), e.currency),
      target: toBase(Number(e.monthly_target ?? 0), e.currency),
      priority: String(e.priority ?? "important"),
    }));
    const envelopesTotal = envelopes.reduce((s, e) => s + e.balance, 0);

    const savingsTotal = (savingsRes.data ?? []).reduce(
      (s, sa) => s + toBase(extractBal(sa.ledger_accounts), sa.currency),
      0
    );

    const debts = (debtsRes.data ?? []).map((d) => ({
      name: String(d.name),
      direction: (d.direction === "owed_to_us" ? "owed_to_us" : "owed_by_us") as
        | "owed_by_us"
        | "owed_to_us",
      balanceBase: toBase(String(d.current_balance ?? 0), d.currency),
      apr: Number(d.interest_rate_apr ?? 0),
    }));
    const debtsOwedTotal = debts
      .filter((d) => d.direction === "owed_by_us")
      .reduce((s, d) => s + d.balanceBase, 0);
    const debtsReceivableTotal = debts
      .filter((d) => d.direction === "owed_to_us")
      .reduce((s, d) => s + d.balanceBase, 0);

    const expenses30d = (expensesRes.data ?? []).map((exp) => ({
      description: String(exp.description),
      merchant: (exp.merchant_name as string | null) ?? null,
      category: (exp.category as string | null) ?? null,
      envelopeName: exp.envelope_id ? envNameById.get(exp.envelope_id as string) ?? null : null,
      amountBase: toBase(String(exp.amount), exp.currency),
    }));
    const spend30d = expenses30d.reduce((s, e) => s + e.amountBase, 0);

    const income30d = (incomeRes.data ?? []).reduce(
      (s, i) => s + toBase(String(i.amount), i.currency),
      0
    );

    const upcomingBills = (billsRes.data ?? []).map((b) => ({
      name: String(b.name),
      amountBase: toBase(String(b.expected_amount), b.currency),
      nextDueDate: String(b.next_due_date),
      frequency: String(b.frequency),
    }));

    const netWorth =
      liquidAccountsTotal +
      cashPoolTotal +
      envelopesTotal +
      savingsTotal +
      debtsReceivableTotal -
      debtsOwedTotal;

    const snapshot: HouseholdQaSnapshot = {
      baseCurrency: baseCcy,
      liquidAccountsTotal,
      cashPoolTotal,
      envelopesTotal,
      savingsTotal,
      debtsOwedTotal,
      debtsReceivableTotal,
      netWorth,
      spend30d,
      income30d,
      envelopes,
      expenses30d,
      upcomingBills,
      debts,
    };

    const deterministic = answerHouseholdQuestion(question, snapshot);
    const finalAnswer = await enhanceWithLlm(question, snapshot, deterministic.answer);

    return NextResponse.json({
      answer: finalAnswer.text,
      highlights: deterministic.highlights,
      suggestedRoute: deterministic.suggestedRoute,
      mode: finalAnswer.mode,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to answer question." },
      { status: 500 }
    );
  }
}
