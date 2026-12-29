import { parseMobileMoneyOrBankSms } from "@/lib/finance/import-parser";

export interface ParsedQuickLog {
  amount: number;
  currency: string;
  keyword: string;
  description: string;
  merchant: string | null;
  tags: string[];
  source: "shorthand" | "sms";
}

const KNOWN_CURRENCIES = new Set(["TZS", "KES", "UGX", "RWF", "USD", "EUR", "GBP", "ZAR", "NGN", "AED", "INR"]);

function normalizeCcy(raw: string, fallback: string): string {
  const u = raw.toUpperCase();
  if (u === "TSH" || u === "TSHS") return "TZS";
  if (u === "KSH" || u === "KSHS") return "KES";
  if (KNOWN_CURRENCIES.has(u)) return u;
  return fallback.toUpperCase();
}

/**
 * Parses concise chat messages like:
 * - "78000 groceries shoppers #weekly"
 * - "USD 25.50 uber airport #travel #work"
 * - "spent 15,000 on lunch at cafe"
 * Or full Mobile Money / Bank SMS confirmation messages via `parseMobileMoneyOrBankSms`.
 */
export function parseQuickLogMessage(
  rawText: string,
  defaultCurrency: string
): ParsedQuickLog | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const baseCcy = defaultCurrency.toUpperCase();

  // Extract trailing/inline hashtags first
  const tags: string[] = [];
  const textWithoutTags = trimmed
    .replace(/#([a-zA-Z0-9_-]{1,32})/g, (_match, tag: string) => {
      const clean = tag.toLowerCase();
      if (!tags.includes(clean)) tags.push(clean);
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();

  // Delegate full bank / mobile money SMS confirmations to the existing SMS parser
  if (
    textWithoutTags.length >= 45 &&
    /\b(confirmed|imethibitishwa|you have paid|paid to|sent to|balance|new bal|transaction|debited)\b/i.test(
      textWithoutTags
    )
  ) {
    const parsedSms = parseMobileMoneyOrBankSms(textWithoutTags, baseCcy);
    const first = parsedSms.find((item) => item.direction === "expense" && item.amount > 0);
    if (first) {
      return {
        amount: first.amount,
        currency: first.currency,
        keyword: first.merchant.toLowerCase(),
        description: first.description,
        merchant: first.merchant,
        tags,
        source: "sms",
      };
    }
  }

  // Shorthand patterns:
  // 1. Optional prefix ("spent", "paid", "bought"), optional currency, amount, optional currency, remainder
  const shorthand = textWithoutTags.match(
    /^(?:(?:spent|paid|bought|log|expense)\s+)?(?:(TZS|TShs?|KES|KShs?|UGX|RWF|USD|EUR|GBP|ZAR|NGN|AED|INR)\s*)?([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:(TZS|TShs?|KES|KShs?|UGX|RWF|USD|EUR|GBP|ZAR|NGN|AED|INR)\b)?\s*(.*)$/i
  );

  if (!shorthand) return null;

  const ccyPrefix = shorthand[1];
  const amountNum = Number((shorthand[2] ?? "").replace(/,/g, ""));
  const ccySuffix = shorthand[3];
  const remainderRaw = (shorthand[4] ?? "").trim();

  if (!Number.isFinite(amountNum) || amountNum <= 0) return null;

  const currency = normalizeCcy(ccyPrefix || ccySuffix || baseCcy, baseCcy);
  const cleanedRemainder = remainderRaw
    .replace(/^(?:on|for|at)\s+/i, "")
    .replace(/\s+/g, " ")
    .trim();

  const words = cleanedRemainder.split(" ").filter(Boolean);
  const keyword = (words[0] ?? "general").toLowerCase();
  const description = cleanedRemainder || "Quick-log expense";

  // Extract merchant if "at <merchant>" appears
  const atMatch = cleanedRemainder.match(/\bat\s+([A-Za-z0-9 &'._-]{2,40})$/i);
  const merchant = atMatch?.[1]?.trim() ?? (words.length >= 2 ? words.slice(1).join(" ") : null);

  return {
    amount: amountNum,
    currency,
    keyword,
    description,
    merchant: merchant ? merchant.slice(0, 60) : null,
    tags,
    source: "shorthand",
  };
}
