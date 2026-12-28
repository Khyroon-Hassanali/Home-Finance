export type SubscriptionStatus = "trialing" | "active" | "past_due" | "canceled" | "expired";
export type BillingInterval = "monthly" | "annual";
export type BillingCurrency = "USD" | "TZS" | "EUR" | "GBP" | "KES";

export interface SubscriptionPlan {
  code: string;
  name: string;
  tagline: string;
  monthly_price_usd: number;
  annual_price_usd: number;
  monthly_price_tzs: number;
  annual_price_tzs: number;
  max_members: number;
  max_accounts: number;
  max_envelopes: number;
  max_households: number;
  features: {
    highlights?: string[];
  };
  is_popular: boolean;
  sort_order: number;
  is_active: boolean;
}

export interface HouseholdSubscription {
  id: string;
  household_id: string;
  plan_code: string;
  status: SubscriptionStatus;
  billing_interval: BillingInterval;
  billing_currency: BillingCurrency;
  trial_starts_at: string;
  trial_ends_at: string;
  current_period_start: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  provider: string | null;
  provider_customer_id: string | null;
  provider_subscription_id: string | null;
  payment_failed_at?: string | null;
  grace_period_ends_at?: string | null;
  custom_max_members?: number | null;
  custom_max_accounts?: number | null;
  custom_max_envelopes?: number | null;
  custom_monthly_price_usd?: number | null;
  custom_monthly_price_tzs?: number | null;
}

export interface ComputedSubscription {
  raw: HouseholdSubscription | null;
  plan: SubscriptionPlan;
  effectiveStatus: SubscriptionStatus;
  trialDaysLeft: number;
  daysLeft: number | null;
  trialProgressPct: number;
  isTrialExpired: boolean;
  isActiveAccess: boolean;
  isReadOnly: boolean;
  inGracePeriod: boolean;
  graceDaysLeft: number;
}

export interface CustomPlanSelection {
  members: number;
  accounts: number;
  envelopes: number;
}

export interface CustomPlanQuote {
  members: number;
  accounts: number;
  envelopes: number;
  baseUsd: number;
  membersUsd: number;
  accountsUsd: number;
  envelopesUsd: number;
  monthlyUsd: number;
  annualUsd: number;
  baseTzs: number;
  membersTzs: number;
  accountsTzs: number;
  envelopesTzs: number;
  monthlyTzs: number;
  annualTzs: number;
  matchedFixedPlanCode: "personal" | "household" | "family_plus" | null;
}

export const CUSTOM_PLAN_BOUNDS = {
  members: { min: 1, max: 50, default: 5 },
  accounts: { min: 1, max: 100, default: 8 },
  envelopes: { min: 1, max: 200, default: 15 },
} as const;

/**
 * Transparent zero-base-fee pricing aligned 1:1 with every fixed plan:
 *   USD: $1.00/user + $0.50/account + $0.25/envelope per month (annual = 10 × monthly)
 *   TZS: TSh 2,000/user + TSh 1,000/account + TSh 500/envelope per month (annual = 10 × monthly)
 */
export const CUSTOM_PLAN_RATES = {
  usd: { base: 0, perMember: 1.0, perAccount: 0.5, perEnvelope: 0.25 },
  tzs: { base: 0, perMember: 2000, perAccount: 1000, perEnvelope: 500 },
} as const;

export const TRIAL_DURATION_DAYS = 14;

export const FOUNDER_UNLIMITED_PLAN: SubscriptionPlan = {
  code: "founder_unlimited",
  name: "Founder Unlimited",
  tagline:
    "Lifetime unlimited access inside this household (invited members use it within this household only).",
  monthly_price_usd: 0,
  annual_price_usd: 0,
  monthly_price_tzs: 0,
  annual_price_tzs: 0,
  max_members: 999999,
  max_accounts: 999999,
  max_envelopes: 999999,
  max_households: 1,
  features: {
    highlights: [
      "Unlimited members inside this household",
      "Unlimited financial accounts & envelopes",
      "Invited members share access in this household only",
      "Separate households require their own subscription",
      "All Pro features, approvals & exports — never expires",
    ],
  },
  is_popular: false,
  sort_order: 99,
  is_active: false,
};

export function isUnlimitedPlan(plan: SubscriptionPlan): boolean {
  return plan.code === "founder_unlimited" || plan.max_members >= 999999;
}

export const DEFAULT_PLANS: SubscriptionPlan[] = [
  {
    code: "personal",
    name: "Starter",
    tagline:
      "Essential household budgeting for one person with clean envelopes or budgets.",
    monthly_price_usd: 3.5,
    annual_price_usd: 35,
    monthly_price_tzs: 7000,
    annual_price_tzs: 70000,
    max_members: 1,
    max_accounts: 2,
    max_envelopes: 6,
    max_households: 1,
    features: {
      highlights: [
        "1 user · 1 household per license",
        "Up to 2 financial accounts",
        "Up to 6 envelopes or category budgets",
        "Choose Cash Envelopes, Category Budgets, or both",
        "Private side income & multi-currency live FX",
        "All 9 Vellum themes, CSV exports & mobile PWA",
      ],
    },
    is_popular: false,
    sort_order: 1,
    is_active: true,
  },
  {
    code: "household",
    name: "Pro",
    tagline:
      "Shared household stewardship with cash custody, reimbursements, and dual approvals.",
    monthly_price_usd: 8,
    annual_price_usd: 80,
    monthly_price_tzs: 16000,
    annual_price_tzs: 160000,
    max_members: 3,
    max_accounts: 5,
    max_envelopes: 10,
    max_households: 1,
    features: {
      highlights: [
        "Up to 3 users · 1 household per license",
        "Up to 5 financial accounts",
        "Up to 10 envelopes or category budgets",
        "Cash custody, spending missions & reimbursements",
        "Dual-approval shared savings & money requests",
        "Daily cash reconciliation + CSV, Excel & PDF exports",
      ],
    },
    is_popular: true,
    sort_order: 2,
    is_active: true,
  },
  {
    code: "family_plus",
    name: "Family",
    tagline:
      "Expanded capacity for growing families and multi-currency homes under one roof.",
    monthly_price_usd: 18,
    annual_price_usd: 180,
    monthly_price_tzs: 36000,
    annual_price_tzs: 360000,
    max_members: 7,
    max_accounts: 12,
    max_envelopes: 20,
    max_households: 1,
    features: {
      highlights: [
        "Up to 7 users · 1 household per license",
        "Up to 12 financial accounts",
        "Up to 20 envelopes or category budgets",
        "Full multi-currency FX + segregated crypto tracking",
        "All approvals, custody, private side income & audit logs",
        "Priority onboarding & support + CSV, Excel & PDF exports",
      ],
    },
    is_popular: false,
    sort_order: 3,
    is_active: true,
  },
  {
    code: "custom",
    name: "Custom",
    tagline:
      "Build the exact plan you need — pay only for your users, accounts, and envelopes.",
    monthly_price_usd: 3.5,
    annual_price_usd: 35,
    monthly_price_tzs: 7000,
    annual_price_tzs: 70000,
    max_members: 1,
    max_accounts: 2,
    max_envelopes: 6,
    max_households: 1,
    features: {
      highlights: [
        "Choose 1 to 50 household users ($1/mo each)",
        "Choose 1 to 100 financial accounts ($0.50/mo each)",
        "Choose 1 to 200 envelopes/budgets ($0.25/mo each)",
        "Zero hidden base fee · 1 household per license",
        "Instant live fee calculation in USD or TZS",
        "Includes all Vellum modules, approvals & exports",
      ],
    },
    is_popular: false,
    sort_order: 4,
    is_active: true,
  },
];

function clampInt(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

function roundUsd(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateCustomPlanPrice(selection: CustomPlanSelection): CustomPlanQuote {
  const members = clampInt(
    selection.members,
    CUSTOM_PLAN_BOUNDS.members.min,
    CUSTOM_PLAN_BOUNDS.members.max
  );
  const accounts = clampInt(
    selection.accounts,
    CUSTOM_PLAN_BOUNDS.accounts.min,
    CUSTOM_PLAN_BOUNDS.accounts.max
  );
  const envelopes = clampInt(
    selection.envelopes,
    CUSTOM_PLAN_BOUNDS.envelopes.min,
    CUSTOM_PLAN_BOUNDS.envelopes.max
  );

  const baseUsd = CUSTOM_PLAN_RATES.usd.base;
  const membersUsd = roundUsd(members * CUSTOM_PLAN_RATES.usd.perMember);
  const accountsUsd = roundUsd(accounts * CUSTOM_PLAN_RATES.usd.perAccount);
  const envelopesUsd = roundUsd(envelopes * CUSTOM_PLAN_RATES.usd.perEnvelope);
  const monthlyUsd = roundUsd(baseUsd + membersUsd + accountsUsd + envelopesUsd);
  const annualUsd = roundUsd(monthlyUsd * 10);

  const baseTzs = CUSTOM_PLAN_RATES.tzs.base;
  const membersTzs = members * CUSTOM_PLAN_RATES.tzs.perMember;
  const accountsTzs = accounts * CUSTOM_PLAN_RATES.tzs.perAccount;
  const envelopesTzs = envelopes * CUSTOM_PLAN_RATES.tzs.perEnvelope;
  const monthlyTzs = baseTzs + membersTzs + accountsTzs + envelopesTzs;
  const annualTzs = monthlyTzs * 10;

  let matchedFixedPlanCode: "personal" | "household" | "family_plus" | null = null;
  if (members === 1 && accounts === 2 && envelopes === 6) {
    matchedFixedPlanCode = "personal";
  } else if (members === 3 && accounts === 5 && envelopes === 10) {
    matchedFixedPlanCode = "household";
  } else if (members === 7 && accounts === 12 && envelopes === 20) {
    matchedFixedPlanCode = "family_plus";
  }

  return {
    members,
    accounts,
    envelopes,
    baseUsd,
    membersUsd,
    accountsUsd,
    envelopesUsd,
    monthlyUsd,
    annualUsd,
    baseTzs,
    membersTzs,
    accountsTzs,
    envelopesTzs,
    monthlyTzs,
    annualTzs,
    matchedFixedPlanCode,
  };
}

export function formatMoneyAmount(value: number, currency: "USD" | "TZS"): string {
  if (currency === "TZS") {
    return `TSh ${Math.round(value).toLocaleString("en-US")}`;
  }
  return `$${Number(value).toFixed(value % 1 === 0 ? 0 : 2)}`;
}

export function normalizePlanRow(row: Record<string, unknown>): SubscriptionPlan {
  return {
    code: String(row.code),
    name: String(row.name),
    tagline: String(row.tagline ?? ""),
    monthly_price_usd: Number(row.monthly_price_usd ?? 0),
    annual_price_usd: Number(row.annual_price_usd ?? 0),
    monthly_price_tzs: Number(row.monthly_price_tzs ?? 0),
    annual_price_tzs: Number(row.annual_price_tzs ?? 0),
    max_members: Number(row.max_members ?? 3),
    max_accounts: Number(row.max_accounts ?? 5),
    max_envelopes: Number(row.max_envelopes ?? 10),
    max_households: Number(row.max_households ?? 1),
    features: (row.features ?? {}) as { highlights?: string[] },
    is_popular: Boolean(row.is_popular),
    sort_order: Number(row.sort_order ?? 0),
    is_active: row.is_active !== false,
  };
}

export function formatPlanPrice(
  plan: SubscriptionPlan,
  currency: "USD" | "TZS",
  interval: BillingInterval
): string {
  if (currency === "TZS") {
    const value = interval === "annual" ? plan.annual_price_tzs : plan.monthly_price_tzs;
    return formatMoneyAmount(value, "TZS");
  }
  const value = interval === "annual" ? plan.annual_price_usd : plan.monthly_price_usd;
  return formatMoneyAmount(value, "USD");
}

export function computeSubscriptionStatus(
  sub: HouseholdSubscription | null,
  plan: SubscriptionPlan | null,
  nowMs: number = Date.now()
): ComputedSubscription {
  const basePlan: SubscriptionPlan =
    plan ??
    (sub?.plan_code === "founder_unlimited" ? FOUNDER_UNLIMITED_PLAN : undefined) ??
    DEFAULT_PLANS.find((p) => p.code === (sub?.plan_code ?? "household")) ??
    DEFAULT_PLANS[1]!;

  const effectivePlan: SubscriptionPlan =
    sub &&
    (sub.custom_max_members != null ||
      sub.custom_max_accounts != null ||
      sub.custom_max_envelopes != null)
      ? {
          ...basePlan,
          max_members: sub.custom_max_members ?? basePlan.max_members,
          max_accounts: sub.custom_max_accounts ?? basePlan.max_accounts,
          max_envelopes: sub.custom_max_envelopes ?? basePlan.max_envelopes,
          monthly_price_usd:
            sub.custom_monthly_price_usd != null
              ? Number(sub.custom_monthly_price_usd)
              : basePlan.monthly_price_usd,
          annual_price_usd:
            sub.custom_monthly_price_usd != null
              ? roundUsd(Number(sub.custom_monthly_price_usd) * 10)
              : basePlan.annual_price_usd,
          monthly_price_tzs:
            sub.custom_monthly_price_tzs != null
              ? Number(sub.custom_monthly_price_tzs)
              : basePlan.monthly_price_tzs,
          annual_price_tzs:
            sub.custom_monthly_price_tzs != null
              ? Number(sub.custom_monthly_price_tzs) * 10
              : basePlan.annual_price_tzs,
        }
      : basePlan;

  if (sub?.plan_code === "founder_unlimited" || isUnlimitedPlan(effectivePlan)) {
    return {
      raw: sub,
      plan: effectivePlan,
      effectiveStatus: "active",
      trialDaysLeft: 0,
      daysLeft: null,
      trialProgressPct: 0,
      isTrialExpired: false,
      isActiveAccess: true,
      isReadOnly: false,
      inGracePeriod: false,
      graceDaysLeft: 0,
    };
  }

  if (!sub) {
    return {
      raw: null,
      plan: effectivePlan,
      effectiveStatus: "trialing",
      trialDaysLeft: TRIAL_DURATION_DAYS,
      daysLeft: TRIAL_DURATION_DAYS,
      trialProgressPct: 0,
      isTrialExpired: false,
      isActiveAccess: true,
      isReadOnly: false,
      inGracePeriod: false,
      graceDaysLeft: 0,
    };
  }

  const trialStartMs = new Date(sub.trial_starts_at).getTime();
  const trialEndMs = new Date(sub.trial_ends_at).getTime();
  const periodEndMs = sub.current_period_end ? new Date(sub.current_period_end).getTime() : null;
  const graceEndMs = sub.grace_period_ends_at ? new Date(sub.grace_period_ends_at).getTime() : null;

  const totalTrialMs = Math.max(trialEndMs - trialStartMs, 1000 * 60 * 60 * 24);
  const elapsedMs = Math.max(0, Math.min(totalTrialMs, nowMs - trialStartMs));
  const trialProgressPct = Math.round((elapsedMs / totalTrialMs) * 100);
  const rawDaysLeft = Math.ceil((trialEndMs - nowMs) / (1000 * 60 * 60 * 24));
  const trialDaysLeft = Math.max(0, rawDaysLeft);

  let effectiveStatus: SubscriptionStatus = sub.status;
  let isTrialExpired = false;
  let inGracePeriod = false;
  let graceDaysLeft = 0;

  if (sub.status === "trialing" && trialEndMs < nowMs) {
    effectiveStatus = "expired";
    isTrialExpired = true;
  } else if (sub.status === "canceled" && (periodEndMs ?? trialEndMs) < nowMs) {
    effectiveStatus = "expired";
  } else if (sub.status === "past_due") {
    if (graceEndMs != null && graceEndMs < nowMs) {
      effectiveStatus = "expired";
    } else {
      inGracePeriod = true;
      graceDaysLeft =
        graceEndMs != null
          ? Math.max(0, Math.ceil((graceEndMs - nowMs) / (1000 * 60 * 60 * 24)))
          : 7;
    }
  }

  const isActiveAccess =
    effectiveStatus === "active" ||
    effectiveStatus === "trialing" ||
    effectiveStatus === "past_due";

  const isReadOnly = effectiveStatus === "expired";

  let daysLeft: number | null = null;
  if (effectiveStatus === "trialing") {
    daysLeft = trialDaysLeft;
  } else if (inGracePeriod) {
    daysLeft = graceDaysLeft;
  } else if (effectiveStatus === "expired") {
    daysLeft = 0;
  } else if (periodEndMs != null) {
    daysLeft = Math.max(0, Math.ceil((periodEndMs - nowMs) / (1000 * 60 * 60 * 24)));
  }

  return {
    raw: sub,
    plan: effectivePlan,
    effectiveStatus,
    trialDaysLeft,
    daysLeft,
    trialProgressPct,
    isTrialExpired,
    isActiveAccess,
    isReadOnly,
    inGracePeriod,
    graceDaysLeft,
  };
}
