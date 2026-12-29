import { formatMoney } from "@/lib/finance/money";

export interface HouseholdQaSnapshot {
  baseCurrency: string;
  liquidAccountsTotal: number;
  cashPoolTotal: number;
  envelopesTotal: number;
  savingsTotal: number;
  debtsOwedTotal: number;
  debtsReceivableTotal: number;
  netWorth: number;
  spend30d: number;
  income30d: number;
  envelopes: Array<{
    name: string;
    balance: number;
    target: number;
    priority: string;
  }>;
  expenses30d: Array<{
    description: string;
    merchant: string | null;
    category: string | null;
    envelopeName: string | null;
    amountBase: number;
  }>;
  upcomingBills: Array<{
    name: string;
    amountBase: number;
    nextDueDate: string;
    frequency: string;
  }>;
  debts: Array<{
    name: string;
    direction: "owed_by_us" | "owed_to_us";
    balanceBase: number;
    apr: number;
  }>;
}

export interface HouseholdQaAnswer {
  answer: string;
  highlights: Array<{ label: string; value: string }>;
  suggestedRoute?: string;
}

function extractFirstNumber(text: string): number | null {
  const m = text.match(/([0-9][0-9,]*(?:\.[0-9]+)?)\s*(k|m)?\b/i);
  if (!m) return null;
  const base = Number(m[1]!.replace(/,/g, ""));
  if (!Number.isFinite(base) || base <= 0) return null;
  const suffix = (m[2] ?? "").toLowerCase();
  if (suffix === "k") return base * 1_000;
  if (suffix === "m") return base * 1_000_000;
  return base;
}

function topEntries(map: Map<string, number>, limit = 3): Array<[string, number]> {
  return Array.from(map.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit);
}

/**
 * Deterministic household financial Q&A engine backed by live RLS-scoped data.
 * Never fabricates numbers — every figure comes directly from the provided snapshot.
 */
export function answerHouseholdQuestion(
  rawQuestion: string,
  snap: HouseholdQaSnapshot
): HouseholdQaAnswer {
  const q = rawQuestion.trim().toLowerCase();
  const ccy = snap.baseCurrency;
  const fmt = (n: number) => formatMoney(n, ccy);

  const liquidAvailable = snap.liquidAccountsTotal + snap.cashPoolTotal;

  // 1. Affordability check: "can we afford 500,000 for ..."
  if (/\b(afford|can i spend|can we spend|can i buy|can we buy|enough for)\b/.test(q)) {
    const requested = extractFirstNumber(q);
    if (requested !== null) {
      const matchedEnv = snap.envelopes.find((e) =>
        q.includes(e.name.toLowerCase())
      );

      if (matchedEnv) {
        const afterEnv = matchedEnv.balance - requested;
        const canCoverEnv = afterEnv >= 0;
        const canCoverLiquid = liquidAvailable + matchedEnv.balance >= requested;
        return {
          answer: canCoverEnv
            ? `Yes — your **${matchedEnv.name}** envelope holds ${fmt(matchedEnv.balance)}, which fully covers ${fmt(requested)} with ${fmt(afterEnv)} remaining in the envelope.`
            : canCoverLiquid
              ? `Not from **${matchedEnv.name}** alone (${fmt(matchedEnv.balance)} available, short by ${fmt(Math.abs(afterEnv))}). However, your household has ${fmt(liquidAvailable)} in bank accounts & cash pool if you choose to cover the gap.`
              : `No — ${fmt(requested)} exceeds both **${matchedEnv.name}** (${fmt(matchedEnv.balance)}) and your available liquid cash (${fmt(liquidAvailable)}).`,
          highlights: [
            { label: "Requested", value: fmt(requested) },
            { label: `${matchedEnv.name} Balance`, value: fmt(matchedEnv.balance) },
            { label: "After Purchase", value: fmt(afterEnv) },
            { label: "Pool & Bank Cash", value: fmt(liquidAvailable) },
          ],
          suggestedRoute: "/envelopes",
        };
      }

      const afterCash = liquidAvailable - requested;
      const upcomingBillsTotal = snap.upcomingBills.reduce((s, b) => s + b.amountBase, 0);
      const safeAfterBills = afterCash - upcomingBillsTotal;
      return {
        answer:
          afterCash < 0
            ? `No — ${fmt(requested)} exceeds your unreserved bank & cash pool balance of ${fmt(liquidAvailable)} by ${fmt(Math.abs(afterCash))}. (Protected savings of ${fmt(snap.savingsTotal)} are excluded.)`
            : safeAfterBills < 0
              ? `Caution — you have ${fmt(liquidAvailable)} available, so ${fmt(requested)} leaves ${fmt(afterCash)}. However, you also have ${fmt(upcomingBillsTotal)} in upcoming recurring bills, which would put you ${fmt(Math.abs(safeAfterBills))} short.`
              : `Yes — you have ${fmt(liquidAvailable)} across bank accounts & your Monthly Cash Pool. Spending ${fmt(requested)} leaves ${fmt(afterCash)} (${fmt(safeAfterBills)} after accounting for ${fmt(upcomingBillsTotal)} in upcoming recurring bills).`,
        highlights: [
          { label: "Requested", value: fmt(requested) },
          { label: "Available Cash", value: fmt(liquidAvailable) },
          { label: "Left After Spend", value: fmt(afterCash) },
          { label: "Upcoming Bills", value: fmt(upcomingBillsTotal) },
        ],
        suggestedRoute: "/accounts",
      };
    }
  }

  // 2. Underfunded envelopes / budget shortfall
  if (/\b(underfunded|shortfall|short|missing funding|envelope|budget)\b/.test(q)) {
    const underfunded = snap.envelopes
      .map((e) => ({ ...e, gap: Math.max(0, e.target - e.balance) }))
      .filter((e) => e.gap > 0.01)
      .sort((a, b) => b.gap - a.gap);

    const totalGap = underfunded.reduce((s, e) => s + e.gap, 0);
    if (underfunded.length === 0) {
      return {
        answer: `All ${snap.envelopes.length} active envelope(s) are fully funded against their monthly targets, holding ${fmt(snap.envelopesTotal)} in total.`,
        highlights: [
          { label: "Envelopes", value: String(snap.envelopes.length) },
          { label: "Total Balance", value: fmt(snap.envelopesTotal) },
          { label: "Shortfall", value: fmt(0) },
        ],
        suggestedRoute: "/envelopes",
      };
    }

    const summaryList = underfunded
      .slice(0, 4)
      .map((e) => `${e.name} (short ${fmt(e.gap)})`)
      .join(", ");

    return {
      answer: `You have ${underfunded.length} underfunded envelope(s) totaling ${fmt(totalGap)} in shortfall: ${summaryList}. Your Monthly Cash Pool currently holds ${fmt(snap.cashPoolTotal)}.`,
      highlights: [
        { label: "Underfunded", value: String(underfunded.length) },
        { label: "Total Shortfall", value: fmt(totalGap) },
        { label: "Monthly Cash Pool", value: fmt(snap.cashPoolTotal) },
      ],
      suggestedRoute: "/envelopes",
    };
  }

  // 3. Upcoming recurring bills & subscriptions
  if (/\b(bill|bills|due|subscription|subscriptions|recurring|fixed)\b/.test(q)) {
    const monthlyBurn = snap.upcomingBills.reduce((s, b) => {
      if (b.frequency === "weekly") return s + b.amountBase * 4.33;
      if (b.frequency === "biweekly") return s + b.amountBase * 2.167;
      if (b.frequency === "quarterly") return s + b.amountBase / 3;
      if (b.frequency === "semiannual") return s + b.amountBase / 6;
      if (b.frequency === "yearly") return s + b.amountBase / 12;
      return s + b.amountBase;
    }, 0);

    if (snap.upcomingBills.length === 0) {
      return {
        answer: `You don't have any active recurring bills configured yet. Add your rent, utilities, and subscriptions on the Bills page to get due-date and price-hike alerts.`,
        highlights: [
          { label: "Active Bills", value: "0" },
          { label: "Monthly Fixed Burn", value: fmt(0) },
        ],
        suggestedRoute: "/bills",
      };
    }

    const nextFew = [...snap.upcomingBills]
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))
      .slice(0, 3)
      .map((b) => `${b.name} (${fmt(b.amountBase)} on ${b.nextDueDate})`)
      .join("; ");

    return {
      answer: `You have ${snap.upcomingBills.length} active recurring bill(s) with an estimated monthly fixed burn of ${fmt(monthlyBurn)}. Next due: ${nextFew}.`,
      highlights: [
        { label: "Active Bills", value: String(snap.upcomingBills.length) },
        { label: "Est. Monthly Burn", value: fmt(monthlyBurn) },
        { label: "Next Due", value: snap.upcomingBills[0]?.nextDueDate ?? "—" },
      ],
      suggestedRoute: "/bills",
    };
  }

  // 4. Debts, loans & IOUs
  if (/\b(debt|debts|loan|loans|owe|owed|iou|ious|interest|apr)\b/.test(q)) {
    const owed = snap.debts.filter((d) => d.direction === "owed_by_us");
    const highestApr = [...owed].sort((a, b) => b.apr - a.apr)[0];
    if (snap.debts.length === 0) {
      return {
        answer: `Great news — no active debts, loans, or IOUs are recorded for your household.`,
        highlights: [
          { label: "Total Owed", value: fmt(0) },
          { label: "Owed To You", value: fmt(0) },
        ],
        suggestedRoute: "/debts",
      };
    }

    return {
      answer: `Your household owes ${fmt(snap.debtsOwedTotal)} across ${owed.length} active debt(s), and ${fmt(snap.debtsReceivableTotal)} is owed back to you.${highestApr ? ` Highest-APR priority (Avalanche): ${highestApr.name} at ${highestApr.apr}% APR (${fmt(highestApr.balanceBase)}).` : ""}`,
      highlights: [
        { label: "Total Owed", value: fmt(snap.debtsOwedTotal) },
        { label: "Owed To You", value: fmt(snap.debtsReceivableTotal) },
        { label: "Highest APR", value: highestApr ? `${highestApr.apr}%` : "0%" },
      ],
      suggestedRoute: "/debts",
    };
  }

  // 5. Net worth, savings, emergency runway
  if (/\b(net worth|wealth|savings|save|runway|emergency|how much cash|balance)\b/.test(q)) {
    const monthlySavings = snap.income30d - snap.spend30d;
    const savingsRate = snap.income30d > 0 ? (monthlySavings / snap.income30d) * 100 : 0;
    const runwayMonths = snap.spend30d > 0 ? snap.savingsTotal / snap.spend30d : 0;

    return {
      answer: `Your household's estimated net worth is ${fmt(snap.netWorth)} (${fmt(liquidAvailable)} in accounts & pool, ${fmt(snap.envelopesTotal)} in envelopes, ${fmt(snap.savingsTotal)} in savings, minus ${fmt(snap.debtsOwedTotal)} in debts). At your current 30-day spending pace (${fmt(snap.spend30d)}), your savings cover roughly ${runwayMonths.toFixed(1)} months.`,
      highlights: [
        { label: "Net Worth", value: fmt(snap.netWorth) },
        { label: "Total Savings", value: fmt(snap.savingsTotal) },
        { label: "30d Savings Rate", value: `${savingsRate.toFixed(1)}%` },
        { label: "Runway", value: `${runwayMonths.toFixed(1)} mo` },
      ],
      suggestedRoute: "/reports",
    };
  }

  // 6. Spending breakdown / top merchant / keyword spend
  if (/\b(spend|spent|spending|expense|expenses|merchant|category|top|month|where did)\b/.test(q)) {
    // Check if the user asked about a specific envelope or category
    const matchedEnv = snap.envelopes.find((e) => q.includes(e.name.toLowerCase()));
    if (matchedEnv) {
      const envSpend = snap.expenses30d
        .filter((e) => e.envelopeName?.toLowerCase() === matchedEnv.name.toLowerCase())
        .reduce((s, e) => s + e.amountBase, 0);
      return {
        answer: `Over the last 30 days, you spent ${fmt(envSpend)} from **${matchedEnv.name}**. Current remaining balance in that envelope is ${fmt(matchedEnv.balance)} (monthly target: ${fmt(matchedEnv.target)}).`,
        highlights: [
          { label: `${matchedEnv.name} 30d`, value: fmt(envSpend) },
          { label: "Remaining", value: fmt(matchedEnv.balance) },
          { label: "Monthly Target", value: fmt(matchedEnv.target) },
        ],
        suggestedRoute: "/expenses",
      };
    }

    const catTotals = new Map<string, number>();
    const merchantTotals = new Map<string, number>();
    for (const exp of snap.expenses30d) {
      const cat = exp.envelopeName || exp.category || "Direct Account";
      catTotals.set(cat, (catTotals.get(cat) ?? 0) + exp.amountBase);
      if (exp.merchant) {
        merchantTotals.set(exp.merchant, (merchantTotals.get(exp.merchant) ?? 0) + exp.amountBase);
      }
    }

    const topCats = topEntries(catTotals, 3);
    const topMerch = topEntries(merchantTotals, 3);
    const catLine = topCats.map(([k, v]) => `${k} (${fmt(v)})`).join(", ") || "none yet";
    const merchLine = topMerch.map(([k, v]) => `${k} (${fmt(v)})`).join(", ");

    return {
      answer: `In the last 30 days, your household spent ${fmt(snap.spend30d)} across ${snap.expenses30d.length} expense(s). Top categories: ${catLine}.${merchLine ? ` Top merchants: ${merchLine}.` : ""}`,
      highlights: [
        { label: "30-Day Spend", value: fmt(snap.spend30d) },
        { label: "30-Day Income", value: fmt(snap.income30d) },
        { label: "Top Category", value: topCats[0]?.[0] ?? "—" },
      ],
      suggestedRoute: "/reports",
    };
  }

  // 7. General overview fallback
  const underfundedCount = snap.envelopes.filter((e) => e.target - e.balance > 0.01).length;
  return {
    answer: `Here's a live snapshot of your household: Net worth is ${fmt(snap.netWorth)}, 30-day spending is ${fmt(snap.spend30d)} (income: ${fmt(snap.income30d)}), ${underfundedCount} envelope(s) are underfunded, and ${snap.upcomingBills.length} recurring bill(s) are active. Try asking: "Can we afford 250,000?", "Which envelopes are underfunded?", or "What are my top spending categories?"`,
    highlights: [
      { label: "Net Worth", value: fmt(snap.netWorth) },
      { label: "30-Day Spend", value: fmt(snap.spend30d) },
      { label: "Savings", value: fmt(snap.savingsTotal) },
      { label: "Underfunded", value: String(underfundedCount) },
    ],
    suggestedRoute: "/dashboard",
  };
}
