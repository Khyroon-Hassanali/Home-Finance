const COINGECKO_IDS: Record<string, string> = {
  BTC: "bitcoin",
  ETH: "ethereum",
  USDT: "tether",
  USDC: "usd-coin",
  SOL: "solana",
  BNB: "binancecoin",
  XRP: "ripple",
  ADA: "cardano",
  DOGE: "dogecoin",
  TON: "the-open-network",
  TRX: "tron",
  LTC: "litecoin",
  MATIC: "matic-network",
  PAXG: "pax-gold",
};

const TROY_OZ_TO_GRAMS = 31.1035;

export interface LiveMarketPrices {
  baseCurrency: string;
  cryptoUsd: Record<string, number>;
  cryptoInBase: Record<string, number>;
  metalPerOzUsd: Record<string, number>;
  metalPerGramInBase: Record<string, number>;
  metalPerOzInBase: Record<string, number>;
  updatedAt: string;
  source: "live" | "fallback";
}

export async function getLiveMarketPrices(
  baseCurrency: string,
  ratesToBase: Record<string, number>
): Promise<LiveMarketPrices> {
  const base = baseCurrency.toUpperCase();
  const usdToBase = base === "USD" ? 1 : (ratesToBase["USD"] && ratesToBase["USD"] > 0 ? ratesToBase["USD"] : 1);

  const cryptoUsd: Record<string, number> = {
    USDT: 1,
    USDC: 1,
  };
  const metalPerOzUsd: Record<string, number> = {};
  let liveOk = false;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const ids = Array.from(new Set(Object.values(COINGECKO_IDS))).join(",");
    const res = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${encodeURIComponent(ids)}&vs_currencies=usd`,
      {
        signal: controller.signal,
        next: { revalidate: 900 },
      }
    );
    clearTimeout(timer);

    if (res.ok) {
      const json = (await res.json()) as Record<string, { usd?: number }>;
      for (const [symbol, cgId] of Object.entries(COINGECKO_IDS)) {
        const usd = json[cgId]?.usd;
        if (typeof usd === "number" && usd > 0) {
          cryptoUsd[symbol] = usd;
          if (symbol === "PAXG") {
            metalPerOzUsd["GOLD"] = usd;
          }
        }
      }
      liveOk = true;
    }
  } catch {
    // Graceful fallback if market API times out
  }

  // Also grab Silver / Platinum / Gold spot fallback from open.er-api if available via ratesToBase
  if (!metalPerOzUsd["GOLD"] && ratesToBase["XAU"] && ratesToBase["XAU"] > 0) {
    metalPerOzUsd["GOLD"] = ratesToBase["XAU"] / usdToBase;
  }
  if (ratesToBase["XAG"] && ratesToBase["XAG"] > 0) {
    metalPerOzUsd["SILVER"] = ratesToBase["XAG"] / usdToBase;
  }
  if (ratesToBase["XPT"] && ratesToBase["XPT"] > 0) {
    metalPerOzUsd["PLATINUM"] = ratesToBase["XPT"] / usdToBase;
  }

  const cryptoInBase: Record<string, number> = {};
  for (const [sym, usd] of Object.entries(cryptoUsd)) {
    cryptoInBase[sym] = usd * usdToBase;
  }

  const metalPerOzInBase: Record<string, number> = {};
  const metalPerGramInBase: Record<string, number> = {};
  for (const [metal, ozUsd] of Object.entries(metalPerOzUsd)) {
    const ozBase = ozUsd * usdToBase;
    metalPerOzInBase[metal] = ozBase;
    metalPerGramInBase[metal] = ozBase / TROY_OZ_TO_GRAMS;
  }

  return {
    baseCurrency: base,
    cryptoUsd,
    cryptoInBase,
    metalPerOzUsd,
    metalPerGramInBase,
    metalPerOzInBase,
    updatedAt: new Date().toISOString(),
    source: liveOk ? "live" : "fallback",
  };
}
