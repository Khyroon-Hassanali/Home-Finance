import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";
import { computeSubscriptionStatus, DEFAULT_PLANS } from "@/lib/saas/plans";
import { getBudgetSectionLabel, normalizeHouseholdModules } from "@/lib/household/modules";
import { formatBaseEquivalent } from "@/lib/finance/money";

const OWNER_A = "10000000-0000-4000-8000-0000000000a1";
const OWNER_B = "10000000-0000-4000-8000-0000000000b1";

describe("Commercial SaaS, 14-day Trial, Plan Limits & Theme Customization", () => {
  let db: TestDb;
  let hhA: string;
  let hhB: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.seedUser(OWNER_A, "Amina Owner", "amina@example.com");
    await db.seedUser(OWNER_B, "Brian Owner", "brian@example.com");

    const resA = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_create_household('Amina Household', 'TZS', 1, 25) AS id`
    );
    hhA = resA.rows[0]!.id;

    const resB = await db.queryAsUser<{ id: string }>(
      OWNER_B,
      `SELECT public.rpc_create_household('Brian Household', 'USD', 1, 25) AS id`
    );
    hhB = resB.rows[0]!.id;
  });

  afterAll(async () => {
    await db.close();
  });

  it("seeds 3 active subscription plans readable publicly", async () => {
    const res = await db.queryAsUser<{ code: string; max_members: number }>(
      OWNER_A,
      `SELECT code, max_members FROM public.subscription_plans ORDER BY sort_order ASC`
    );
    expect(res.rows.map((r) => r.code)).toEqual(["personal", "household", "family_plus"]);
    expect(res.rows[0]?.max_members).toBe(1);
    expect(res.rows[1]?.max_members).toBe(6);
    expect(res.rows[2]?.max_members).toBe(15);
  });

  it("automatically provisions a 14-day Household Pro trial on household creation", async () => {
    const res = await db.queryAsUser<{
      plan_code: string;
      status: string;
      billing_currency: string;
      days_diff: number;
    }>(
      OWNER_A,
      `SELECT plan_code, status, billing_currency,
              ROUND(EXTRACT(EPOCH FROM (trial_ends_at - trial_starts_at)) / 86400)::int AS days_diff
       FROM public.household_subscriptions
       WHERE household_id = $1`,
      [hhA]
    );
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]?.plan_code).toBe("household");
    expect(res.rows[0]?.status).toBe("trialing");
    expect(res.rows[0]?.billing_currency).toBe("TZS");
    expect(res.rows[0]?.days_diff).toBe(14);
  });

  it("enforces cross-household RLS isolation on subscriptions and upgrade requests", async () => {
    // Owner A inserts an upgrade request for household A
    await db.queryAsUser(
      OWNER_A,
      `INSERT INTO public.billing_upgrade_requests
         (household_id, requested_by, plan_code, billing_interval, billing_currency, payment_method_preference, contact_email)
       VALUES ($1, $2, 'family_plus', 'annual', 'TZS', 'mobile_money', 'amina@example.com')`,
      [hhA, OWNER_A]
    );

    // Owner B cannot see Household A's subscription or upgrade request
    const subB = await db.queryAsUser(
      OWNER_B,
      `SELECT * FROM public.household_subscriptions WHERE household_id = $1`,
      [hhA]
    );
    expect(subB.rows).toHaveLength(0);

    const reqB = await db.queryAsUser(
      OWNER_B,
      `SELECT * FROM public.billing_upgrade_requests WHERE household_id = $1`,
      [hhA]
    );
    expect(reqB.rows).toHaveLength(0);

    // Owner B sees only their own subscription
    const ownSubB = await db.queryAsUser<{ household_id: string }>(
      OWNER_B,
      `SELECT household_id FROM public.household_subscriptions`
    );
    expect(ownSubB.rows).toHaveLength(1);
    expect(ownSubB.rows[0]?.household_id).toBe(hhB);
  });

  it("prevents owners from tampering with their own subscription status or trial dates", async () => {
    const updateRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `UPDATE public.household_subscriptions SET status = 'active' WHERE household_id = $1 RETURNING id`,
      [hhA]
    );
    expect(updateRes.rows).toHaveLength(0);

    const deleteRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `DELETE FROM public.household_subscriptions WHERE household_id = $1 RETURNING id`,
      [hhA]
    );
    expect(deleteRes.rows).toHaveLength(0);

    const stillTrial = await db.queryAsUser<{ status: string }>(
      OWNER_A,
      `SELECT status FROM public.household_subscriptions WHERE household_id = $1`,
      [hhA]
    );
    expect(stillTrial.rows[0]?.status).toBe("trialing");
  });

  it("enforces plan member limits and blocks invites after trial expiry", async () => {
    // Switch Household A to 'personal' plan (max_members = 1) using privileged pg
    await db.pg.query(
      `UPDATE public.household_subscriptions SET plan_code = 'personal' WHERE household_id = $1`,
      [hhA]
    );

    await expect(
      db.queryAsUser(
        OWNER_A,
        `INSERT INTO public.household_invitations (household_id, email, role, invited_by)
         VALUES ($1, 'extra@example.com', 'member', $2)`,
        [hhA, OWNER_A]
      )
    ).rejects.toThrow(/Member limit/i);

    // Restore to 'household' plan and expire trial
    await db.pg.query(
      `UPDATE public.household_subscriptions
       SET plan_code = 'household', status = 'trialing', trial_ends_at = now() - interval '1 day'
       WHERE household_id = $1`,
      [hhA]
    );

    await expect(
      db.queryAsUser(
        OWNER_A,
        `INSERT INTO public.household_invitations (household_id, email, role, invited_by)
         VALUES ($1, 'after-trial@example.com', 'member', $2)`,
        [hhA, OWNER_A]
      )
    ).rejects.toThrow(/expired/i);

    // Restore active trial for cleanliness
    await db.pg.query(
      `UPDATE public.household_subscriptions
       SET trial_ends_at = now() + interval '14 days'
       WHERE household_id = $1`,
      [hhA]
    );
  });

  it("persists valid color schemes/radius/density and enforces CHECK constraints + RLS", async () => {
    await db.queryAsUser(
      OWNER_A,
      `INSERT INTO public.user_settings (user_id, theme, color_scheme, ui_radius, ui_density)
       VALUES ($1, 'dark', 'indigo', 'rounded', 'compact')
       ON CONFLICT (user_id) DO UPDATE SET
         theme = EXCLUDED.theme,
         color_scheme = EXCLUDED.color_scheme,
         ui_radius = EXCLUDED.ui_radius,
         ui_density = EXCLUDED.ui_density`,
      [OWNER_A]
    );

    const readA = await db.queryAsUser<{
      color_scheme: string;
      ui_radius: string;
      ui_density: string;
    }>(
      OWNER_A,
      `SELECT color_scheme, ui_radius, ui_density FROM public.user_settings WHERE user_id = $1`,
      [OWNER_A]
    );
    expect(readA.rows[0]).toEqual({
      color_scheme: "indigo",
      ui_radius: "rounded",
      ui_density: "compact",
    });

    // Owner B cannot read Owner A's appearance settings
    const readB = await db.queryAsUser(
      OWNER_B,
      `SELECT * FROM public.user_settings WHERE user_id = $1`,
      [OWNER_A]
    );
    expect(readB.rows).toHaveLength(0);

    // Invalid color_scheme rejected by CHECK constraint
    await expect(
      db.queryAsUser(
        OWNER_A,
        `UPDATE public.user_settings SET color_scheme = 'neon_invalid' WHERE user_id = $1`,
        [OWNER_A]
      )
    ).rejects.toThrow();
  });

  it("computes subscription status accurately for active, expiring, expired, and paid states", () => {
    const now = Date.parse("2026-12-28T12:00:00Z");
    const householdPlan = DEFAULT_PLANS[1]!;

    const freshTrial = computeSubscriptionStatus(
      {
        id: "s1",
        household_id: hhA,
        plan_code: "household",
        status: "trialing",
        billing_interval: "monthly",
        billing_currency: "USD",
        trial_starts_at: "2026-12-28T12:00:00Z",
        trial_ends_at: "2027-01-11T12:00:00Z",
        current_period_start: null,
        current_period_end: null,
        cancel_at_period_end: false,
        provider: null,
        provider_customer_id: null,
        provider_subscription_id: null,
      },
      householdPlan,
      now
    );
    expect(freshTrial.effectiveStatus).toBe("trialing");
    expect(freshTrial.trialDaysLeft).toBe(14);
    expect(freshTrial.isActiveAccess).toBe(true);
    expect(freshTrial.isReadOnly).toBe(false);

    const expiredTrial = computeSubscriptionStatus(
      {
        ...freshTrial.raw!,
        trial_starts_at: "2026-12-01T12:00:00Z",
        trial_ends_at: "2026-12-15T12:00:00Z",
      },
      householdPlan,
      now
    );
    expect(expiredTrial.effectiveStatus).toBe("expired");
    expect(expiredTrial.isTrialExpired).toBe(true);
    expect(expiredTrial.trialDaysLeft).toBe(0);
    expect(expiredTrial.isReadOnly).toBe(true);

    const activePaid = computeSubscriptionStatus(
      {
        ...freshTrial.raw!,
        status: "active",
        provider: "stripe",
        current_period_start: "2026-12-20T00:00:00Z",
        current_period_end: "2027-01-20T00:00:00Z",
      },
      householdPlan,
      now
    );
    expect(activePaid.effectiveStatus).toBe("active");
    expect(activePaid.isActiveAccess).toBe(true);
    expect(activePaid.isReadOnly).toBe(false);
  });

  it("grants lifetime founder_unlimited plan to founder, invited users, and VIP grants", async () => {
    const FOUNDER_ID = "10000000-0000-4000-8000-0000000000f1";
    const INVITED_ID = "10000000-0000-4000-8000-0000000000f2";
    const VIP_ID = "10000000-0000-4000-8000-0000000000f3";

    await db.seedUser(FOUNDER_ID, "Founder", "hassanali.s.kassam@gmail.com");
    await db.seedUser(INVITED_ID, "Invited Family", "invited@example.com");
    await db.seedUser(VIP_ID, "VIP Friend", "vip@example.com");

    // Founder household gets founder_unlimited automatically
    const fRes = await db.queryAsUser<{ id: string }>(
      FOUNDER_ID,
      `SELECT public.rpc_create_household('Founder Home', 'TZS', 1, 25) AS id`
    );
    const fHh = fRes.rows[0]!.id;

    const fSub = await db.queryAsUser<{
      plan_code: string;
      status: string;
      current_period_end: string | null;
    }>(
      FOUNDER_ID,
      `SELECT plan_code, status, current_period_end FROM public.household_subscriptions WHERE household_id = $1`,
      [fHh]
    );
    expect(fSub.rows[0]?.plan_code).toBe("founder_unlimited");
    expect(fSub.rows[0]?.status).toBe("active");
    expect(fSub.rows[0]?.current_period_end).toBeNull();

    // Hidden from public pricing query (is_active = true), yet readable by founder household
    const publicPlans = await db.queryAsUser<{ code: string }>(
      OWNER_A,
      `SELECT code FROM public.subscription_plans WHERE is_active = true ORDER BY sort_order`
    );
    expect(publicPlans.rows.map((r) => r.code)).not.toContain("founder_unlimited");

    const founderCanReadPlan = await db.queryAsUser<{ max_members: number }>(
      FOUNDER_ID,
      `SELECT max_members FROM public.subscription_plans WHERE code = 'founder_unlimited'`
    );
    expect(founderCanReadPlan.rows[0]?.max_members).toBe(999999);

    // Founder can invite > 5 members without hitting cap
    for (let i = 1; i <= 7; i++) {
      await db.queryAsUser(
        FOUNDER_ID,
        `INSERT INTO public.household_invitations (household_id, email, role, invited_by)
         VALUES ($1, $2, 'member', $3)`,
        [fHh, `guest${i}@example.com`, FOUNDER_ID]
      );
    }

    // Invite INVITED_ID and accept; their OWN new household also gets founder_unlimited
    const invRow = await db.queryAsUser<{ token: string }>(
      FOUNDER_ID,
      `INSERT INTO public.household_invitations (household_id, email, role, invited_by)
       VALUES ($1, 'invited@example.com', 'member', $2) RETURNING token`,
      [fHh, FOUNDER_ID]
    );
    await db.queryAsUser(
      INVITED_ID,
      `SELECT public.rpc_accept_invitation($1)`,
      [invRow.rows[0]!.token]
    );

    const invHhRes = await db.queryAsUser<{ id: string }>(
      INVITED_ID,
      `SELECT public.rpc_create_household('Invited Own Home', 'USD', 1, 25) AS id`
    );
    const invSub = await db.queryAsUser<{ plan_code: string; status: string }>(
      INVITED_ID,
      `SELECT plan_code, status FROM public.household_subscriptions WHERE household_id = $1`,
      [invHhRes.rows[0]!.id]
    );
    expect(invSub.rows[0]?.plan_code).toBe("founder_unlimited");
    expect(invSub.rows[0]?.status).toBe("active");

    // Non-founder cannot call rpc_manage_unlimited_account
    await expect(
      db.queryAsUser(
        OWNER_A,
        `SELECT public.rpc_manage_unlimited_account('vip@example.com', 'grant', 'hack')`
      )
    ).rejects.toThrow(/Unauthorized/i);

    // VIP creates household first (starts trialing), then founder grants unlimited -> upgrades instantly
    const vipHhRes = await db.queryAsUser<{ id: string }>(
      VIP_ID,
      `SELECT public.rpc_create_household('VIP Home', 'USD', 1, 25) AS id`
    );
    const vipHh = vipHhRes.rows[0]!.id;

    const beforeGrant = await db.queryAsUser<{ plan_code: string; status: string }>(
      VIP_ID,
      `SELECT plan_code, status FROM public.household_subscriptions WHERE household_id = $1`,
      [vipHh]
    );
    expect(beforeGrant.rows[0]?.status).toBe("trialing");

    await db.queryAsUser(
      FOUNDER_ID,
      `SELECT public.rpc_manage_unlimited_account('vip@example.com', 'grant', 'Close friend')`
    );

    const afterGrant = await db.queryAsUser<{ plan_code: string; status: string }>(
      VIP_ID,
      `SELECT plan_code, status FROM public.household_subscriptions WHERE household_id = $1`,
      [vipHh]
    );
    expect(afterGrant.rows[0]?.plan_code).toBe("founder_unlimited");
    expect(afterGrant.rows[0]?.status).toBe("active");

    // Founder revokes VIP -> reverts to trialing
    await db.queryAsUser(
      FOUNDER_ID,
      `SELECT public.rpc_manage_unlimited_account('vip@example.com', 'revoke', NULL)`
    );
    const afterRevoke = await db.queryAsUser<{ plan_code: string; status: string }>(
      VIP_ID,
      `SELECT plan_code, status FROM public.household_subscriptions WHERE household_id = $1`,
      [vipHh]
    );
    expect(afterRevoke.rows[0]?.plan_code).toBe("household");
    expect(afterRevoke.rows[0]?.status).toBe("trialing");

    // Cannot revoke primary founder account
    await expect(
      db.queryAsUser(
        FOUNDER_ID,
        `SELECT public.rpc_manage_unlimited_account('hassanali.s.kassam@gmail.com', 'revoke', NULL)`
      )
    ).rejects.toThrow(/Cannot revoke primary founder/i);
  });

  it("lets founder list and activate customer Mobile Money/manual upgrade requests", async () => {
    const FOUNDER_ID = "10000000-0000-4000-8000-0000000000f1";

    // Non-founder cannot list or activate upgrade requests
    await expect(
      db.queryAsUser(OWNER_A, `SELECT * FROM public.rpc_founder_list_upgrade_requests()`)
    ).rejects.toThrow(/Unauthorized/i);

    // Founder lists pending request submitted earlier by OWNER_A (family_plus, annual, TZS)
    const listRes = await db.queryAsUser<{
      id: string;
      household_id: string;
      plan_code: string;
      status: string;
    }>(FOUNDER_ID, `SELECT * FROM public.rpc_founder_list_upgrade_requests()`);
    const targetReq = listRes.rows.find((r) => r.household_id === hhA);
    expect(targetReq).toBeDefined();
    expect(targetReq?.status).toBe("pending");

    await expect(
      db.queryAsUser(
        OWNER_A,
        `SELECT public.rpc_founder_decide_upgrade_request($1, 'activate')`,
        [targetReq!.id]
      )
    ).rejects.toThrow(/Unauthorized/i);

    // Founder activates the customer's plan
    await db.queryAsUser(
      FOUNDER_ID,
      `SELECT public.rpc_founder_decide_upgrade_request($1, 'activate')`,
      [targetReq!.id]
    );

    const upgradedSub = await db.queryAsUser<{
      plan_code: string;
      status: string;
      billing_interval: string;
      has_end_date: boolean;
    }>(
      OWNER_A,
      `SELECT plan_code, status, billing_interval, (current_period_end IS NOT NULL) AS has_end_date
       FROM public.household_subscriptions WHERE household_id = $1`,
      [hhA]
    );
    expect(upgradedSub.rows[0]?.plan_code).toBe("family_plus");
    expect(upgradedSub.rows[0]?.status).toBe("active");
    expect(upgradedSub.rows[0]?.billing_interval).toBe("annual");
    expect(upgradedSub.rows[0]?.has_end_date).toBe(true);
  });

  it("supports customizable checkbox household modules with RLS isolation", async () => {
    const defRes = await db.queryAsUser<{ enabled_modules: Record<string, boolean> }>(
      OWNER_A,
      `SELECT enabled_modules FROM public.households WHERE id = $1`,
      [hhA]
    );
    expect(defRes.rows[0]?.enabled_modules.envelopes).toBe(true);
    expect(defRes.rows[0]?.enabled_modules.budgets).toBe(true);

    // Owner updates to digital budgets only
    const customMods = {
      envelopes: false,
      budgets: true,
      cash_custody: false,
      savings_approvals: true,
      money_requests: false,
      multi_currency: true,
      daily_reconciliation: false,
    };
    await db.queryAsUser(
      OWNER_A,
      `UPDATE public.households SET enabled_modules = $1::jsonb WHERE id = $2`,
      [JSON.stringify(customMods), hhA]
    );

    const updatedRes = await db.queryAsUser<{ enabled_modules: Record<string, boolean> }>(
      OWNER_A,
      `SELECT enabled_modules FROM public.households WHERE id = $1`,
      [hhA]
    );
    expect(updatedRes.rows[0]?.enabled_modules).toEqual(customMods);

    // Cross-household update blocked (0 rows affected)
    const leakRes = await db.queryAsUser<{ id: string }>(
      OWNER_B,
      `UPDATE public.households SET enabled_modules = '{}'::jsonb WHERE id = $1 RETURNING id`,
      [hhA]
    );
    expect(leakRes.rows).toHaveLength(0);

    // Unit helpers
    expect(getBudgetSectionLabel(normalizeHouseholdModules({ envelopes: true, budgets: true }))).toBe(
      "Envelopes & Budgets"
    );
    expect(getBudgetSectionLabel(normalizeHouseholdModules({ envelopes: true, budgets: false }))).toBe(
      "Envelopes"
    );
    expect(getBudgetSectionLabel(normalizeHouseholdModules({ envelopes: false, budgets: true }))).toBe(
      "Budgets"
    );
  });

  it("enforces RLS privacy on side_incomes, supports declared currencies, and formats live FX to 2 decimals", async () => {
    const PARTNER_A = "10000000-0000-4000-8000-0000000000a2";
    await db.seedUser(PARTNER_A, "Partner A", "partner-a@example.com");

    // Add PARTNER_A to household A
    await db.pg.query(
      `INSERT INTO public.household_members (household_id, user_id, role, status)
       VALUES ($1, $2, 'member', 'active') ON CONFLICT (household_id, user_id) DO NOTHING`,
      [hhA, PARTNER_A]
    );

    // OWNER_A adds a PRIVATE side income
    const privRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `INSERT INTO public.side_incomes (household_id, owner_user_id, source_name, amount, currency, frequency, is_shared_with_household)
       VALUES ($1, $2, 'Secret Advisory', 500, 'USD', 'monthly', false) RETURNING id`,
      [hhA, OWNER_A]
    );
    const privId = privRes.rows[0]!.id;

    // PARTNER_A in the SAME household CANNOT see the private side income
    const partnerSeePriv = await db.queryAsUser(
      PARTNER_A,
      `SELECT id FROM public.side_incomes WHERE id = $1`,
      [privId]
    );
    expect(partnerSeePriv.rows).toHaveLength(0);

    // PARTNER_A CANNOT update or delete OWNER_A's side income
    const partnerUpd = await db.queryAsUser(
      PARTNER_A,
      `UPDATE public.side_incomes SET is_shared_with_household = true WHERE id = $1 RETURNING id`,
      [privId]
    );
    expect(partnerUpd.rows).toHaveLength(0);

    // OWNER_A toggles sharing ON -> PARTNER_A can now view it, OWNER_B (other household) STILL cannot
    await db.queryAsUser(
      OWNER_A,
      `UPDATE public.side_incomes SET is_shared_with_household = true WHERE id = $1`,
      [privId]
    );

    const partnerSeeShared = await db.queryAsUser(
      PARTNER_A,
      `SELECT id FROM public.side_incomes WHERE id = $1`,
      [privId]
    );
    expect(partnerSeeShared.rows).toHaveLength(1);

    const otherHhSee = await db.queryAsUser(
      OWNER_B,
      `SELECT id FROM public.side_incomes WHERE id = $1`,
      [privId]
    );
    expect(otherHhSee.rows).toHaveLength(0);

    // Declare EUR on household A and post a direct EUR expense without pre-creating EUR account
    await db.queryAsUser(
      OWNER_A,
      `UPDATE public.households SET declared_currencies = ARRAY['TZS', 'USD', 'EUR']::text[] WHERE id = $1`,
      [hhA]
    );

    const expRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_record_expense($1, NULL, 75, 'EUR', 'Flight booking fee', NULL, NULL, 'Airline', 'Travel', 'card', now(), NULL, 'eur-auto-1') AS id`,
      [hhA]
    );
    expect(expRes.rows[0]?.id).toBeTruthy();

    const eurAcct = await db.queryAsUser<{ name: string; currency: string }>(
      OWNER_A,
      `SELECT name, currency FROM public.financial_accounts WHERE household_id = $1 AND currency = 'EUR'`,
      [hhA]
    );
    expect(eurAcct.rows).toHaveLength(1);
    expect(eurAcct.rows[0]?.name).toBe("Cash (EUR)");

    // formatBaseEquivalent always uses 2 decimals for both amount and rate
    const usdToTzs = formatBaseEquivalent(250, "USD", "TZS", 2650.5);
    expect(usdToTzs?.convertedLabel).toBe("TSh 662,625.00");
    expect(usdToTzs?.rateLabel).toBe("1 USD = 2,650.50 TZS");

    const tzsToUsd = formatBaseEquivalent(265000, "TZS", "USD", 1 / 2650);
    expect(tzsToUsd?.convertedLabel).toBe("$ 100.00");
    expect(tzsToUsd?.rateLabel).toBe("1 USD = 2,650.00 TZS");

    expect(formatBaseEquivalent(100, "TZS", "TZS", 1)).toBeNull();
  });
});
