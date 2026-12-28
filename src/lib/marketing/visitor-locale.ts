import { headers } from "next/headers";
import { getCountryConfig } from "@/lib/finance/countries";
import { getLiveFxRates } from "@/lib/finance/live-fx";
import { formatBaseEquivalent, formatMoney } from "@/lib/finance/money";

export interface VisitorSampleFolio {
  countryCode: string;
  localCurrency: string;
  pricingCurrency: "USD" | "TZS";
  reserve: {
    foreignFormatted: string;
    localEquivalentLine: string | null;
  };
  groceriesSpent: string;
  custodyRemaining: string;
  sideIncome: {
    foreignFormatted: string;
    localEquivalentLine: string | null;
  };
}

function parseCountryFromAcceptLanguage(headerValue: string | null): string | null {
  if (!headerValue) return null;
  const parts = headerValue.split(",");
  for (const part of parts) {
    const tag = part.split(";")[0]?.trim();
    if (!tag) continue;
    const match = tag.match(/^[a-zA-Z]{2,3}-([a-zA-Z]{2})$/);
    if (match?.[1]) {
      return match[1].toUpperCase();
    }
  }
  return null;
}

export async function getVisitorLocaleData(): Promise<VisitorSampleFolio> {
  const hdrs = await headers();
  const vercelCountry = hdrs.get("x-vercel-ip-country")?.trim().toUpperCase();
  const fallbackCountry = parseCountryFromAcceptLanguage(hdrs.get("accept-language"));
  const resolvedCountryCode =
    vercelCountry && /^[A-Z]{2}$/.test(vercelCountry)
      ? vercelCountry
      : fallbackCountry ?? "US";

  const country = getCountryConfig(resolvedCountryCode);
  const localCurrency = country.defaultCurrency.toUpperCase();
  const pricingCurrency: "USD" | "TZS" = localCurrency === "TZS" ? "TZS" : "USD";

  // Pick two distinct foreign currencies so visitors always see authentic live conversion beneath
  const reserveForeignCcy = localCurrency === "USD" ? "EUR" : "USD";
  const sideForeignCcy =
    localCurrency === "EUR" ? "GBP" : reserveForeignCcy === "EUR" ? "GBP" : "EUR";

  const reserveAmount = 2450;
  const sideAmount = 420;

  let ratesToBase: Record<string, number> = {};
  try {
    const liveFx = await getLiveFxRates(localCurrency, []);
    ratesToBase = liveFx.ratesToBase;
  } catch {
    ratesToBase = {};
  }

  const reserveEq = formatBaseEquivalent(
    reserveAmount,
    reserveForeignCcy,
    localCurrency,
    ratesToBase[reserveForeignCcy]
  );
  const sideEq = formatBaseEquivalent(
    sideAmount,
    sideForeignCcy,
    localCurrency,
    ratesToBase[sideForeignCcy]
  );

  // Express sample groceries/custody amounts naturally in visitor's local currency
  const usdToLocal = localCurrency === "USD" ? 1 : ratesToBase["USD"] ?? 1;
  const groceryLocal = Math.round(30 * usdToLocal);
  const custodyLocal = Math.round(9 * usdToLocal);

  return {
    countryCode: country.code,
    localCurrency,
    pricingCurrency,
    reserve: {
      foreignFormatted: formatMoney(reserveAmount, reserveForeignCcy),
      localEquivalentLine: reserveEq
        ? `≈ ${reserveEq.convertedLabel} (${reserveEq.rateLabel})`
        : null,
    },
    groceriesSpent: formatMoney(groceryLocal, localCurrency),
    custodyRemaining: formatMoney(custodyLocal, localCurrency),
    sideIncome: {
      foreignFormatted: formatMoney(sideAmount, sideForeignCcy),
      localEquivalentLine: sideEq ? `≈ ${sideEq.convertedLabel} (${sideEq.rateLabel})` : null,
    },
  };
}
