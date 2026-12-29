export interface HiddenFeatures {
  hide_crypto: boolean;
  hide_fx: boolean;
  hidden_sections: string[];
  role_hidden_sections?: Record<string, string[]>;
}

export const DEFAULT_HIDDEN_FEATURES: HiddenFeatures = {
  hide_crypto: false,
  hide_fx: false,
  hidden_sections: [],
  role_hidden_sections: {},
};

export const HIDEABLE_ROLES: Array<{ key: string; label: string }> = [
  { key: "__all__", label: "All Non-Admins" },
  { key: "approver", label: "Approver" },
  { key: "member", label: "Member" },
  { key: "viewer", label: "Viewer" },
];

export const HIDEABLE_SECTIONS: Array<{
  key: string;
  href: string;
  label: string;
  description: string;
}> = [
  {
    key: "accounts",
    href: "/accounts",
    label: "Accounts",
    description: "Hide Bank, Mobile Money, Cash & Crypto Accounts from selected roles.",
  },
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
  const rawRoleMap =
    obj.role_hidden_sections && typeof obj.role_hidden_sections === "object"
      ? (obj.role_hidden_sections as Record<string, unknown>)
      : {};
  const role_hidden_sections: Record<string, string[]> = {};
  for (const [roleKey, list] of Object.entries(rawRoleMap)) {
    if (!Array.isArray(list)) continue;
    const cleanKey = roleKey.trim().toLowerCase();
    if (!cleanKey || cleanKey === "owner") continue;
    const cleaned = Array.from(
      new Set(list.map((s) => String(s)).filter((s) => VALID_KEYS.has(s)))
    );
    if (cleaned.length > 0) {
      role_hidden_sections[cleanKey] = cleaned;
    }
  }
  return {
    hide_crypto: Boolean(obj.hide_crypto),
    hide_fx: Boolean(obj.hide_fx),
    hidden_sections: Array.from(
      new Set(rawSections.map((s) => String(s)).filter((s) => VALID_KEYS.has(s)))
    ),
    role_hidden_sections,
  };
}

export function getHiddenSectionsForRole(
  hiddenFeatures: HiddenFeatures,
  role: string,
  isSuperAdmin: boolean
): string[] {
  if (isSuperAdmin) return [];
  const base = hiddenFeatures.hidden_sections ?? [];
  const roleSpecific = hiddenFeatures.role_hidden_sections?.[role.toLowerCase()] ?? [];
  return Array.from(new Set([...base, ...roleSpecific]));
}

export function isSectionVisible(
  ctx: { isSuperAdmin: boolean; hiddenFeatures: HiddenFeatures },
  sectionKey: string,
  role?: string
): boolean {
  if (ctx.isSuperAdmin) return true;
  if (role) {
    return !getHiddenSectionsForRole(ctx.hiddenFeatures, role, ctx.isSuperAdmin).includes(
      sectionKey
    );
  }
  return !ctx.hiddenFeatures.hidden_sections.includes(sectionKey);
}
