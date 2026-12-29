import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import { parseQuickLogMessage } from "@/lib/finance/quick-log-parser";
import { applyCategorizationRules, type CategorizationRuleItem } from "@/lib/finance/rules";
import { formatMoney } from "@/lib/finance/money";

function extractToken(request: Request): string | null {
  const auth = request.headers.get("authorization");
  if (auth && auth.toLowerCase().startsWith("bearer ")) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  const alt = request.headers.get("x-vellum-bot-token")?.trim();
  return alt || null;
}

function extractMessagePayload(body: Record<string, unknown>): {
  text: string;
  idempotencyKey: string | null;
} {
  // Generic JSON: { message: "..." } or { text: "..." }
  if (typeof body.message === "string" && body.message.trim()) {
    return {
      text: body.message.trim(),
      idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : null,
    };
  }
  if (typeof body.text === "string" && body.text.trim()) {
    return {
      text: body.text.trim(),
      idempotencyKey: typeof body.idempotencyKey === "string" ? body.idempotencyKey : null,
    };
  }
  // Telegram webhook payload: { message: { text, message_id } }
  if (body.message && typeof body.message === "object") {
    const tg = body.message as Record<string, unknown>;
    if (typeof tg.text === "string" && tg.text.trim()) {
      return {
        text: tg.text.trim(),
        idempotencyKey: tg.message_id != null ? `tg-${String(tg.message_id)}` : null,
      };
    }
  }
  // Twilio / WhatsApp webhook payload: { Body, MessageSid }
  if (typeof body.Body === "string" && body.Body.trim()) {
    return {
      text: body.Body.trim(),
      idempotencyKey: typeof body.MessageSid === "string" ? `wa-${body.MessageSid}` : null,
    };
  }
  return { text: "", idempotencyKey: null };
}

export async function POST(request: Request) {
  try {
    const ip = getClientIp(request);
    const token = extractToken(request);
    if (!token) {
      return NextResponse.json(
        { error: "Missing Bearer bot token in Authorization header." },
        { status: 401 }
      );
    }

    const tokenHash = createHash("sha256").update(token).digest("hex");
    const rl = checkRateLimit(`bot-quick-log:${tokenHash.slice(0, 12)}:${ip}`, {
      limit: 30,
      windowMs: 60_000,
    });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    const rawBody = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    if (!rawBody) {
      return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
    }

    const { text, idempotencyKey } = extractMessagePayload(rawBody);
    if (!text) {
      return NextResponse.json(
        {
          ok: false,
          reply: "Send an expense like: 78000 groceries shoppers #weekly",
        },
        { status: 400 }
      );
    }

    const admin = createServiceRoleClient();

    const { data: bot } = await admin
      .from("bot_integrations")
      .select("id, household_id, user_id, platform, is_active")
      .eq("api_token_hash", tokenHash)
      .eq("is_active", true)
      .maybeSingle();

    if (!bot) {
      return NextResponse.json({ error: "Invalid or revoked bot token." }, { status: 401 });
    }

    const [hhRes, envRes, rulesRes] = await Promise.all([
      admin
        .from("households")
        .select("base_currency")
        .eq("id", bot.household_id)
        .single(),
      admin
        .from("envelopes")
        .select("id, name, currency")
        .eq("household_id", bot.household_id)
        .eq("status", "active"),
      admin
        .from("categorization_rules")
        .select("id, match_field, match_pattern, envelope_id, category, icon, tags, priority, is_active")
        .eq("household_id", bot.household_id)
        .eq("is_active", true),
    ]);

    const baseCurrency = (hhRes.data?.base_currency as string) ?? "USD";
    const parsed = parseQuickLogMessage(text, baseCurrency);

    if (!parsed) {
      return NextResponse.json(
        {
          ok: false,
          reply:
            'Could not find an amount. Try: "78000 groceries shoppers #weekly" or paste a bank/M-Pesa SMS.',
        },
        { status: 422 }
      );
    }

    const envelopes = (envRes.data ?? []) as Array<{ id: string; name: string; currency: string }>;
    const rules = (rulesRes.data ?? []) as CategorizationRuleItem[];

    const matchedRule = applyCategorizationRules(rules, {
      merchant: parsed.merchant,
      description: parsed.description,
    });

    let resolvedEnvelopeId: string | null = matchedRule?.envelope_id ?? null;
    if (resolvedEnvelopeId) {
      const ruleEnv = envelopes.find((e) => e.id === resolvedEnvelopeId);
      if (!ruleEnv || ruleEnv.currency !== parsed.currency) {
        resolvedEnvelopeId = null;
      }
    }

    if (!resolvedEnvelopeId) {
      const lowerDesc = parsed.description.toLowerCase();
      const matchedEnv = envelopes.find(
        (e) =>
          e.currency === parsed.currency &&
          (lowerDesc.includes(e.name.toLowerCase()) || e.name.toLowerCase().includes(parsed.keyword))
      );
      resolvedEnvelopeId = matchedEnv?.id ?? null;
    }

    const mergedTags = Array.from(
      new Set([...(parsed.tags ?? []), ...(matchedRule?.tags ?? [])])
    );

    const { data: rpcResult, error: rpcErr } = await admin.rpc("rpc_bot_record_expense", {
      p_token_hash: tokenHash,
      p_amount: parsed.amount,
      p_currency: parsed.currency,
      p_description: parsed.description,
      p_envelope_id: resolvedEnvelopeId,
      p_merchant_name: parsed.merchant,
      p_category: matchedRule?.category ?? null,
      p_tags: mergedTags,
      p_idempotency_key: idempotencyKey,
    });

    if (rpcErr) {
      return NextResponse.json({ ok: false, error: rpcErr.message }, { status: 400 });
    }

    const resObj = (rpcResult ?? {}) as {
      expense_id?: string;
      transaction_id?: string;
      envelope_name?: string | null;
      account_name?: string | null;
      deduplicated?: boolean;
    };

    const sourceLabel = resObj.envelope_name || resObj.account_name || "default account";
    const formatted = formatMoney(parsed.amount, parsed.currency);
    const reply = resObj.deduplicated
      ? `Already logged: ${formatted} (${parsed.description}).`
      : `Recorded ${formatted} (${parsed.description}) from ${sourceLabel}.`;

    return NextResponse.json({
      ok: true,
      reply,
      expenseId: resObj.expense_id ?? null,
      transactionId: resObj.transaction_id ?? null,
      deduplicated: Boolean(resObj.deduplicated),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to log expense." },
      { status: 500 }
    );
  }
}
