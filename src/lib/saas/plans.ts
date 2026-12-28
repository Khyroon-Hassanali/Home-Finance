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
}

export interface ComputedSubscription {
  raw: HouseholdSubscription | null;
  plan: SubscriptionPlan;
  effectiveStatus: SubscriptionStatus;
  trialDaysLeft: number;
  trialProgressPct: number;
  isTrialExpired: boolean;
  isActiveAccess: boolean;
  isReadOnly: boolean;
}

export const TRIAL_DURATION_DAYS = 14;

export const FOUNDER_UNLIMITED_PLAN: SubscriptionPlan = {
  code: "founder_unlimited",
  name: "Founder Unlimited",
  tagline: "Lifetime unlimited access for the founder and invited members.",
  monthly_price_usd: 0,
  annual_price_usd: 0,
  monthly_price_tzs: 0,
  annual_price_tzs: 0,
  max_members: 999999,
  max_accounts: 999999,
  max_envelopes: 999999,
  max_households: 999999,
  features: {
    highlights: [
      "Unlimited household members",
      "Unlimited financial accounts & envelopes",
      "Unlimited households",
      "All Pro features, approvals & exports",
      "Lifetime access — never expires",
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
    name: "Solo Budget",
    tagline: "For individuals mastering physical cash envelopes and multi-currency accounts.",
    monthly_price_usd: 4.99,
    annual_price_usd: 49,
    monthly_price_tzs: 8000,
    annual_price_tzs: 80000,
    max_members: 1,
    max_accounts: 5,
    max_envelopes: 15,
    max_households: 1,
    features: {
      highlights: [
        "1 household member",
        "Up to 5 financial accounts",
        "Up to 15 envelopes & sinking funds",
        "Multi-currency + segregated crypto",
        "Daily cash reconciliation & audit log",
        "CSV exports & PWA mobile app",
      ],
    },
    is_popular: false,
    sort_order: 1,
    is_active: true,
  },
  {
    code: "household",
    name: "Household Pro",
    tagline: "Complete shared budgeting, cash custody missions, and dual-approval savings.",
    monthly_price_usd: 9.99,
    annual_price_usd: 99,
    monthly_price_tzs: 18000,
    annual_price_tzs: 180000,
    max_members: 5,
    max_accounts: 25,
    max_envelopes: 50,
    max_households: 2,
    features: {
      highlights: [
        "Up to 5 household members",
        "Up to 25 accounts & 50 envelopes",
        "Up to 2 households with quick switcher",
        "Cash custody & spending missions",
        "Wrong-envelope reimbursements",
        "Dual-approval shared savings",
        "CSV, Excel & PDF reports + push alerts",
      ],
    },
    is_popular: true,
    sort_order: 2,
    is_active: true,
  },
  {
    code: "family_plus",
    name: "Family & Diaspora Plus",
    tagline: "For extended families, cross-border households, and unlimited financial tracking.",
    monthly_price_usd: 19.99,
    annual_price_usd: 199,
    monthly_price_tzs: 35000,
    annual_price_tzs: 350000,
    max_members: 15,
    max_accounts: 999,
    max_envelopes: 999,
    max_households: 5,
    features: {
      highlights: [
        "Up to 15 household members",
        "Unlimited accounts & envelopes",
        "Up to 5 separate households",
        "All approvals, custody & FX workflows",
        "Priority support & onboarding help",
        "Full audit exports (CSV, Excel, PDF)",
        "Early access to receipt OCR & auto-FX",
      ],
    },
    is_popular: false,
    sort_order: 3,
    is_active: true,
  },
];

export function normalizePlanRow(row: Record<string, unknown>): SubscriptionPlan {
  return {
    code: String(row.code),
    name: String(row.name),
    tagline: String(row.tagline ?? ""),
    monthly_price_usd: Number(row.monthly_price_usd ?? 0),
    annual_price_usd: Number(row.annual_price_usd ?? 0),
    monthly_price_tzs: Number(row.monthly_price_tzs ?? 0),
    annual_price_tzs: Number(row.annual_price_tzs ?? 0),
    max_members: Number(row.max_members ?? 5),
    max_accounts: Number(row.max_accounts ?? 25),
    max_envelopes: Number(row.max_envelopes ?? 50),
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
    return `TSh ${Math.round(value).toLocaleString("en-US")}`;
  }
  const value = interval === "annual" ? plan.annual_price_usd : plan.monthly_price_usd;
  return `$${Number(value).toFixed(value % 1 === 0 ? 0 : 2)}`;
}

export function computeSubscriptionStatus(
  sub: HouseholdSubscription | null,
  plan: SubscriptionPlan | null,
  nowMs: number = Date.now()
): ComputedSubscription {
  const fallbackPlan: SubscriptionPlan =
    plan ??
    (sub?.plan_code === "founder_unlimited" ? FOUNDER_UNLIMITED_PLAN : undefined) ??
    DEFAULT_PLANS.find((p) => p.code === (sub?.plan_code ?? "household")) ??
    DEFAULT_PLANS[1]!;

  if (sub?.plan_code === "founder_unlimited" || isUnlimitedPlan(fallbackPlan)) {
    return {
      raw: sub,
      plan: fallbackPlan,
      effectiveStatus: "active",
      trialDaysLeft: 0,
      trialProgressPct: 0,
      isTrialExpired: false,
      isActiveAccess: true,
      isReadOnly: false,
    };
  }

  if (!sub) {
    return {
      raw: null,
      plan: fallbackPlan,
      effectiveStatus: "trialing",
      trialDaysLeft: TRIAL_DURATION_DAYS,
      trialProgressPct: 0,
      isTrialExpired: false,
      isActiveAccess: true,
      isReadOnly: false,
    };
  }

  const trialStartMs = new Date(sub.trial_starts_at).getTime();
  const trialEndMs = new Date(sub.trial_ends_at).getTime();
  const periodEndMs = sub.current_period_end ? new Date(sub.current_period_end).getTime() : null;

  const totalTrialMs = Math.max(trialEndMs - trialStartMs, 1000 * 60 * 60 * 24);
  const elapsedMs = Math.max(0, Math.min(totalTrialMs, nowMs - trialStartMs));
  const trialProgressPct = Math.round((elapsedMs / totalTrialMs) * 100);
  const rawDaysLeft = Math.ceil((trialEndMs - nowMs) / (1000 * 60 * 60 * 24));
  const trialDaysLeft = Math.max(0, rawDaysLeft);

  let effectiveStatus: SubscriptionStatus = sub.status;
  let isTrialExpired = false;

  if (sub.status === "trialing" && trialEndMs < nowMs) {
    effectiveStatus = "expired";
    isTrialExpired = true;
  } else if (sub.status === "canceled" && (periodEndMs ?? trialEndMs) < nowMs) {
    effectiveStatus = "expired";
  }

  const isActiveAccess =
    effectiveStatus === "active" ||
    effectiveStatus === "trialing" ||
    effectiveStatus === "past_due";

  const isReadOnly = effectiveStatus === "expired";

  return {
    raw: sub,
    plan: fallbackPlan,
    effectiveStatus,
    trialDaysLeft,
    trialProgressPct,
    isTrialExpired,
    isActiveAccess,
    isReadOnly,
  };
}
