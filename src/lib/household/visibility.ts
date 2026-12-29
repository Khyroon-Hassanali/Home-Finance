export interface HiddenFeatures {
  hide_crypto: boolean;
  hide_fx: boolean;
  hidden_sections: string[];
}

export const DEFAULT_HIDDEN_FEATURES: HiddenFeatures = {
  hide_crypto: false,
  hide_fx: false,
  hidden_sections: [],
};

export const HIDEABLE_SECTIONS: Array<{
  key: string;
  href: string;
  label: string;
  description: string;
}> = [
  {
    key: "income",
    href: "/income",
    label: "Income",
    description: "Hide Household & Side Income navigation from other users and admins.",
  },
  {
    key: "envelopes",
    href: "/envelopes",
    label: "Envelopes & Budgets",
    description: "Hide Envelopes / Budgets section from other users and admins.",
  },
  {
    key: "custody",
    href: "/custody",
    label: "Cash Custody",
    description: "Hide Cash Custody & Reconciliation from other users and admins.",
  },
  {
    key: "savings",
    href: "/savings",
    label: "Savings",
    description: "Hide Savings & Withdrawal Approvals from other users and admins.",
  },
  {
    key: "expenses",
    href: "/expenses",
    label: "Expenses",
    description: "Hide Expenses page from other users and admins.",
  },
  {
    key: "bills",
    href: "/bills",
    label: "Recurring Bills",
    description: "Hide Recurring Bills & Subscriptions calendar.",
  },
  {
    key: "debts",
    href: "/debts",
    label: "Debts & IOUs",
    description: "Hide Debts, Loans & IOUs tracker.",
  },
  {
    key: "requests",
    href: "/requests",
    label: "Money Requests",
    description: "Hide Money Requests from other users and admins.",
  },
  {
    key: "timeline",
    href: "/timeline",
    label: "Ledger Timeline",
    description: "Hide full Ledger Timeline from other users and admins.",
  },
  {
    key: "reports",
    href: "/reports",
    label: "Reports & Exports",
    description: "Hide Financial Reports & Exports from other users and admins.",
  },
];

const VALID_KEYS = new Set(HIDEABLE_SECTIONS.map((s) => s.key));

export function normalizeHiddenFeatures(raw: unknown): HiddenFeatures {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_HIDDEN_FEATURES };
  }
  const obj = raw as Record<string, unknown>;
  const rawSections = Array.isArray(obj.hidden_sections) ? obj.hidden_sections : [];
  return {
    hide_crypto: Boolean(obj.hide_crypto),
    hide_fx: Boolean(obj.hide_fx),
    hidden_sections: Array.from(
      new Set(rawSections.map((s) => String(s)).filter((s) => VALID_KEYS.has(s)))
    ),
  };
}

export function isSectionVisible(
  ctx: { isSuperAdmin: boolean; hiddenFeatures: HiddenFeatures },
  sectionKey: string
): boolean {
  if (ctx.isSuperAdmin) return true;
  return !ctx.hiddenFeatures.hidden_sections.includes(sectionKey);
}
