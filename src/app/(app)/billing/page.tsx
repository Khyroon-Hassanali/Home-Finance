import { redirect } from "next/navigation";
import { getActiveHouseholdContext } from "@/lib/auth/session";
import { canPerform } from "@/lib/auth/permissions";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { DEFAULT_PLANS, normalizePlanRow, type SubscriptionPlan } from "@/lib/saas/plans";
import { isPesapalConfigured } from "@/lib/billing/pesapal";
import { BillingClient } from "@/components/billing/billing-client";
import { ReferralAndBotPanel } from "@/components/billing/referral-and-bot-panel";

export default async function BillingPage() {
  const ctx = await getActiveHouseholdContext();
  if (!ctx) redirect("/onboarding");

  const supabase = await createServerSupabaseClient();
  const hid = ctx.household.id;

  const [
    plansRes,
    membersCountRes,
    accountsCountRes,
    envelopesCountRes,
    requestsRes,
    invoicesRes,
    vipRes,
    founderRequestsRes,
    referralRes,
    redeemedRes,
    botRes,
    acctListRes,
  ] = await Promise.all([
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
    supabase
      .from("referral_codes")
      .select("code, uses_count, reward_days")
      .eq("household_id", hid)
      .maybeSingle(),
    supabase
      .from("referral_redemptions")
      .select("id")
      .eq("referred_household_id", hid)
      .maybeSingle(),
    supabase
      .from("bot_integrations")
      .select("id, platform, label, default_account_id, is_active, last_used_at, created_at")
      .eq("household_id", hid)
      .eq("user_id", ctx.user.id)
      .order("created_at", { ascending: false }),
    supabase
      .from("financial_accounts")
      .select("id, name, currency")
      .eq("household_id", hid)
      .eq("is_archived", false)
      .neq("account_type", "crypto")
      .order("is_cash_pool", { ascending: false })
      .order("name", { ascending: true }),
  ]);

  const plans: SubscriptionPlan[] =
    plansRes.data && plansRes.data.length > 0
      ? plansRes.data.map((row) => normalizePlanRow(row as Record<string, unknown>))
      : DEFAULT_PLANS;

  const stripeConfigured = Boolean(process.env.STRIPE_SECRET_KEY);
  const pesapalConfigured = isPesapalConfigured();

  return (
    <div className="space-y-6">
      <BillingClient
        householdId={hid}
        householdName={ctx.household.name}
        baseCurrency={ctx.household.base_currency}
        canManageHousehold={canPerform(ctx.membership, "manage_household")}
        isFounder={ctx.isFounder}
        subscription={ctx.subscription}
        plans={plans}
        usage={{
          members: membersCountRes.count ?? 0,
          accounts: accountsCountRes.count ?? 0,
          envelopes: envelopesCountRes.count ?? 0,
        }}
        stripeConfigured={stripeConfigured}
        pesapalConfigured={pesapalConfigured}
        invoices={(invoicesRes.data ?? []).map((inv) => ({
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
        }))}
        upgradeRequests={(requestsRes.data ?? []).map((r) => ({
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
        }))}
        unlimitedAccounts={(vipRes.data ?? []).map((u) => ({
          email: u.email as string,
          is_founder: Boolean(u.is_founder),
          note: (u.note as string | null) ?? null,
          created_at: u.created_at as string,
        }))}
        founderUpgradeRequests={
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
            : []
        }
      />
      <ReferralAndBotPanel
        householdId={hid}
        householdName={ctx.household.name}
        initialReferralCode={(referralRes.data?.code as string | undefined) ?? null}
        usesCount={Number(referralRes.data?.uses_count ?? 0)}
        rewardDays={Number(referralRes.data?.reward_days ?? 30)}
        alreadyRedeemed={Boolean(redeemedRes.data?.id)}
        initialBotIntegrations={(botRes.data ?? []).map((b) => ({
          id: String(b.id),
          platform: b.platform === "whatsapp" ? "whatsapp" : "telegram",
          label: String(b.label),
          default_account_id: (b.default_account_id as string | null) ?? null,
          is_active: Boolean(b.is_active),
          last_used_at: (b.last_used_at as string | null) ?? null,
          created_at: String(b.created_at),
        }))}
        accounts={(acctListRes.data ?? []).map((a) => ({
          id: String(a.id),
          name: String(a.name),
          currency: String(a.currency),
        }))}
      />
    </div>
  );
}
