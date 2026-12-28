import Decimal from "decimal.js";

Decimal.set({ precision: 28, rounding: Decimal.ROUND_HALF_UP });

export interface CurrencyInfo {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
  isCrypto: boolean;
}

export const CURRENCIES: Record<string, CurrencyInfo> = {
  TZS: { code: "TZS", name: "Tanzanian Shilling", symbol: "TSh", decimals: 0, isCrypto: false },
  USD: { code: "USD", name: "US Dollar", symbol: "$", decimals: 2, isCrypto: false },
  EUR: { code: "EUR", name: "Euro", symbol: "€", decimals: 2, isCrypto: false },
  GBP: { code: "GBP", name: "British Pound", symbol: "£", decimals: 2, isCrypto: false },
  KES: { code: "KES", name: "Kenyan Shilling", symbol: "KSh", decimals: 2, isCrypto: false },
  UGX: { code: "UGX", name: "Ugandan Shilling", symbol: "USh", decimals: 0, isCrypto: false },
  ZAR: { code: "ZAR", name: "South African Rand", symbol: "R", decimals: 2, isCrypto: false },
  AED: { code: "AED", name: "UAE Dirham", symbol: "د.إ", decimals: 2, isCrypto: false },
  CAD: { code: "CAD", name: "Canadian Dollar", symbol: "CA$", decimals: 2, isCrypto: false },
  AUD: { code: "AUD", name: "Australian Dollar", symbol: "A$", decimals: 2, isCrypto: false },
  CHF: { code: "CHF", name: "Swiss Franc", symbol: "CHF", decimals: 2, isCrypto: false },
  INR: { code: "INR", name: "Indian Rupee", symbol: "₹", decimals: 2, isCrypto: false },
  JPY: { code: "JPY", name: "Japanese Yen", symbol: "¥", decimals: 0, isCrypto: false },
  CNY: { code: "CNY", name: "Chinese Yuan", symbol: "¥", decimals: 2, isCrypto: false },
  RWF: { code: "RWF", name: "Rwandan Franc", symbol: "FRw", decimals: 0, isCrypto: false },
  NGN: { code: "NGN", name: "Nigerian Naira", symbol: "₦", decimals: 2, isCrypto: false },
  QAR: { code: "QAR", name: "Qatari Riyal", symbol: "QR", decimals: 2, isCrypto: false },
  SAR: { code: "SAR", name: "Saudi Riyal", symbol: "SR", decimals: 2, isCrypto: false },
  EGP: { code: "EGP", name: "Egyptian Pound", symbol: "E£", decimals: 2, isCrypto: false },
  MAD: { code: "MAD", name: "Moroccan Dirham", symbol: "MAD", decimals: 2, isCrypto: false },
  GHS: { code: "GHS", name: "Ghanaian Cedi", symbol: "GH₵", decimals: 2, isCrypto: false },
  ETB: { code: "ETB", name: "Ethiopian Birr", symbol: "Br", decimals: 2, isCrypto: false },
  MWK: { code: "MWK", name: "Malawian Kwacha", symbol: "MK", decimals: 2, isCrypto: false },
  ZMW: { code: "ZMW", name: "Zambian Kwacha", symbol: "ZK", decimals: 2, isCrypto: false },
  BWP: { code: "BWP", name: "Botswana Pula", symbol: "P", decimals: 2, isCrypto: false },
  SGD: { code: "SGD", name: "Singapore Dollar", symbol: "S$", decimals: 2, isCrypto: false },
  HKD: { code: "HKD", name: "Hong Kong Dollar", symbol: "HK$", decimals: 2, isCrypto: false },
  NZD: { code: "NZD", name: "New Zealand Dollar", symbol: "NZ$", decimals: 2, isCrypto: false },
  SEK: { code: "SEK", name: "Swedish Krona", symbol: "kr", decimals: 2, isCrypto: false },
  NOK: { code: "NOK", name: "Norwegian Krone", symbol: "kr", decimals: 2, isCrypto: false },
  TRY: { code: "TRY", name: "Turkish Lira", symbol: "₺", decimals: 2, isCrypto: false },
  BRL: { code: "BRL", name: "Brazilian Real", symbol: "R$", decimals: 2, isCrypto: false },
  MXN: { code: "MXN", name: "Mexican Peso", symbol: "MX$", decimals: 2, isCrypto: false },
  MYR: { code: "MYR", name: "Malaysian Ringgit", symbol: "RM", decimals: 2, isCrypto: false },
  THB: { code: "THB", name: "Thai Baht", symbol: "฿", decimals: 2, isCrypto: false },
  PHP: { code: "PHP", name: "Philippine Peso", symbol: "₱", decimals: 2, isCrypto: false },
  BTC: { code: "BTC", name: "Bitcoin", symbol: "₿", decimals: 8, isCrypto: true },
  ETH: { code: "ETH", name: "Ethereum", symbol: "Ξ", decimals: 6, isCrypto: true },
  USDT: { code: "USDT", name: "Tether USD", symbol: "₮", decimals: 2, isCrypto: true },
  USDC: { code: "USDC", name: "USD Coin", symbol: "$", decimals: 2, isCrypto: true },
  SOL: { code: "SOL", name: "Solana", symbol: "◎", decimals: 6, isCrypto: true },
  BNB: { code: "BNB", name: "BNB", symbol: "BNB", decimals: 6, isCrypto: true },
  XRP: { code: "XRP", name: "XRP", symbol: "XRP", decimals: 6, isCrypto: true },
  ADA: { code: "ADA", name: "Cardano", symbol: "₳", decimals: 6, isCrypto: true },
  LTC: { code: "LTC", name: "Litecoin", symbol: "Ł", decimals: 8, isCrypto: true },
  DOGE: { code: "DOGE", name: "Dogecoin", symbol: "Ð", decimals: 4, isCrypto: true },
  MATIC: { code: "MATIC", name: "Polygon", symbol: "MATIC", decimals: 6, isCrypto: true },
  TRX: { code: "TRX", name: "TRON", symbol: "TRX", decimals: 6, isCrypto: true },
  TON: { code: "TON", name: "Toncoin", symbol: "TON", decimals: 6, isCrypto: true },
};

export const FIAT_CURRENCY_CODES = Object.values(CURRENCIES)
  .filter((c) => !c.isCrypto)
  .map((c) => c.code);

export const CRYPTO_CURRENCY_CODES = Object.values(CURRENCIES)
  .filter((c) => c.isCrypto)
  .map((c) => c.code);

export function getCurrencyInfo(code: string): CurrencyInfo {
  const upper = code.toUpperCase();
  return (
    CURRENCIES[upper] ?? {
      code: upper,
      name: upper,
      symbol: upper,
      decimals: 2,
      isCrypto: false,
    }
  );
}

export function isCryptoCurrency(code: string): boolean {
  return getCurrencyInfo(code).isCrypto;
}

export function toDecimal(value: string | number | Decimal | null | undefined): Decimal {
  if (value === null || value === undefined || value === "") return new Decimal(0);
  return new Decimal(value);
}

export function roundForCurrency(
  amount: string | number | Decimal,
  currencyCode: string
): Decimal {
  const info = getCurrencyInfo(currencyCode);
  return toDecimal(amount).toDecimalPlaces(info.decimals, Decimal.ROUND_HALF_UP);
}

export function formatMoney(
  amount: string | number | Decimal | null | undefined,
  currencyCode: string,
  options?: { showCode?: boolean; compact?: boolean; signed?: boolean }
): string {
  const info = getCurrencyInfo(currencyCode);
  const d = toDecimal(amount);
  const abs = d.abs();

  let formatted: string;
  if (options?.compact && !info.isCrypto && abs.greaterThanOrEqualTo(1_000_000)) {
    formatted = new Intl.NumberFormat("en-US", {
      notation: "compact",
      maximumFractionDigits: 2,
    }).format(abs.toNumber());
  } else if (info.isCrypto) {
    formatted = abs.toFixed(info.decimals).replace(/\.?0+$/, "") || "0";
  } else {
    formatted = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: info.decimals,
      maximumFractionDigits: info.decimals,
    }).format(abs.toNumber());
  }

  const sign = d.isNegative() ? "-" : options?.signed && d.isPositive() ? "+" : "";
  const label = options?.showCode ? `${info.code} ` : `${info.symbol} `;
  return info.isCrypto ? `${sign}${formatted} ${info.code}` : `${sign}${label}${formatted}`;
}

export interface ExchangeRateRecord {
  base_currency: string;
  quote_currency: string;
  rate: string | number;
  effective_at?: string;
}

/**
 * Resolves an exchange rate where 1 unit of `fromCurrency` = `rate` units of `toCurrency`.
 * Supports direct pair, inverse pair, or USD-bridge pair when present.
 * Returns null if no recorded rate exists (never silently assumes 1:1).
 */
export function resolveExchangeRate(
  fromCurrency: string,
  toCurrency: string,
  rates: readonly ExchangeRateRecord[]
): Decimal | null {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) return new Decimal(1);

  const direct = rates.find(
    (r) => r.base_currency.toUpperCase() === from && r.quote_currency.toUpperCase() === to
  );
  if (direct && toDecimal(direct.rate).greaterThan(0)) {
    return toDecimal(direct.rate);
  }

  const inverse = rates.find(
    (r) => r.base_currency.toUpperCase() === to && r.quote_currency.toUpperCase() === from
  );
  if (inverse && toDecimal(inverse.rate).greaterThan(0)) {
    return new Decimal(1).dividedBy(toDecimal(inverse.rate));
  }

  return null;
}

export function convertAmount(
  amount: string | number | Decimal,
  fromCurrency: string,
  toCurrency: string,
  rates: readonly ExchangeRateRecord[]
): { converted: Decimal; rate: Decimal } | null {
  const rate = resolveExchangeRate(fromCurrency, toCurrency, rates);
  if (!rate) return null;
  const converted = roundForCurrency(toDecimal(amount).times(rate), toCurrency);
  return { converted, rate };
}

/**
 * Groups balances strictly by currency, keeping crypto assets completely
 * separated from fiat totals. Never sums different currencies raw.
 */
export function consolidateFiatBalances(
  items: ReadonlyArray<{ currency: string; balance: string | number | Decimal }>,
  baseCurrency: string,
  rates: readonly ExchangeRateRecord[]
): {
  baseTotal: Decimal;
  byCurrency: Record<string, Decimal>;
  unconvertedCurrencies: string[];
  cryptoByCurrency: Record<string, Decimal>;
} {
  let baseTotal = new Decimal(0);
  const byCurrency: Record<string, Decimal> = {};
  const cryptoByCurrency: Record<string, Decimal> = {};
  const unconvertedSet = new Set<string>();

  for (const item of items) {
    const code = item.currency.toUpperCase();
    const bal = toDecimal(item.balance);

    if (isCryptoCurrency(code)) {
      cryptoByCurrency[code] = (cryptoByCurrency[code] ?? new Decimal(0)).plus(bal);
      continue;
    }

    byCurrency[code] = (byCurrency[code] ?? new Decimal(0)).plus(bal);
    const conv = convertAmount(bal, code, baseCurrency, rates);
    if (conv) {
      baseTotal = baseTotal.plus(conv.converted);
    } else {
      unconvertedSet.add(code);
    }
  }

  return {
    baseTotal: roundForCurrency(baseTotal, baseCurrency),
    byCurrency,
    unconvertedCurrencies: Array.from(unconvertedSet),
    cryptoByCurrency,
  };
}

/**
 * Formats a foreign-currency amount's base-currency equivalent AND the exchange
 * rate with 2 decimal places for the subtle italic sub-caption beneath amounts.
 * Returns null if the currency already matches baseCurrency or rate is unavailable.
 */
export function formatBaseEquivalent(
  amount: string | number | Decimal,
  fromCurrency: string,
  baseCurrency: string,
  rateToBase: number | null | undefined
): { convertedLabel: string; rateLabel: string; convertedValue: number } | null {
  const from = fromCurrency.toUpperCase();
  const base = baseCurrency.toUpperCase();
  if (from === base || isCryptoCurrency(from)) return null;
  if (!rateToBase || !Number.isFinite(rateToBase) || rateToBase <= 0) return null;

  const baseInfo = getCurrencyInfo(base);
  const convertedValue = toDecimal(amount).times(rateToBase).toNumber();
  const absConverted = Math.abs(convertedValue);
  const formattedAmt = new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(absConverted);
  const sign = convertedValue < 0 ? "-" : "";
  const convertedLabel = `${sign}${baseInfo.symbol} ${formattedAmt}`;

  const fmt2 = (n: number) =>
    new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(n);

  const rateLabel =
    rateToBase >= 0.01
      ? `1 ${from} = ${fmt2(rateToBase)} ${base}`
      : `1 ${base} = ${fmt2(1 / rateToBase)} ${from}`;

  return { convertedLabel, rateLabel, convertedValue };
}
