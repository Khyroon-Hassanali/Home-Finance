import type { FinancialAccountType } from "./types";

export interface CountryConfig {
  code: string;
  name: string;
  defaultCurrency: string;
  hasMobileMoney: boolean;
  hasTopupCard: boolean;
}

export const COUNTRIES: CountryConfig[] = [
  // East & Central Africa
  { code: "TZ", name: "Tanzania", defaultCurrency: "TZS", hasMobileMoney: true, hasTopupCard: true },
  { code: "KE", name: "Kenya", defaultCurrency: "KES", hasMobileMoney: true, hasTopupCard: true },
  { code: "UG", name: "Uganda", defaultCurrency: "UGX", hasMobileMoney: true, hasTopupCard: true },
  { code: "RW", name: "Rwanda", defaultCurrency: "RWF", hasMobileMoney: true, hasTopupCard: true },
  { code: "ET", name: "Ethiopia", defaultCurrency: "ETB", hasMobileMoney: true, hasTopupCard: false },
  { code: "CD", name: "DR Congo", defaultCurrency: "USD", hasMobileMoney: true, hasTopupCard: false },
  // Southern & West Africa
  { code: "ZA", name: "South Africa", defaultCurrency: "ZAR", hasMobileMoney: true, hasTopupCard: true },
  { code: "NG", name: "Nigeria", defaultCurrency: "NGN", hasMobileMoney: true, hasTopupCard: true },
  { code: "GH", name: "Ghana", defaultCurrency: "GHS", hasMobileMoney: true, hasTopupCard: true },
  { code: "ZM", name: "Zambia", defaultCurrency: "ZMW", hasMobileMoney: true, hasTopupCard: true },
  { code: "MW", name: "Malawi", defaultCurrency: "MWK", hasMobileMoney: true, hasTopupCard: false },
  { code: "BW", name: "Botswana", defaultCurrency: "BWP", hasMobileMoney: true, hasTopupCard: true },
  { code: "MZ", name: "Mozambique", defaultCurrency: "USD", hasMobileMoney: true, hasTopupCard: false },
  { code: "ZW", name: "Zimbabwe", defaultCurrency: "USD", hasMobileMoney: true, hasTopupCard: false },
  { code: "SN", name: "Senegal", defaultCurrency: "EUR", hasMobileMoney: true, hasTopupCard: true },
  { code: "CI", name: "Côte d'Ivoire", defaultCurrency: "EUR", hasMobileMoney: true, hasTopupCard: true },
  { code: "CM", name: "Cameroon", defaultCurrency: "EUR", hasMobileMoney: true, hasTopupCard: true },
  // North Africa & Middle East
  { code: "EG", name: "Egypt", defaultCurrency: "EGP", hasMobileMoney: true, hasTopupCard: true },
  { code: "MA", name: "Morocco", defaultCurrency: "MAD", hasMobileMoney: true, hasTopupCard: true },
  { code: "AE", name: "United Arab Emirates", defaultCurrency: "AED", hasMobileMoney: false, hasTopupCard: true },
  { code: "SA", name: "Saudi Arabia", defaultCurrency: "SAR", hasMobileMoney: false, hasTopupCard: true },
  { code: "QA", name: "Qatar", defaultCurrency: "QAR", hasMobileMoney: false, hasTopupCard: true },
  { code: "TR", name: "Turkey", defaultCurrency: "TRY", hasMobileMoney: false, hasTopupCard: true },
  // Europe
  { code: "GB", name: "United Kingdom", defaultCurrency: "GBP", hasMobileMoney: false, hasTopupCard: true },
  { code: "DE", name: "Germany", defaultCurrency: "EUR", hasMobileMoney: false, hasTopupCard: true },
  { code: "FR", name: "France", defaultCurrency: "EUR", hasMobileMoney: false, hasTopupCard: true },
  { code: "NL", name: "Netherlands", defaultCurrency: "EUR", hasMobileMoney: false, hasTopupCard: true },
  { code: "ES", name: "Spain", defaultCurrency: "EUR", hasMobileMoney: false, hasTopupCard: true },
  { code: "IT", name: "Italy", defaultCurrency: "EUR", hasMobileMoney: false, hasTopupCard: true },
  { code: "IE", name: "Ireland", defaultCurrency: "EUR", hasMobileMoney: false, hasTopupCard: true },
  { code: "CH", name: "Switzerland", defaultCurrency: "CHF", hasMobileMoney: false, hasTopupCard: true },
  { code: "SE", name: "Sweden", defaultCurrency: "SEK", hasMobileMoney: false, hasTopupCard: true },
  { code: "NO", name: "Norway", defaultCurrency: "NOK", hasMobileMoney: false, hasTopupCard: true },
  // Americas
  { code: "US", name: "United States", defaultCurrency: "USD", hasMobileMoney: false, hasTopupCard: true },
  { code: "CA", name: "Canada", defaultCurrency: "CAD", hasMobileMoney: false, hasTopupCard: true },
  { code: "BR", name: "Brazil", defaultCurrency: "BRL", hasMobileMoney: true, hasTopupCard: true },
  { code: "MX", name: "Mexico", defaultCurrency: "MXN", hasMobileMoney: true, hasTopupCard: true },
  // Asia-Pacific
  { code: "IN", name: "India", defaultCurrency: "INR", hasMobileMoney: true, hasTopupCard: true },
  { code: "PK", name: "Pakistan", defaultCurrency: "USD", hasMobileMoney: true, hasTopupCard: true },
  { code: "BD", name: "Bangladesh", defaultCurrency: "USD", hasMobileMoney: true, hasTopupCard: false },
  { code: "PH", name: "Philippines", defaultCurrency: "PHP", hasMobileMoney: true, hasTopupCard: true },
  { code: "ID", name: "Indonesia", defaultCurrency: "USD", hasMobileMoney: true, hasTopupCard: true },
  { code: "MY", name: "Malaysia", defaultCurrency: "MYR", hasMobileMoney: true, hasTopupCard: true },
  { code: "TH", name: "Thailand", defaultCurrency: "THB", hasMobileMoney: true, hasTopupCard: true },
  { code: "CN", name: "China", defaultCurrency: "CNY", hasMobileMoney: true, hasTopupCard: true },
  { code: "SG", name: "Singapore", defaultCurrency: "SGD", hasMobileMoney: false, hasTopupCard: true },
  { code: "HK", name: "Hong Kong", defaultCurrency: "HKD", hasMobileMoney: false, hasTopupCard: true },
  { code: "JP", name: "Japan", defaultCurrency: "JPY", hasMobileMoney: false, hasTopupCard: true },
  { code: "AU", name: "Australia", defaultCurrency: "AUD", hasMobileMoney: false, hasTopupCard: true },
  { code: "NZ", name: "New Zealand", defaultCurrency: "NZD", hasMobileMoney: false, hasTopupCard: true },
];

const COUNTRY_BY_CODE: Record<string, CountryConfig> = Object.fromEntries(
  COUNTRIES.map((c) => [c.code, c])
);

export function getCountryConfig(code?: string | null): CountryConfig {
  const upper = (code ?? "TZ").toUpperCase();
  return COUNTRY_BY_CODE[upper] ?? COUNTRIES[0]!;
}

const CURRENCY_TO_COUNTRY: Record<string, string> = {
  TZS: "TZ",
  KES: "KE",
  UGX: "UG",
  RWF: "RW",
  ETB: "ET",
  ZAR: "ZA",
  NGN: "NG",
  GHS: "GH",
  ZMW: "ZM",
  MWK: "MW",
  BWP: "BW",
  EGP: "EG",
  MAD: "MA",
  AED: "AE",
  SAR: "SA",
  QAR: "QA",
  TRY: "TR",
  GBP: "GB",
  EUR: "DE",
  CHF: "CH",
  SEK: "SE",
  NOK: "NO",
  USD: "US",
  CAD: "CA",
  BRL: "BR",
  MXN: "MX",
  INR: "IN",
  PHP: "PH",
  MYR: "MY",
  THB: "TH",
  CNY: "CN",
  SGD: "SG",
  HKD: "HK",
  JPY: "JP",
  AUD: "AU",
  NZD: "NZ",
};

export function inferCountryFromCurrency(currencyCode: string): string {
  return CURRENCY_TO_COUNTRY[currencyCode.toUpperCase()] ?? "TZ";
}

export function getAvailableAccountTypesForCountry(
  countryCode: string,
  options?: { includeCrypto?: boolean }
): FinancialAccountType[] {
  const cfg = getCountryConfig(countryCode);
  const types: FinancialAccountType[] = [
    "bank",
    "credit_card",
    "cash_in_hand",
    "physical_savings",
    "payment_platform",
    "business_account",
  ];
  if (cfg.hasMobileMoney) types.push("mobile_money");
  if (cfg.hasTopupCard) types.push("topup_card");
  if (options?.includeCrypto !== false) types.push("crypto");
  types.push("other");
  return types;
}
