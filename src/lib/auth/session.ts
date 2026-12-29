import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createServerSupabaseClient, isServerSupabaseConfigured } from "@/lib/supabase/server";
import type { Household, HouseholdMembership } from "@/lib/finance/types";
import {
  normalizeHouseholdModules,
  type HouseholdModules,
} from "@/lib/household/modules";
import {
  normalizeHiddenFeatures,
  type HiddenFeatures,
} from "@/lib/household/visibility";
import {
  DEFAULT_DECLARED_ASSETS,
} from "@/lib/finance/assets";
import {
  normalizeRetentionPolicy,
  type DataRetentionPolicy,
} from "@/lib/household/retention";
import {
  computeSubscriptionStatus,
  DEFAULT_PLANS,
  normalizePlanRow,
  type ComputedSubscription,
  type HouseholdSubscription,
} from "@/lib/saas/plans";

export const ACTIVE_HOUSEHOLD_COOKIE = "hl_active_household";

export interface SidebarConfig {
  order: string[];
  hidden: string[];
  collapsed: boolean;
  dividers?: Record<string, string>;
}

export interface UserAppearanceSettings {
  theme: string;
  color_scheme: string;
  ui_radius: string;
  ui_density: string;
  sidebar_config?: SidebarConfig;
}

export interface HouseholdSummary {
  id: string;
  name: string;
  base_currency: string;
  role: HouseholdMembership["role"];
}

export interface AuthenticatedHouseholdContext {
  user: {
    id: string;
    email: string;
    fullName: string;
    avatarUrl?: string | null;
    dateOfBirth?: string | null;
  };
  membership: HouseholdMembership;
  household: Household;
  households: HouseholdSummary[];
  enabledModules: HouseholdModules;
  declaredCurrencies: string[];
  declaredCryptos: string[];
  declaredAssets: string[];
  isSuperAdmin: boolean;
  countryCode: string;
  requireBankCharges: boolean;
  dataRetentionPolicy: DataRetentionPolicy;
  hiddenFeatures: HiddenFeatures;
  subscription: ComputedSubscription;
  isFounder: boolean;
  userSettings: UserAppearanceSettings;
}

export async function getActiveHouseholdContext(): Promise<AuthenticatedHouseholdContext | null> {
  if (!isServerSupabaseConfigured()) {
    redirect("/login?setup=missing-env");
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const cookieStore = await cookies();
  const preferredHouseholdId = cookieStore.get(ACTIVE_HOUSEHOLD_COOKIE)?.value ?? null;

  const [profileRes, membershipsRes, settingsRes] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, email, avatar_url, date_of_birth")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("household_members")
      .select("id, household_id, user_id, role, is_super_admin, status, permissions, households (*)")
      .eq("user_id", user.id)
      .eq("status", "active")
      .order("joined_at", { ascending: true }),
    supabase
      .from("user_settings")
      .select("theme, color_scheme, ui_radius, ui_density, sidebar_config")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  const membershipRows = (membershipsRes.data ?? []).filter((row) => Boolean(row.households));
  if (membershipRows.length === 0) {
    return null;
  }

  const selectedRow =
    (preferredHouseholdId
      ? membershipRows.find((r) => r.household_id === preferredHouseholdId)
      : null) ?? membershipRows[0];

  if (!selectedRow) {
    return null;
  }

  const household = (
    Array.isArray(selectedRow.households)
      ? selectedRow.households[0]
      : selectedRow.households
  ) as Household;

  const households: HouseholdSummary[] = membershipRows.map((row) => {
    const h = (Array.isArray(row.households) ? row.households[0] : row.households) as Household;
    return {
      id: h.id,
      name: h.name,
      base_currency: h.base_currency,
      role: row.role as HouseholdMembership["role"],
    };
  });

  // Fetch subscription + plan catalog (gracefully falls back if migration 0008 hasn't been applied yet)
  let subscription: ComputedSubscription = computeSubscriptionStatus(null, DEFAULT_PLANS[1] ?? null);
  try {
    const { data: subRow } = await supabase
      .from("household_subscriptions")
      .select("*")
      .eq("household_id", household.id)
      .maybeSingle();

    if (subRow) {
      const { data: planRow } = await supabase
        .from("subscription_plans")
        .select("*")
        .eq("code", String(subRow.plan_code))
        .maybeSingle();

      subscription = computeSubscriptionStatus(
        subRow as HouseholdSubscription,
        planRow ? normalizePlanRow(planRow as Record<string, unknown>) : null
      );
    }
  } catch {
    subscription = computeSubscriptionStatus(null, DEFAULT_PLANS[1] ?? null);
  }

  const rawSidebar = (settingsRes.data?.sidebar_config ?? {}) as Partial<SidebarConfig>;
  const userSettings: UserAppearanceSettings = {
    theme: (settingsRes.data?.theme as string | undefined) ?? "system",
    color_scheme: (settingsRes.data?.color_scheme as string | undefined) ?? "emerald",
    ui_radius: (settingsRes.data?.ui_radius as string | undefined) ?? "default",
    ui_density: (settingsRes.data?.ui_density as string | undefined) ?? "comfortable",
    sidebar_config: {
      order: Array.isArray(rawSidebar.order) ? rawSidebar.order.map(String) : [],
      hidden: Array.isArray(rawSidebar.hidden) ? rawSidebar.hidden.map(String) : [],
      collapsed: Boolean(rawSidebar.collapsed),
    },
  };

  // Check whether current user is a Founder account (gracefully defaults to false before migration 0009)
  let isFounder = false;
  try {
    const { data: founderFlag } = await supabase.rpc("is_founder_account");
    isFounder = Boolean(founderFlag);
  } catch {
    isFounder = false;
  }

  const rawDeclared = Array.isArray(household.declared_currencies)
    ? household.declared_currencies.map((c) => String(c).toUpperCase())
    : [];
  const declaredCurrencies = Array.from(
    new Set([household.base_currency.toUpperCase(), ...rawDeclared])
  );
  const rawCryptos = Array.isArray(household.declared_cryptos)
    ? household.declared_cryptos.map((c) => String(c).toUpperCase())
    : ["BTC", "ETH", "USDT"];
  const declaredCryptos = Array.from(new Set(rawCryptos));
  const rawAssets = Array.isArray((household as Household & { declared_assets?: string[] }).declared_assets)
    ? ((household as Household & { declared_assets?: string[] }).declared_assets ?? []).map((c) =>
        String(c).toUpperCase()
      )
    : DEFAULT_DECLARED_ASSETS;
  const declaredAssets = Array.from(new Set(rawAssets));
  const isSuperAdmin =
    Boolean((selectedRow as { is_super_admin?: boolean }).is_super_admin) ||
    household.created_by === user.id;
  const countryCode = String(household.country_code ?? "TZ").toUpperCase();
  const requireBankCharges = Boolean(household.require_bank_charges);
  const dataRetentionPolicy = normalizeRetentionPolicy(household.data_retention_policy);
  const hiddenFeatures = normalizeHiddenFeatures(household.hidden_features);

  return {
    user: {
      id: user.id,
      email: user.email ?? profileRes.data?.email ?? "",
      fullName:
        profileRes.data?.full_name ??
        (user.user_metadata?.full_name as string | undefined) ??
        user.email?.split("@")[0] ??
        "Member",
      avatarUrl: (profileRes.data?.avatar_url as string | null | undefined) ?? null,
      dateOfBirth: (profileRes.data?.date_of_birth as string | null | undefined) ?? null,
    },
    membership: {
      id: selectedRow.id as string,
      household_id: selectedRow.household_id as string,
      user_id: selectedRow.user_id as string,
      role: selectedRow.role as HouseholdMembership["role"],
      is_super_admin: isSuperAdmin,
      status: selectedRow.status as HouseholdMembership["status"],
      permissions: (selectedRow.permissions ?? {}) as Record<string, boolean>,
      household,
    },
    household,
    households,
    enabledModules: normalizeHouseholdModules(household.enabled_modules),
    declaredCurrencies,
    declaredCryptos,
    declaredAssets,
    isSuperAdmin,
    countryCode,
    requireBankCharges,
    dataRetentionPolicy,
    hiddenFeatures,
    subscription,
    isFounder,
    userSettings,
  };
}
