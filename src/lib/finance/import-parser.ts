export interface ParsedImportTx {
  id: string;
  direction: "expense" | "income";
  amount: number;
  fee: number;
  currency: string;
  merchant: string;
  description: string;
  reference: string | null;
  date: string;
}

function parseNumber(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function normalizeCurrency(raw?: string | null, fallback = "TZS"): string {
  if (!raw) return fallback;
  const u = raw.toUpperCase().replace(/[^A-Z]/g, "");
  if (u === "TSH" || u === "TSHS" || u === "TZS") return "TZS";
  if (u === "KSH" || u === "KSHS" || u === "KES") return "KES";
  if (u === "USD" || u === "US") return "USD";
  if (u === "EUR") return "EUR";
  if (u === "GBP") return "GBP";
  return u.length >= 3 ? u.slice(0, 3) : fallback;
}

/**
 * Parses one or more pasted Mobile Money / Bank SMS confirmation alerts
 * (M-Pesa, Mixx by Yas / Tigo Pesa, Airtel Money, CRDB, NMB, DTB, Stanbic, etc.).
 */
export function parseMobileMoneyOrBankSms(
  rawText: string,
  defaultCurrency = "TZS"
): ParsedImportTx[] {
  const blocks = rawText
    .split(/\n\s*\n+/)
    .map((b) => b.trim())
    .filter((b) => b.length >= 12);

  const chunks = blocks.length > 0 ? blocks : rawText.trim() ? [rawText.trim()] : [];
  const results: ParsedImportTx[] = [];

  for (let idx = 0; idx < chunks.length; idx++) {
    const msg = chunks[idx]!.replace(/\s+/g, " ").trim();

    // Detect direction (income vs expense)
    const isIncome =
      /\b(you have received|received|credited|deposited|imethibitishwa umepokea|umepokea)\b/i.test(msg) &&
      !/\b(paid|sent|withdrawn|debited|purchase|umetuma|umelipa)\b/i.test(msg.slice(0, 80));

    // Extract reference code (e.g. "RL4829KJF1 Confirmed", "Ref: TX123456")
    const refMatch =
      msg.match(/^([A-Z0-9]{8,14})\s+(?:Confirmed|Imethibitishwa)/i) ??
      msg.match(/\b(?:Ref(?:erence)?|Txn\s*ID|Receipt|Trans\s*ID)[:\s#]*([A-Z0-9-]{6,18})/i);
    const reference = refMatch?.[1]?.toUpperCase() ?? null;

    // Extract primary currency + amount
    const amtMatch =
      msg.match(/\b(TZS|TShs?|KES|KShs?|USD|EUR|GBP)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i) ??
      msg.match(/([0-9,]+(?:\.[0-9]{1,2})?)\s*(TZS|TShs?|KES|KShs?|USD|EUR|GBP)\b/i);

    let amount = 0;
    let currency = defaultCurrency;
    if (amtMatch) {
      const firstIsNum = /^[0-9]/.test(amtMatch[1]!);
      if (firstIsNum) {
        amount = parseNumber(amtMatch[1]!);
        currency = normalizeCurrency(amtMatch[2], defaultCurrency);
      } else {
        currency = normalizeCurrency(amtMatch[1], defaultCurrency);
        amount = parseNumber(amtMatch[2]!);
      }
    }
    if (amount <= 0) continue;

    // Extract fee / transaction cost (optional)
    const feeMatch = msg.match(
      /\b(?:fee|cost|charge|charges|ada|makato)[:\s]*(?:TZS|TShs?|KES|KShs?|USD|EUR|GBP)?\s*([0-9,]+(?:\.[0-9]{1,2})?)/i
    );
    const fee = feeMatch ? parseNumber(feeMatch[1]!) : 0;

    // Extract merchant / counterparty
    const partyMatch =
      msg.match(/\b(?:paid to|sent to|to|from|at|kwenda|kutoka kwa)\s+([A-Za-z0-9 &.'_-]{2,45}?)(?=\s+(?:on|at|ref|new|bal|total|kwa|tarehe|transaction|\.|,|$))/i);
    const merchant = partyMatch?.[1]?.trim() || (isIncome ? "Bank / Mobile Transfer" : "Merchant");

    // Extract date if present (e.g. 29/12/2026 or 2026-12-29)
    const isoDate = msg.match(/\b(20\d{2}-\d{2}-\d{2})\b/)?.[1];
    const dmyDate = msg.match(/\b(\d{1,2})[/-](\d{1,2})[/-](20\d{2}|\d{2})\b/);
    let date = new Date().toISOString().slice(0, 10);
    if (isoDate) {
      date = isoDate;
    } else if (dmyDate) {
      const day = dmyDate[1]!.padStart(2, "0");
      const month = dmyDate[2]!.padStart(2, "0");
      const year = dmyDate[3]!.length === 2 ? `20${dmyDate[3]}` : dmyDate[3]!;
      date = `${year}-${month}-${day}`;
    }

    results.push({
      id: reference ?? `sms-${idx}-${amount}`,
      direction: isIncome ? "income" : "expense",
      amount,
      fee,
      currency,
      merchant,
      description: isIncome ? `Received from ${merchant}` : `Paid to ${merchant}`,
      reference,
      date,
    });
  }

  return results;
}

function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      out.push(cur.trim());
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

/**
 * Parses a bank or mobile money CSV statement with flexible header detection.
 */
export function parseBankStatementCsv(
  csvText: string,
  defaultCurrency = "TZS"
): ParsedImportTx[] {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];

  const headers = splitCsvLine(lines[0]!).map((h) => h.toLowerCase());
  const findCol = (patterns: RegExp[]) =>
    headers.findIndex((h) => patterns.some((p) => p.test(h)));

  const dateCol = findCol([/date/]);
  const descCol = findCol([/desc|narration|memo|details|particular|merchant/]);
  const amtCol = findCol([/^amount$/, /value/]);
  const debitCol = findCol([/debit|withdrawal|paid out|outflow/]);
  const creditCol = findCol([/credit|deposit|paid in|inflow/]);
  const feeCol = findCol([/fee|charge|cost/]);
  const ccyCol = findCol([/curr|ccy/]);
  const refCol = findCol([/ref|id|receipt/]);

  const out: ParsedImportTx[] = [];
  for (let r = 1; r < lines.length; r++) {
    const cols = splitCsvLine(lines[r]!);
    if (cols.length < 2) continue;

    let amount = 0;
    let direction: "expense" | "income" = "expense";

    if (debitCol >= 0 || creditCol >= 0) {
      const debit = debitCol >= 0 ? parseNumber(cols[debitCol] ?? "") : 0;
      const credit = creditCol >= 0 ? parseNumber(cols[creditCol] ?? "") : 0;
      if (debit > 0) {
        amount = debit;
        direction = "expense";
      } else if (credit > 0) {
        amount = credit;
        direction = "income";
      }
    } else if (amtCol >= 0) {
      const rawAmt = (cols[amtCol] ?? "").trim();
      const negative = rawAmt.startsWith("-") || rawAmt.startsWith("(");
      amount = parseNumber(rawAmt);
      direction = negative ? "expense" : "income";
    }

    if (amount <= 0) continue;

    const rawDesc = (descCol >= 0 ? cols[descCol] : "")?.trim() || "Imported transaction";
    const fee = feeCol >= 0 ? parseNumber(cols[feeCol] ?? "") : 0;
    const currency = normalizeCurrency(ccyCol >= 0 ? cols[ccyCol] : null, defaultCurrency);
    const reference = refCol >= 0 && cols[refCol] ? cols[refCol]!.trim() : null;
    const date = (dateCol >= 0 && cols[dateCol] ? cols[dateCol]!.trim().slice(0, 10) : "") ||
      new Date().toISOString().slice(0, 10);

    out.push({
      id: reference ?? `csv-${r}-${amount}`,
      direction,
      amount,
      fee,
      currency,
      merchant: rawDesc.slice(0, 60),
      description: rawDesc,
      reference,
      date,
    });
  }

  return out;
}
