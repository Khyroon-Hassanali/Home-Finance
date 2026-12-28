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
    name: "Starter",
    tagline:
      "Choose your budgeting style — cash envelopes, category budgets, or simple expense tracking.",
    monthly_price_usd: 3.99,
    annual_price_usd: 39,
    monthly_price_tzs: 7000,
    annual_price_tzs: 70000,
    max_members: 1,
    max_accounts: 6,
    max_envelopes: 20,
    max_households: 1,
    features: {
      highlights: [
        "1 member workspace",
        "Choose Cash Envelopes, Category Budgets, or both",
        "Up to 6 bank, cash & mobile accounts",
        "Up to 20 budgets or envelopes + sinking funds",
        "Personal savings goals & immutable ledger",
        "All 8 custom color themes, CSV exports & mobile PWA",
      ],
    },
    is_popular: false,
    sort_order: 1,
    is_active: true,
  },
  {
    code: "household",
    name: "Household Pro",
    tagline:
      "Shared household finance with modular budgets, cash custody, reimbursements, and dual approvals.",
    monthly_price_usd: 8.99,
    annual_price_usd: 89,
    monthly_price_tzs: 16000,
    annual_price_tzs: 160000,
    max_members: 6,
    max_accounts: 30,
    max_envelopes: 60,
    max_households: 2,
    features: {
      highlights: [
        "Up to 6 household members with custom roles",
        "All modular options: Envelopes, Budgets, or both",
        "Cash custody & spending missions + reimbursements",
        "Dual-approval shared savings & money requests",
        "Multi-currency FX rates + segregated crypto",
        "Daily cash reconciliation + CSV, Excel & PDF exports",
      ],
    },
    is_popular: true,
    sort_order: 2,
    is_active: true,
  },
  {
    code: "family_plus",
    name: "Family & Global Plus",
    tagline:
      "Unlimited modular finance for extended families, multi-home setups, and cross-border households.",
    monthly_price_usd: 17.99,
    annual_price_usd: 179,
    monthly_price_tzs: 32000,
    annual_price_tzs: 320000,
    max_members: 15,
    max_accounts: 999,
    max_envelopes: 999,
    max_households: 5,
    features: {
      highlights: [
        "Up to 15 household members",
        "Unlimited accounts, envelopes, budgets & savings",
        "Up to 5 separate households with quick switcher",
        "Full multi-currency diaspora & remittance workflows",
        "All custody, approvals, reconciliation & audit tools",
        "Priority onboarding & support + early feature access",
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
