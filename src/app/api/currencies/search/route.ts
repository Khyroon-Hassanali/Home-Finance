import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import { CURRENCIES } from "@/lib/finance/money";

export interface CurrencySearchItem {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  is_crypto: boolean;
}

function sanitizeSearchTerm(raw: string): string {
  // Strip PostgREST filter syntax characters so .or() stays safe
  return raw.replace(/[%_,()\\]/g, "").trim().slice(0, 40);
}

function fallbackSearch(kind: "fiat" | "crypto", q: string, limit: number): CurrencySearchItem[] {
  const isCrypto = kind === "crypto";
  const needle = q.toLowerCase();
  return Object.values(CURRENCIES)
    .filter((c) => c.isCrypto === isCrypto)
    .filter(
      (c) =>
        !needle ||
        c.code.toLowerCase().includes(needle) ||
        c.name.toLowerCase().includes(needle)
    )
    .sort((a, b) => a.code.localeCompare(b.code))
    .slice(0, limit)
    .map((c) => ({
      code: c.code,
      name: c.name,
      symbol: c.symbol,
      decimals: c.decimals,
      is_crypto: c.isCrypto,
    }));
}

export async function GET(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const rl = checkRateLimit(`ccy-search:${getClientIp(request)}:${user.id}`, {
      limit: 120,
      windowMs: 5 * 60 * 1000,
    });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    const url = new URL(request.url);
    const kind = url.searchParams.get("kind") === "crypto" ? "crypto" : "fiat";
    const safeQ = sanitizeSearchTerm(url.searchParams.get("q") ?? "");
    const rawLimit = Number(url.searchParams.get("limit") ?? "30");
    const limit = Number.isFinite(rawLimit) ? Math.min(50, Math.max(1, Math.floor(rawLimit))) : 30;

    let query = supabase
      .from("currencies")
      .select("code, name, symbol, decimals, is_crypto")
      .eq("is_crypto", kind === "crypto")
      .order("code", { ascending: true })
      .limit(limit);

    if (safeQ.length > 0) {
      query = query.or(`code.ilike.%${safeQ}%,name.ilike.%${safeQ}%`);
    }

    const { data, error } = await query;

    if (error || !data) {
      return NextResponse.json({ items: fallbackSearch(kind, safeQ, limit) });
    }

    return NextResponse.json({
      items: data.map((row) => ({
        code: String(row.code),
        name: String(row.name),
        symbol: String(row.symbol),
        decimals: Number(row.decimals ?? 2),
        is_crypto: Boolean(row.is_crypto),
      })),
    });
  } catch {
    return NextResponse.json({ error: "Failed to search currencies." }, { status: 500 });
  }
}
