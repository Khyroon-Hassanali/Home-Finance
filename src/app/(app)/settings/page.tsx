import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { canPerform, type HouseholdRole } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { getLiveFxRates } from "@/lib/finance/live-fx";
import { DEFAULT_PLANS, normalizePlanRow, type SubscriptionPlan } from "@/lib/saas/plans";
import { isPesapalConfigured } from "@/lib/billing/pesapal";
import { isInviteEmailConfigured } from "@/lib/email/invitations";
import type { CustomRoleRecord } from "@/lib/auth/custom-roles";
import { SettingsClient } from "@/components/settings/settings-client";

export default async function SettingsPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [
    hhRes,
    membersRes,
    invRes,
    userSettingsRes,
    ratesRes,
    plansRes,
    membersCountRes,
    accountsCountRes,
    envelopesCountRes,
    requestsRes,
    invoicesRes,
    vipRes,
    founderRequestsRes,
    allAccountsRes,
    customRolesRes,
    notifPrefsRes,
    profilesFallbackRes,
  ] = await Promise.all([
    supabase
      .from("households")
      .select(
        "id, name, base_currency, country_code, require_bank_charges, data_retention_policy, hidden_features, budget_start_day, expected_salary_day, shared_savings_approvals, daily_reconciliation_time, enabled_modules, declared_currencies, declared_cryptos, declared_assets"
      )
      .eq("id", hid)
      .single(),
    supabase
      .from("household_members")
      .select("id, user_id, role, custom_role_id, display_label, is_super_admin, status, joined_at")
      .eq("household_id", hid)
      .order("joined_at", { ascending: true }),
    supabase
      .from("household_invitations")
      .select("id, email, role, token, expires_at, accepted_at")
      .eq("household_id", hid)
      .order("created_at", { ascending: false }),
    supabase
      .from("user_settings")
      .select("theme, color_scheme, ui_radius, ui_density")
      .eq("user_id", ctx.user.id)
      .maybeSingle(),
    supabase
      .from("exchange_rates")
      .select("base_currency, quote_currency, rate, effective_at")
      .eq("household_id", hid)
      .order("effective_at", { ascending: false }),
    supabase
      .from("subscription_plans")
      .select("*")
      .eq("is_active", true)
      .order("sort_order", { ascending: true }),
    supabase
      .from("household_members")
      .select("*", { count: "exact", head: true })
      .eq("household_id", hid)
      .eq("status", "active"),
    supabase
      .from("financial_accounts")
      .select("*", { count: "exact", head: true })
      .eq("household_id", hid)
      .eq("is_archived", false)
      .eq("is_cash_pool", false),
    supabase
      .from("envelopes")
      .select("*", { count: "exact", head: true })
      .eq("household_id", hid)
      .eq("status", "active"),
    supabase
      .from("billing_upgrade_requests")
      .select(
        "id, plan_code, billing_interval, billing_currency, payment_method_preference, status, notes, created_at, requested_members, requested_accounts, requested_envelopes, quoted_amount"
      )
      .eq("household_id", hid)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("billing_invoices")
      .select(
        "id, invoice_number, plan_code, billing_interval, currency, amount, provider, hosted_invoice_url, status, paid_at, created_at"
      )
      .eq("household_id", hid)
      .order("created_at", { ascending: false })
      .limit(20),
    ctx.isFounder
      ? supabase
          .from("unlimited_accounts")
          .select("email, is_founder, note, created_at")
          .order("is_founder", { ascending: false })
          .order("created_at", { ascending: true })
      : Promise.resolve({ data: [] }),
    ctx.isFounder
      ? supabase.rpc("rpc_founder_list_upgrade_requests_v2")
      : Promise.resolve({ data: [], error: null }),
    ctx.isSuperAdmin
      ? supabase
          .from("financial_accounts")
          .select("id, name, account_type, currency, is_hidden_by_super_admin")
          .eq("household_id", hid)
          .eq("is_archived", false)
          .order("name", { ascending: true })
      : Promise.resolve({ data: [] }),
    supabase
      .from("household_custom_roles")
      .select("id, household_id, name, description, base_role, feature_permissions")
      .eq("household_id", hid)
      .order("name", { ascending: true }),
    supabase
      .from("notification_preferences")
      .select(
        "in_app_enabled, push_enabled, email_enabled, daily_reconciliation_reminder, weekly_summary, enabled_categories"
      )
      .eq("household_id", hid)
      .eq("user_id", ctx.user.id)
      .maybeSingle(),
    supabase
      .from("profiles")
      .select("id, full_name, email, avatar_url"),
  ]);

  const liveFx = await getLiveFxRates(
    hhRes.data?.base_currency ?? ctx.household.base_currency,
    ratesRes.data ?? []
  );

  const profileMap = new Map(
    (profilesFallbackRes.data ?? []).map((p) => [
      String(p.id),
      {
        full_name: (p.full_name as string | null) ?? "Member",
        email: (p.email as string | null) ?? "",
        avatar_url: (p.avatar_url as string | null) ?? null,
      },
    ])
  );

  const members = (membersRes.data ?? []).map((m) => {
    const uid = String(m.user_id);
    const p = profileMap.get(uid);
    return {
      id: String(m.id),
      user_id: uid,
      full_name: p?.full_name || (uid === ctx.user.id ? ctx.user.fullName : "Member"),
      email: p?.email || (uid === ctx.user.id ? ctx.user.email : ""),
      avatar_url: p?.avatar_url ?? (uid === ctx.user.id ? ctx.user.avatarUrl ?? null : null),
      role: m.role as HouseholdRole,
      custom_role_id: (m.custom_role_id as string | null) ?? null,
      display_label: (m.display_label as string | null) ?? null,
      is_super_admin: Boolean(m.is_super_admin),
      status: String(m.status),
    };
  });

  const customRoles: CustomRoleRecord[] = (customRolesRes.data ?? []).map((r) => ({
    id: String(r.id),
    household_id: String(r.household_id),
    name: String(r.name),
    description: (r.description as string | null) ?? null,
    base_role: r.base_role as HouseholdRole,
    feature_permissions: (r.feature_permissions ?? {}) as CustomRoleRecord["feature_permissions"],
  }));

  const plans: SubscriptionPlan[] =
    plansRes.data && plansRes.data.length > 0
      ? plansRes.data.map((row) => normalizePlanRow(row as Record<string, unknown>))
      : DEFAULT_PLANS;

  const canManageHousehold = canPerform(ctx.membership, "manage_household");

  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-sm text-muted-foreground">Loading settings...</div>
      }
    >
      <SettingsClient
        household={{
          id: hhRes.data?.id ?? hid,
          name: hhRes.data?.name ?? ctx.household.name,
          base_currency: hhRes.data?.base_currency ?? ctx.household.base_currency,
          country_code: (hhRes.data?.country_code as string | undefined) ?? ctx.countryCode,
          require_bank_charges: Boolean(hhRes.data?.require_bank_charges ?? ctx.requireBankCharges),
          data_retention_policy: (hhRes.data?.data_retention_policy as string | undefined) ?? ctx.dataRetentionPolicy,
          hidden_features: ctx.hiddenFeatures,
          budget_start_day: Number(hhRes.data?.budget_start_day ?? 1),
          expected_salary_day: Number(hhRes.data?.expected_salary_day ?? 25),
          shared_savings_approvals: Number(hhRes.data?.shared_savings_approvals ?? 2),
          daily_reconciliation_time: (hhRes.data?.daily_reconciliation_time as string) ?? "20:00",
          enabled_modules: ctx.enabledModules,
          declared_currencies: ctx.declaredCurrencies,
          declared_cryptos: ctx.declaredCryptos,
          declared_assets: ctx.declaredAssets,
        }}
        isSuperAdmin={ctx.isSuperAdmin}
        superAdminAccounts={(allAccountsRes.data ?? []).map((a) => ({
          id: String(a.id),
          name: String(a.name),
          account_type: String(a.account_type),
          currency: String(a.currency),
          is_hidden_by_super_admin: Boolean(a.is_hidden_by_super_admin),
        }))}
        liveRatesToBase={liveFx.ratesToBase}
        currentUserId={ctx.user.id}
        userProfile={{
          fullName: ctx.user.fullName,
          email: ctx.user.email,
          avatarUrl: ctx.user.avatarUrl ?? null,
          dateOfBirth: ctx.user.dateOfBirth ?? null,
        }}
        notificationPrefs={{
          in_app_enabled: notifPrefsRes.data?.in_app_enabled ?? true,
          push_enabled: notifPrefsRes.data?.push_enabled ?? false,
          email_enabled: notifPrefsRes.data?.email_enabled ?? false,
          daily_reconciliation_reminder: notifPrefsRes.data?.daily_reconciliation_reminder ?? true,
          weekly_summary: notifPrefsRes.data?.weekly_summary ?? true,
          enabled_categories:
            (notifPrefsRes.data?.enabled_categories as Record<string, boolean> | null) ?? {},
        }}
        canManageHousehold={canManageHousehold}
        canManageMembers={canPerform(ctx.membership, "manage_members")}
        inviteEmailProvider={isInviteEmailConfigured().provider}
        appUrl={(process.env.NEXT_PUBLIC_APP_URL ?? "").replace(/\/+$/, "")}
        members={members}
        customRoles={customRoles}
        invitations={(invRes.data ?? []).map((i) => ({
          id: i.id as string,
          email: i.email as string,
          role: i.role as HouseholdRole,
          token: i.token as string,
          expires_at: i.expires_at as string,
          accepted_at: (i.accepted_at as string | null) ?? null,
        }))}
        initialAppearance={{
          theme: (userSettingsRes.data?.theme as string | undefined) ?? "system",
          color_scheme: (userSettingsRes.data?.color_scheme as string | undefined) ?? "vellum",
          ui_radius: (userSettingsRes.data?.ui_radius as string | undefined) ?? "default",
          ui_density: (userSettingsRes.data?.ui_density as string | undefined) ?? "comfortable",
        }}
        billingProps={{
          householdId: hid,
          householdName: hhRes.data?.name ?? ctx.household.name,
          baseCurrency: hhRes.data?.base_currency ?? ctx.household.base_currency,
          canManageHousehold,
          isFounder: ctx.isFounder,
          subscription: ctx.subscription,
          plans,
          usage: {
            members: membersCountRes.count ?? 0,
            accounts: accountsCountRes.count ?? 0,
            envelopes: envelopesCountRes.count ?? 0,
          },
          stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY),
          pesapalConfigured: isPesapalConfigured(),
          invoices: (invoicesRes.data ?? []).map((inv) => ({
            id: String(inv.id),
            invoice_number: String(inv.invoice_number),
            plan_code: String(inv.plan_code),
            billing_interval: String(inv.billing_interval),
            currency: String(inv.currency),
            amount: Number(inv.amount ?? 0),
            provider: String(inv.provider),
            hosted_invoice_url: (inv.hosted_invoice_url as string | null) ?? null,
            status: String(inv.status),
            paid_at: (inv.paid_at as string | null) ?? null,
            created_at: String(inv.created_at),
          })),
          upgradeRequests: (requestsRes.data ?? []).map((r) => ({
            id: r.id as string,
            plan_code: r.plan_code as string,
            billing_interval: r.billing_interval as string,
            billing_currency: r.billing_currency as string,
            payment_method_preference: r.payment_method_preference as string,
            status: r.status as string,
            notes: (r.notes as string | null) ?? null,
            created_at: r.created_at as string,
            requested_members: (r.requested_members as number | null) ?? null,
            requested_accounts: (r.requested_accounts as number | null) ?? null,
            requested_envelopes: (r.requested_envelopes as number | null) ?? null,
            quoted_amount: r.quoted_amount != null ? Number(r.quoted_amount) : null,
          })),
          unlimitedAccounts: (vipRes.data ?? []).map((u) => ({
            email: u.email as string,
            is_founder: Boolean(u.is_founder),
            note: (u.note as string | null) ?? null,
            created_at: u.created_at as string,
          })),
          founderUpgradeRequests:
            !founderRequestsRes.error && Array.isArray(founderRequestsRes.data)
              ? (founderRequestsRes.data as Array<Record<string, unknown>>).map((r) => ({
                  id: String(r.id),
                  household_id: String(r.household_id),
                  household_name: String(r.household_name),
                  plan_code: String(r.plan_code),
                  plan_name: String(r.plan_name),
                  billing_interval: String(r.billing_interval),
                  billing_currency: String(r.billing_currency),
                  payment_method_preference: String(r.payment_method_preference),
                  contact_email: String(r.contact_email),
                  notes: (r.notes as string | null) ?? null,
                  status: String(r.status),
                  created_at: String(r.created_at),
                  requested_members:
                    r.requested_members != null ? Number(r.requested_members) : null,
                  requested_accounts:
                    r.requested_accounts != null ? Number(r.requested_accounts) : null,
                  requested_envelopes:
                    r.requested_envelopes != null ? Number(r.requested_envelopes) : null,
                  quoted_amount: r.quoted_amount != null ? Number(r.quoted_amount) : null,
                }))
              : [],
        }}
      />
    </Suspense>
  );
}
