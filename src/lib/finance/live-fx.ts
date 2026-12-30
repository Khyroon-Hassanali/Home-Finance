import type { ExchangeRateRecord } from "./money";

export interface LiveFxPayload {
  base: string;
  /** Map of FOREIGN_CODE -> how many units of `base` equal 1 unit of FOREIGN_CODE */
  ratesToBase: Record<string, number>;
  updatedAt: string;
  source: "live" | "saved" | "mixed";
}

const FX_CACHE_TTL_MS = 15 * 60 * 1000;
const fxCache = new Map<
  string,
  { ratesToBase: Record<string, number>; updatedAt: string; expiresAt: number }
>();

/**
 * Fetches live foreign exchange rates from open.er-api.com (no API key required)
 * with a 15-minute in-memory cache and merges household-saved `exchange_rates` as
 * fallback so transient socket drops or offline runs never crash SSR.
 */
export async function getLiveFxRates(
  baseCurrency: string,
  savedRates: readonly ExchangeRateRecord[] = []
): Promise<LiveFxPayload> {
  const base = baseCurrency.toUpperCase();
  const ratesToBase: Record<string, number> = { [base]: 1 };
  let liveOk = false;
  let updatedAt = new Date().toISOString();

  // Populate fallback from saved household rates first
  for (const r of savedRates) {
    const b = r.base_currency.toUpperCase();
    const q = r.quote_currency.toUpperCase();
    const rateNum = Number(r.rate);
    if (!Number.isFinite(rateNum) || rateNum <= 0) continue;
    if (q === base && !ratesToBase[b]) {
      ratesToBase[b] = rateNum;
    } else if (b === base && !ratesToBase[q]) {
      ratesToBase[q] = 1 / rateNum;
    }
  }

  const now = Date.now();
  const cached = fxCache.get(base);
  if (cached && cached.expiresAt > now) {
    for (const [code, val] of Object.entries(cached.ratesToBase)) {
      ratesToBase[code] = val;
    }
    ratesToBase[base] = 1;
    updatedAt = cached.updatedAt;
    liveOk = true;
  } else {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    try {
      const res = await fetch(`https://open.er-api.com/v6/latest/${encodeURIComponent(base)}`, {
        signal: controller.signal,
        next: { revalidate: 3600 },
      });

      if (res.ok) {
        const json = (await res.json()) as {
          result?: string;
          time_last_update_utc?: string;
          rates?: Record<string, number>;
        };
        if (json.result === "success" && json.rates) {
          const freshMap: Record<string, number> = { [base]: 1 };
          for (const [code, baseToForeign] of Object.entries(json.rates)) {
            if (typeof baseToForeign === "number" && baseToForeign > 0) {
              const rateVal = 1 / baseToForeign;
              freshMap[code.toUpperCase()] = rateVal;
              ratesToBase[code.toUpperCase()] = rateVal;
            }
          }
          ratesToBase[base] = 1;
          liveOk = true;
          if (json.time_last_update_utc) {
            updatedAt = json.time_last_update_utc;
          }
          fxCache.set(base, {
            ratesToBase: freshMap,
            updatedAt,
            expiresAt: now + FX_CACHE_TTL_MS,
          });
        }
      }
    } catch {
      // Reuse stale cache if available, otherwise fall back silently to saved DB rates
      if (cached) {
        for (const [code, val] of Object.entries(cached.ratesToBase)) {
          ratesToBase[code] = val;
        }
        ratesToBase[base] = 1;
        updatedAt = cached.updatedAt;
        liveOk = true;
      }
    } finally {
      clearTimeout(timer);
    }
  }

  const source: LiveFxPayload["source"] = liveOk
    ? savedRates.length > 0
      ? "mixed"
      : "live"
    : "saved";

  return { base, ratesToBase, updatedAt, source };
}

/**
 * Converts a `ratesToBase` map into `ExchangeRateRecord[]` compatible with
 * `consolidateFiatBalances` / `convertAmount`.
 */
export function liveRatesToRecords(
  baseCurrency: string,
  ratesToBase: Record<string, number>
): ExchangeRateRecord[] {
  const base = baseCurrency.toUpperCase();
  return Object.entries(ratesToBase)
    .filter(([code, val]) => code !== base && Number.isFinite(val) && val > 0)
    .map(([code, val]) => ({
      base_currency: code,
      quote_currency: base,
      rate: val,
    }));
}
