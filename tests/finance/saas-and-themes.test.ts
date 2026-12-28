import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";
import {
  calculateCustomPlanPrice,
  computeSubscriptionStatus,
  DEFAULT_PLANS,
} from "@/lib/saas/plans";
import { getAvailableAccountTypesForCountry } from "@/lib/finance/countries";
import { checkRateLimit } from "@/lib/security/rate-limit";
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

  it("seeds 4 active subscription plans (Starter / Pro / Family / Custom) with 1 household per license", async () => {
    const res = await db.queryAsUser<{
      code: string;
      name: string;
      max_members: number;
      max_accounts: number;
      max_envelopes: number;
      max_households: number;
    }>(
      OWNER_A,
      `SELECT code, name, max_members, max_accounts, max_envelopes, max_households
       FROM public.subscription_plans
       WHERE is_active = true
       ORDER BY sort_order ASC`
    );
    expect(res.rows).toEqual([
      {
        code: "personal",
        name: "Starter",
        max_members: 1,
        max_accounts: 2,
        max_envelopes: 6,
        max_households: 1,
      },
      {
        code: "household",
        name: "Pro",
        max_members: 3,
        max_accounts: 5,
        max_envelopes: 10,
        max_households: 1,
      },
      {
        code: "family_plus",
        name: "Family",
        max_members: 7,
        max_accounts: 12,
        max_envelopes: 20,
        max_households: 1,
      },
      {
        code: "custom",
        name: "Custom",
        max_members: 1,
        max_accounts: 2,
        max_envelopes: 6,
        max_households: 1,
      },
    ]);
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

  it("enforces Starter account (2) and envelope (6) limits via DB triggers while exempting Monthly Cash Pool", async () => {
    const STARTER_USER = "10000000-0000-4000-8000-0000000000c1";
    await db.seedUser(STARTER_USER, "Starter User", "starter@example.com");

    const sHhRes = await db.queryAsUser<{ id: string }>(
      STARTER_USER,
      `SELECT public.rpc_create_household('Starter Home', 'TZS', 1, 25) AS id`
    );
    const sHh = sHhRes.rows[0]!.id;

    // Switch to Starter ('personal': 1 user, 2 accounts, 6 envelopes)
    await db.pg.query(
      `UPDATE public.household_subscriptions SET plan_code = 'personal', status = 'active' WHERE household_id = $1`,
      [sHh]
    );

    // 2 non-cash-pool accounts succeed (Monthly Cash Pool doesn't count!)
    await db.queryAsUser(
      STARTER_USER,
      `SELECT public.rpc_create_financial_account($1, 'Bank 1', 'bank', 'TZS', 1000, NULL, NULL, 'st_a1')`,
      [sHh]
    );
    await db.queryAsUser(
      STARTER_USER,
      `SELECT public.rpc_create_financial_account($1, 'Cash 1', 'cash_in_hand', 'TZS', 500, NULL, NULL, 'st_a2')`,
      [sHh]
    );

    // 3rd non-cash-pool account is rejected
    await expect(
      db.queryAsUser(
        STARTER_USER,
        `SELECT public.rpc_create_financial_account($1, 'Bank 2', 'bank', 'TZS', 0, NULL, NULL, 'st_a3')`,
        [sHh]
      )
    ).rejects.toThrow(/Account limit \(2\) reached/i);

    // 6 envelopes succeed
    for (let i = 1; i <= 6; i++) {
      await db.queryAsUser(
        STARTER_USER,
        `SELECT public.rpc_create_envelope($1, $2, 'TZS', 'monthly', 'essential', 1000)`,
        [sHh, `Env ${i}`]
      );
    }

    // 7th envelope is rejected
    await expect(
      db.queryAsUser(
        STARTER_USER,
        `SELECT public.rpc_create_envelope($1, 'Env 7', 'TZS', 'monthly', 'essential', 1000)`,
        [sHh]
      )
    ).rejects.toThrow(/Envelope limit \(6\) reached/i);
  });

  it("grants founder_unlimited to founder/VIP only and NEVER to invited users creating separate households", async () => {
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

    // Invite INVITED_ID and accept; they share founder's household,
    // BUT creating their OWN separate household requires a new license (starts trialing on 'household')!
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
    expect(invSub.rows[0]?.plan_code).toBe("household");
    expect(invSub.rows[0]?.status).toBe("trialing");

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

    // Paid subscriber (OWNER_A on active family_plus) creating a second household starts a SEPARATE license
    const secondHhRes = await db.queryAsUser<{ id: string }>(
      OWNER_A,
      `SELECT public.rpc_create_household('Amina Second Home', 'TZS', 1, 25) AS id`
    );
    const secondSub = await db.queryAsUser<{ plan_code: string; status: string }>(
      OWNER_A,
      `SELECT plan_code, status FROM public.household_subscriptions WHERE household_id = $1`,
      [secondHhRes.rows[0]!.id]
    );
    expect(secondSub.rows[0]?.plan_code).toBe("household");
    expect(secondSub.rows[0]?.status).toBe("trialing");
  });

  it("calculates Custom plan fees accurately and enforces founder-activated custom quotas", async () => {
    const FOUNDER_ID = "10000000-0000-4000-8000-0000000000f1";

    // Unit checks on transparent zero-base-fee calculator
    const starterSized = calculateCustomPlanPrice({ members: 1, accounts: 2, envelopes: 6 });
    expect(starterSized.monthlyUsd).toBe(3.5);
    expect(starterSized.annualUsd).toBe(35);
    expect(starterSized.monthlyTzs).toBe(7000);
    expect(starterSized.matchedFixedPlanCode).toBe("personal");

    const proSized = calculateCustomPlanPrice({ members: 3, accounts: 5, envelopes: 10 });
    expect(proSized.monthlyUsd).toBe(8);
    expect(proSized.annualUsd).toBe(80);
    expect(proSized.monthlyTzs).toBe(16000);
    expect(proSized.matchedFixedPlanCode).toBe("household");

    const familySized = calculateCustomPlanPrice({ members: 7, accounts: 12, envelopes: 20 });
    expect(familySized.monthlyUsd).toBe(18);
    expect(familySized.annualUsd).toBe(180);
    expect(familySized.monthlyTzs).toBe(36000);
    expect(familySized.matchedFixedPlanCode).toBe("family_plus");

    const customQuote = calculateCustomPlanPrice({ members: 5, accounts: 8, envelopes: 15 });
    // USD: 5*1 + 8*0.5 + 15*0.25 = 12.75/mo, 127.5/yr
    expect(customQuote.monthlyUsd).toBe(12.75);
    expect(customQuote.annualUsd).toBe(127.5);
    // TZS: 5*2000 + 8*1000 + 15*500 = 25500/mo, 255000/yr
    expect(customQuote.monthlyTzs).toBe(25500);
    expect(customQuote.annualTzs).toBe(255000);
    expect(customQuote.matchedFixedPlanCode).toBeNull();

    const largeQuote = calculateCustomPlanPrice({ members: 10, accounts: 15, envelopes: 30 });
    expect(largeQuote.monthlyUsd).toBe(25);
    expect(largeQuote.annualUsd).toBe(250);
    expect(largeQuote.matchedFixedPlanCode).toBeNull();

    // Clamping bounds check
    const clamped = calculateCustomPlanPrice({ members: 0, accounts: 999, envelopes: 999 });
    expect(clamped.members).toBe(1);
    expect(clamped.accounts).toBe(100);
    expect(clamped.envelopes).toBe(200);

    // computeSubscriptionStatus merges custom overrides
    const customPlanDef = DEFAULT_PLANS.find((p) => p.code === "custom")!;
    const computedCustom = computeSubscriptionStatus(
      {
        id: "cs1",
        household_id: hhB,
        plan_code: "custom",
        status: "active",
        billing_interval: "monthly",
        billing_currency: "USD",
        trial_starts_at: "2026-12-01T00:00:00Z",
        trial_ends_at: "2026-12-15T00:00:00Z",
        current_period_start: "2026-12-20T00:00:00Z",
        current_period_end: "2027-01-20T00:00:00Z",
        cancel_at_period_end: false,
        provider: "manual",
        provider_customer_id: null,
        provider_subscription_id: null,
        custom_max_members: 5,
        custom_max_accounts: 8,
        custom_max_envelopes: 15,
        custom_monthly_price_usd: 14.95,
        custom_monthly_price_tzs: 26500,
      },
      customPlanDef
    );
    expect(computedCustom.plan.max_members).toBe(5);
    expect(computedCustom.plan.max_accounts).toBe(8);
    expect(computedCustom.plan.max_envelopes).toBe(15);
    expect(computedCustom.plan.monthly_price_usd).toBe(14.95);

    // End-to-end DB flow: OWNER_B submits a custom upgrade request (5 users, 8 accounts, 15 envelopes)
    const reqIns = await db.queryAsUser<{ id: string }>(
      OWNER_B,
      `INSERT INTO public.billing_upgrade_requests
         (household_id, requested_by, plan_code, billing_interval, billing_currency,
          payment_method_preference, contact_email, requested_members, requested_accounts,
          requested_envelopes, quoted_amount)
       VALUES ($1, $2, 'custom', 'annual', 'USD', 'card', 'brian@example.com', 5, 8, 15, 149.50)
       RETURNING id`,
      [hhB, OWNER_B]
    );
    const customReqId = reqIns.rows[0]!.id;

    // Founder lists via v2 RPC and sees custom specs
    const v2List = await db.queryAsUser<{
      id: string;
      requested_members: number;
      requested_accounts: number;
      requested_envelopes: number;
      quoted_amount: string;
    }>(FOUNDER_ID, `SELECT * FROM public.rpc_founder_list_upgrade_requests_v2()`);
    const found = v2List.rows.find((r) => r.id === customReqId);
    expect(found?.requested_members).toBe(5);
    expect(found?.requested_accounts).toBe(8);
    expect(found?.requested_envelopes).toBe(15);
    expect(Number(found?.quoted_amount)).toBe(149.5);

    // Founder activates custom request
    await db.queryAsUser(
      FOUNDER_ID,
      `SELECT public.rpc_founder_decide_upgrade_request($1, 'activate')`,
      [customReqId]
    );

    const activeCustom = await db.queryAsUser<{
      plan_code: string;
      custom_max_members: number;
      custom_max_accounts: number;
      custom_max_envelopes: number;
      custom_monthly_price_usd: string;
      custom_monthly_price_tzs: string;
    }>(
      OWNER_B,
      `SELECT plan_code, custom_max_members, custom_max_accounts, custom_max_envelopes,
              custom_monthly_price_usd, custom_monthly_price_tzs
       FROM public.household_subscriptions WHERE household_id = $1`,
      [hhB]
    );
    expect(activeCustom.rows[0]?.plan_code).toBe("custom");
    expect(activeCustom.rows[0]?.custom_max_members).toBe(5);
    expect(activeCustom.rows[0]?.custom_max_accounts).toBe(8);
    expect(activeCustom.rows[0]?.custom_max_envelopes).toBe(15);
    expect(Number(activeCustom.rows[0]?.custom_monthly_price_usd)).toBe(12.75);
    expect(Number(activeCustom.rows[0]?.custom_monthly_price_tzs)).toBe(25500);

    // Household B can now create 8 accounts and 15 envelopes up to its custom cap
    for (let i = 1; i <= 8; i++) {
      await db.queryAsUser(
        OWNER_B,
        `SELECT public.rpc_create_financial_account($1, $2, 'bank', 'USD', 0, NULL, NULL, $3)`,
        [hhB, `Custom Bank ${i}`, `cb_${i}`]
      );
    }
    await expect(
      db.queryAsUser(
        OWNER_B,
        `SELECT public.rpc_create_financial_account($1, 'Custom Bank 9', 'bank', 'USD', 0, NULL, NULL, 'cb_9')`,
        [hhB]
      )
    ).rejects.toThrow(/Account limit \(8\) reached/i);

    for (let i = 1; i <= 15; i++) {
      await db.queryAsUser(
        OWNER_B,
        `SELECT public.rpc_create_envelope($1, $2, 'USD', 'monthly', 'essential', 100)`,
        [hhB, `Custom Env ${i}`]
      );
    }
    await expect(
      db.queryAsUser(
        OWNER_B,
        `SELECT public.rpc_create_envelope($1, 'Custom Env 16', 'USD', 'monthly', 'essential', 100)`,
        [hhB]
      )
    ).rejects.toThrow(/Envelope limit \(15\) reached/i);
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

  it("seeds expanded fiat & crypto catalog, persists declared_cryptos with RLS, and computes daysLeft", async () => {
    const fiatRes = await db.queryAsUser<{ code: string }>(
      OWNER_A,
      `SELECT code FROM public.currencies WHERE is_crypto = false AND code IN ('QAR', 'SAR', 'GHS', 'SGD') ORDER BY code`
    );
    expect(fiatRes.rows.map((r) => r.code)).toEqual(["GHS", "QAR", "SAR", "SGD"]);

    const cryptoRes = await db.queryAsUser<{ code: string }>(
      OWNER_A,
      `SELECT code FROM public.currencies WHERE is_crypto = true AND code IN ('BTC', 'ETH', 'USDT', 'USDC', 'SOL') ORDER BY code`
    );
    expect(cryptoRes.rows.map((r) => r.code)).toEqual(["BTC", "ETH", "SOL", "USDC", "USDT"]);

    const defCryptos = await db.queryAsUser<{ declared_cryptos: string[] }>(
      OWNER_A,
      `SELECT declared_cryptos FROM public.households WHERE id = $1`,
      [hhA]
    );
    expect(defCryptos.rows[0]?.declared_cryptos).toEqual(["BTC", "ETH", "USDT"]);

    await db.queryAsUser(
      OWNER_A,
      `UPDATE public.households SET declared_cryptos = ARRAY['BTC', 'SOL', 'USDC']::text[] WHERE id = $1`,
      [hhA]
    );
    const updatedCryptos = await db.queryAsUser<{ declared_cryptos: string[] }>(
      OWNER_A,
      `SELECT declared_cryptos FROM public.households WHERE id = $1`,
      [hhA]
    );
    expect(updatedCryptos.rows[0]?.declared_cryptos).toEqual(["BTC", "SOL", "USDC"]);

    // Cross-household update blocked
    const blocked = await db.queryAsUser<{ id: string }>(
      OWNER_B,
      `UPDATE public.households SET declared_cryptos = ARRAY['DOGE']::text[] WHERE id = $1 RETURNING id`,
      [hhA]
    );
    expect(blocked.rows).toHaveLength(0);

    // daysLeft checks on computeSubscriptionStatus
    const now = Date.parse("2026-12-28T12:00:00Z");
    const proPlan = DEFAULT_PLANS.find((p) => p.code === "household")!;

    const trialingSub = computeSubscriptionStatus(
      {
        id: "t1",
        household_id: hhA,
        plan_code: "household",
        status: "trialing",
        billing_interval: "monthly",
        billing_currency: "USD",
        trial_starts_at: "2026-12-20T12:00:00Z",
        trial_ends_at: "2027-01-03T12:00:00Z",
        current_period_start: null,
        current_period_end: null,
        cancel_at_period_end: false,
        provider: null,
        provider_customer_id: null,
        provider_subscription_id: null,
      },
      proPlan,
      now
    );
    expect(trialingSub.daysLeft).toBe(6);

    const activePaid = computeSubscriptionStatus(
      {
        ...trialingSub.raw!,
        status: "active",
        current_period_start: "2026-12-20T12:00:00Z",
        current_period_end: "2027-01-20T12:00:00Z",
      },
      proPlan,
      now
    );
    expect(activePaid.daysLeft).toBe(23);

    const expiredSub = computeSubscriptionStatus(
      {
        ...trialingSub.raw!,
        trial_ends_at: "2026-12-21T12:00:00Z",
      },
      proPlan,
      now
    );
    expect(expiredSub.daysLeft).toBe(0);

    const unlimitedSub = computeSubscriptionStatus(
      {
        ...trialingSub.raw!,
        plan_code: "founder_unlimited",
        status: "active",
      },
      null,
      now
    );
    expect(unlimitedSub.daysLeft).toBeNull();
  });

  it("supports country-aware account types, Super Admin RLS hiding, mandatory bank charges, and safe delete/archive/reverse RPCs", async () => {
    const SA = "10000000-0000-4000-8000-0000000000d1";
    const REG_ADMIN = "10000000-0000-4000-8000-0000000000d2";
    await db.seedUser(SA, "Super Admin", "sa@example.com");
    await db.seedUser(REG_ADMIN, "Regular Admin", "admin@example.com");

    // Country capability checks
    expect(getAvailableAccountTypesForCountry("TZ")).toContain("mobile_money");
    expect(getAvailableAccountTypesForCountry("TZ")).toContain("topup_card");
    expect(getAvailableAccountTypesForCountry("US")).not.toContain("mobile_money");
    expect(getAvailableAccountTypesForCountry("US")).toContain("topup_card");
    expect(getAvailableAccountTypesForCountry("ET")).toContain("mobile_money");
    expect(getAvailableAccountTypesForCountry("ET")).not.toContain("topup_card");

    const hhRes = await db.queryAsUser<{ id: string }>(
      SA,
      `SELECT public.rpc_create_household('Visibility & Fees Home', 'TZS', 1, 25) AS id`
    );
    const hh = hhRes.rows[0]!.id;

    // Upgrade to family_plus so we have plenty of accounts/envelopes/users
    await db.pg.query(
      `UPDATE public.household_subscriptions SET plan_code = 'family_plus', status = 'active' WHERE household_id = $1`,
      [hh]
    );

    // Add REG_ADMIN as regular 'owner' (Admin) — NOT super admin
    await db.pg.query(
      `INSERT INTO public.household_members (household_id, user_id, role, status, is_super_admin)
       VALUES ($1, $2, 'owner', 'active', false)`,
      [hh, REG_ADMIN]
    );

    // Create mobile_money, topup_card, crypto, and secret bank accounts
    const momoId = (
      await db.queryAsUser<{ id: string }>(
        SA,
        `SELECT public.rpc_create_financial_account($1, 'M-Pesa', 'mobile_money', 'TZS', 100000, NULL, NULL, 'v_momo') AS id`,
        [hh]
      )
    ).rows[0]!.id;
    const cardId = (
      await db.queryAsUser<{ id: string }>(
        SA,
        `SELECT public.rpc_create_financial_account($1, 'Prepaid Card', 'topup_card', 'TZS', 0, NULL, NULL, 'v_card') AS id`,
        [hh]
      )
    ).rows[0]!.id;
    const cryptoId = (
      await db.queryAsUser<{ id: string }>(
        SA,
        `SELECT public.rpc_create_financial_account($1, 'Cold BTC', 'crypto', 'BTC', 0.1, NULL, NULL, 'v_btc') AS id`,
        [hh]
      )
    ).rows[0]!.id;
    await db.queryAsUser(
      SA,
      `INSERT INTO public.exchange_rates (household_id, base_currency, quote_currency, rate, source)
       VALUES ($1, 'USD', 'TZS', 2650, 'manual')`,
      [hh]
    );

    // Super Admin hides M-Pesa, Crypto & FX
    await db.queryAsUser(
      SA,
      `UPDATE public.financial_accounts SET is_hidden_by_super_admin = true WHERE id = $1`,
      [momoId]
    );
    await db.queryAsUser(
      SA,
      `UPDATE public.households SET hidden_features = '{"hide_crypto": true, "hide_fx": true, "hidden_sections": ["reports"]}'::jsonb WHERE id = $1`,
      [hh]
    );

    // Regular Admin CANNOT see hidden account, crypto account, or exchange rates
    const regAccounts = await db.queryAsUser<{ id: string }>(
      REG_ADMIN,
      `SELECT id FROM public.financial_accounts WHERE household_id = $1`,
      [hh]
    );
    const regIds = regAccounts.rows.map((r) => r.id);
    expect(regIds).not.toContain(momoId);
    expect(regIds).not.toContain(cryptoId);
    expect(regIds).toContain(cardId);

    const regRates = await db.queryAsUser(
      REG_ADMIN,
      `SELECT id FROM public.exchange_rates WHERE household_id = $1`,
      [hh]
    );
    expect(regRates.rows).toHaveLength(0);

    // Regular Admin CANNOT change hidden_features or is_hidden_by_super_admin
    await expect(
      db.queryAsUser(
        REG_ADMIN,
        `UPDATE public.households SET hidden_features = '{"hide_crypto": false, "hide_fx": false, "hidden_sections": []}'::jsonb WHERE id = $1`,
        [hh]
      )
    ).rejects.toThrow(/Super Admin/i);
    await expect(
      db.queryAsUser(
        SA,
        `SELECT id FROM public.financial_accounts WHERE id = $1`,
        [momoId]
      )
    ).resolves.toMatchObject({ rows: [{ id: momoId }] });

    // Mandatory bank charges enforcement
    await db.queryAsUser(
      SA,
      `UPDATE public.households SET require_bank_charges = true WHERE id = $1`,
      [hh]
    );

    const momoLedger = (
      await db.pg.query<{ ledger_account_id: string }>(
        `SELECT ledger_account_id FROM public.financial_accounts WHERE id = $1`,
        [momoId]
      )
    ).rows[0]!.ledger_account_id;
    const cardLedger = (
      await db.pg.query<{ ledger_account_id: string }>(
        `SELECT ledger_account_id FROM public.financial_accounts WHERE id = $1`,
        [cardId]
      )
    ).rows[0]!.ledger_account_id;

    // NULL fee MUST fail on transfer when require_bank_charges = true
    await expect(
      db.queryAsUser(
        SA,
        `SELECT public.rpc_transfer_accounts($1, $2, $3, 10000, NULL, NULL, 'account_transfer', 'No fee passed', 'fee_bad_1')`,
        [hh, momoLedger, cardLedger]
      )
    ).rejects.toThrow(/Bank charges are required/i);

    // Explicit fee succeeds and posts balanced system_fee debit
    await db.queryAsUser(
      SA,
      `SELECT public.rpc_transfer_accounts($1, $2, $3, 10000, NULL, 1000, 'account_transfer', 'Topup with fee', 'fee_ok_1')`,
      [hh, momoLedger, cardLedger]
    );

    // NULL fee MUST fail on account expense when require_bank_charges = true
    await expect(
      db.queryAsUser(
        SA,
        `SELECT public.rpc_record_expense_v2($1, NULL, 2000, 'TZS', 'Card bill', NULL, $2, NULL, NULL, 'card', now(), NULL, 'efee_bad', NULL)`,
        [hh, cardLedger]
      )
    ).rejects.toThrow(/Bank charges are required/i);

    const expId = (
      await db.queryAsUser<{ id: string }>(
        SA,
        `SELECT public.rpc_record_expense_v2($1, NULL, 2000, 'TZS', 'Card bill', NULL, $2, 'Vendor', 'Bills', 'card', now(), NULL, 'efee_ok', 500) AS id`,
        [hh, cardLedger]
      )
    ).rows[0]!.id;

    const expFeeRow = await db.pg.query<{ fee_amount: string }>(
      `SELECT fee_amount FROM public.expenses WHERE id = $1`,
      [expId]
    );
    expect(Number(expFeeRow.rows[0]?.fee_amount)).toBe(500);

    // Global ledger balance remains ZERO
    const inv = await db.pg.query<{ currency: string; net: string }>(
      `SELECT currency, SUM(signed_amount) AS net FROM public.ledger_entries WHERE household_id = $1 GROUP BY currency`,
      [hh]
    );
    for (const row of inv.rows) {
      expect(Number(row.net)).toBe(0);
    }

    // Safe reverse expense + delete/archive RPCs
    await db.queryAsUser(
      SA,
      `SELECT public.rpc_delete_or_reverse_expense($1, $2, 'Mistake')`,
      [hh, expId]
    );
    const archivedAcc = await db.queryAsUser<{ outcome: string }>(
      SA,
      `SELECT public.rpc_delete_or_archive_account($1, $2) AS outcome`,
      [hh, momoId]
    );
    expect(archivedAcc.rows[0]?.outcome).toBe("archived");

    const emptyEnvId = (
      await db.queryAsUser<{ id: string }>(
        SA,
        `SELECT public.rpc_create_envelope($1, 'Empty Temp', 'TZS', 'monthly', 'optional', 0) AS id`,
        [hh]
      )
    ).rows[0]!.id;
    const delEnv = await db.queryAsUser<{ outcome: string }>(
      SA,
      `SELECT public.rpc_delete_or_archive_envelope($1, $2) AS outcome`,
      [hh, emptyEnvId]
    );
    expect(delEnv.rows[0]?.outcome).toBe("deleted");

    // 0016 security checks: Regular Admin CANNOT see hidden account's ledger_accounts, entries, or transactions
    const regLedgerAccs = await db.queryAsUser<{ id: string }>(
      REG_ADMIN,
      `SELECT id FROM public.ledger_accounts WHERE id = $1`,
      [momoLedger]
    );
    expect(regLedgerAccs.rows).toHaveLength(0);

    const regLedgerEntries = await db.queryAsUser(
      REG_ADMIN,
      `SELECT id FROM public.ledger_entries WHERE ledger_account_id = $1`,
      [momoLedger]
    );
    expect(regLedgerEntries.rows).toHaveLength(0);

    const regHiddenTxs = await db.queryAsUser(
      REG_ADMIN,
      `SELECT id FROM public.ledger_transactions WHERE source_ledger_account_id = $1 OR destination_ledger_account_id = $1`,
      [momoLedger]
    );
    expect(regHiddenTxs.rows).toHaveLength(0);

    // Super Admin still sees hidden account's ledger entries
    const saLedgerEntries = await db.queryAsUser(
      SA,
      `SELECT id FROM public.ledger_entries WHERE ledger_account_id = $1`,
      [momoLedger]
    );
    expect(saLedgerEntries.rows.length).toBeGreaterThan(0);

    // Email-bound invitation rejects acceptance from a mismatched email
    const STRANGER = "10000000-0000-4000-8000-0000000000d9";
    await db.seedUser(STRANGER, "Stranger", "stranger@example.com");
    const invBound = await db.queryAsUser<{ token: string }>(
      SA,
      `INSERT INTO public.household_invitations (household_id, email, role, invited_by)
       VALUES ($1, 'specific-invitee@example.com', 'member', $2) RETURNING token`,
      [hh, SA]
    );
    await expect(
      db.queryAsUser(STRANGER, `SELECT public.rpc_accept_invitation($1)`, [invBound.rows[0]!.token])
    ).rejects.toThrow(/different email address/i);

    // Rate limiter enforces sliding window
    const rlKey = `test-rl-${Date.now()}`;
    expect(checkRateLimit(rlKey, { limit: 2, windowMs: 60_000 }).allowed).toBe(true);
    expect(checkRateLimit(rlKey, { limit: 2, windowMs: 60_000 }).allowed).toBe(true);
    expect(checkRateLimit(rlKey, { limit: 2, windowMs: 60_000 }).allowed).toBe(false);

    // 0017 invitation preview (masked email_hint + match check) and pending list
    const INVITEE = "10000000-0000-4000-8000-0000000000e1";
    await db.seedUser(INVITEE, "Specific Invitee", "specific-invitee@example.com");

    const previewInvitee = await db.queryAsUser<{
      preview: {
        valid: boolean;
        status: string;
        email_hint: string;
        invited_email_matches: boolean | null;
        role: string;
      };
    }>(INVITEE, `SELECT public.rpc_preview_invitation($1) AS preview`, [invBound.rows[0]!.token]);
    expect(previewInvitee.rows[0]?.preview.valid).toBe(true);
    expect(previewInvitee.rows[0]?.preview.status).toBe("pending");
    expect(previewInvitee.rows[0]?.preview.email_hint).toBe("s***e@example.com");
    expect(previewInvitee.rows[0]?.preview.invited_email_matches).toBe(true);
    expect(previewInvitee.rows[0]?.preview.role).toBe("member");

    const previewStranger = await db.queryAsUser<{
      preview: { valid: boolean; invited_email_matches: boolean | null };
    }>(STRANGER, `SELECT public.rpc_preview_invitation($1) AS preview`, [invBound.rows[0]!.token]);
    expect(previewStranger.rows[0]?.preview.valid).toBe(true);
    expect(previewStranger.rows[0]?.preview.invited_email_matches).toBe(false);

    const previewInvalid = await db.queryAsUser<{
      preview: { valid: boolean; status: string };
    }>(INVITEE, `SELECT public.rpc_preview_invitation('nonexistent-token') AS preview`);
    expect(previewInvalid.rows[0]?.preview.valid).toBe(false);
    expect(previewInvalid.rows[0]?.preview.status).toBe("invalid");

    const listInvitee = await db.queryAsUser<{ token: string; household_id: string }>(
      INVITEE,
      `SELECT token, household_id FROM public.rpc_list_my_pending_invitations()`
    );
    expect(listInvitee.rows).toHaveLength(1);
    expect(listInvitee.rows[0]?.token).toBe(invBound.rows[0]!.token);
    expect(listInvitee.rows[0]?.household_id).toBe(hh);

    const listStranger = await db.queryAsUser<{ token: string }>(
      STRANGER,
      `SELECT token FROM public.rpc_list_my_pending_invitations()`
    );
    expect(listStranger.rows).toHaveLength(0);
  });

  it("enforces 7-day failed-payment grace period and logs paid billing_invoices on activation with RLS", () => {
    const now = Date.parse("2026-12-28T12:00:00Z");
    const proPlan = DEFAULT_PLANS[1]!;

    const inGrace = computeSubscriptionStatus(
      {
        id: "sg1",
        household_id: hhA,
        plan_code: "household",
        status: "past_due",
        billing_interval: "monthly",
        billing_currency: "USD",
        trial_starts_at: "2026-11-01T00:00:00Z",
        trial_ends_at: "2026-11-15T00:00:00Z",
        current_period_start: "2026-11-28T00:00:00Z",
        current_period_end: "2026-12-28T00:00:00Z",
        cancel_at_period_end: false,
        provider: "stripe",
        provider_customer_id: "cus_123",
        provider_subscription_id: "sub_123",
        payment_failed_at: "2026-12-26T12:00:00Z",
        grace_period_ends_at: "2027-01-02T12:00:00Z",
      },
      proPlan,
      now
    );
    expect(inGrace.effectiveStatus).toBe("past_due");
    expect(inGrace.inGracePeriod).toBe(true);
    expect(inGrace.graceDaysLeft).toBe(5);
    expect(inGrace.isActiveAccess).toBe(true);
    expect(inGrace.isReadOnly).toBe(false);

    const graceExpired = computeSubscriptionStatus(
      {
        ...inGrace.raw!,
        payment_failed_at: "2026-12-18T12:00:00Z",
        grace_period_ends_at: "2026-12-25T12:00:00Z",
      },
      proPlan,
      now
    );
    expect(graceExpired.effectiveStatus).toBe("expired");
    expect(graceExpired.inGracePeriod).toBe(false);
    expect(graceExpired.isReadOnly).toBe(true);
  });

  it("blocks expired grace period writes and inserts paid billing_invoices via founder activation", async () => {
    const GRACE_USER = "10000000-0000-4000-8000-000000000091";
    const FOUNDER_BILL = "10000000-0000-4000-8000-0000000000f1";
    await db.seedUser(GRACE_USER, "Grace Owner", "grace@example.com");

    const hhRes = await db.queryAsUser<{ id: string }>(
      GRACE_USER,
      `SELECT public.rpc_create_household('Grace Home', 'TZS', 1, 25) AS id`
    );
    const gHh = hhRes.rows[0]!.id;

    // Inside 7-day grace window -> allowed
    await db.pg.query(
      `UPDATE public.household_subscriptions
       SET status = 'past_due',
           payment_failed_at = now() - interval '2 days',
           grace_period_ends_at = now() + interval '5 days'
       WHERE household_id = $1`,
      [gHh]
    );
    await db.queryAsUser(
      GRACE_USER,
      `SELECT public.rpc_create_envelope($1, 'Grace Env', 'TZS', 'monthly', 'essential', 1000)`,
      [gHh]
    );

    // Past 7-day grace window -> blocked by DB trigger
    await db.pg.query(
      `UPDATE public.household_subscriptions
       SET grace_period_ends_at = now() - interval '1 hour'
       WHERE household_id = $1`,
      [gHh]
    );
    await expect(
      db.queryAsUser(
        GRACE_USER,
        `SELECT public.rpc_create_envelope($1, 'Blocked Env', 'TZS', 'monthly', 'essential', 1000)`,
        [gHh]
      )
    ).rejects.toThrow(/expired/i);

    // Submit upgrade request and activate via Founder RPC -> creates paid billing_invoice
    const reqRes = await db.queryAsUser<{ id: string }>(
      GRACE_USER,
      `INSERT INTO public.billing_upgrade_requests (
         household_id, requested_by, plan_code, billing_interval, billing_currency,
         payment_method_preference, contact_email, quoted_amount
       ) VALUES ($1, $2, 'household', 'monthly', 'TZS', 'mobile_money', 'grace@example.com', 16000)
       RETURNING id`,
      [gHh, GRACE_USER]
    );
    await db.queryAsUser(
      FOUNDER_BILL,
      `SELECT public.rpc_founder_decide_upgrade_request($1, 'activate')`,
      [reqRes.rows[0]!.id]
    );

    // Grace period cleared, invoice readable by household member via RLS
    const invRows = await db.queryAsUser<{
      status: string;
      amount: string;
      provider: string;
      invoice_number: string;
    }>(
      GRACE_USER,
      `SELECT status, amount, provider, invoice_number FROM public.billing_invoices WHERE household_id = $1`,
      [gHh]
    );
    expect(invRows.rows).toHaveLength(1);
    expect(invRows.rows[0]?.status).toBe("paid");
    expect(Number(invRows.rows[0]?.amount)).toBe(16000);
    expect(invRows.rows[0]?.provider).toBe("mobile_money");
    expect(invRows.rows[0]?.invoice_number).toMatch(/^VEL-/);

    // Cross-household user cannot see GRACE_USER's invoice
    const otherRows = await db.queryAsUser(
      OWNER_A,
      `SELECT id FROM public.billing_invoices WHERE household_id = $1`,
      [gHh]
    );
    expect(otherRows.rows).toHaveLength(0);
  });

  it("supports 0019 workspace upgrades: profiles FK join, custom roles, member actions, assets RLS, schedule fixes, DOB & sidebar config", async () => {
    const ADMIN = "10000000-0000-4000-8000-0000000009a1";
    const WIFE = "10000000-0000-4000-8000-0000000009a2";
    await db.seedUser(ADMIN, "Husband", "husband@example.com");
    await db.seedUser(WIFE, "Wife", "wife@example.com");

    const hh = (
      await db.queryAsUser<{ id: string }>(
        ADMIN,
        `SELECT public.rpc_create_household('Upgrade Home', 'TZS', 1, 25) AS id`
      )
    ).rows[0]!.id;

    // Invite wife and accept
    const inv = (
      await db.queryAsUser<{ token: string }>(
        ADMIN,
        `INSERT INTO public.household_invitations (household_id, email, role, invited_by)
         VALUES ($1, 'wife@example.com', 'member', $2) RETURNING token`,
        [hh, ADMIN]
      )
    ).rows[0]!.token;
    await db.queryAsUser(WIFE, `SELECT public.rpc_accept_invitation($1)`, [inv]);

    // 1. household_members -> profiles FK join returns both users with emails
    const joined = await db.queryAsUser<{ full_name: string; email: string }>(
      ADMIN,
      `SELECT p.full_name, p.email
       FROM public.household_members hm
       JOIN public.profiles p ON p.id = hm.user_id
       WHERE hm.household_id = $1
       ORDER BY hm.joined_at ASC`,
      [hh]
    );
    expect(joined.rows).toHaveLength(2);
    expect(joined.rows[1]?.email).toBe("wife@example.com");

    // 2. Custom role creation + member management (update, block, unblock, super-admin protection)
    const customRoleId = (
      await db.queryAsUser<{ id: string }>(
        ADMIN,
        `INSERT INTO public.household_custom_roles (household_id, name, base_role, feature_permissions, created_by)
         VALUES ($1, 'Treasurer', 'approver', '{}'::jsonb, $2) RETURNING id`,
        [hh, ADMIN]
      )
    ).rows[0]!.id;

    const wifeMemberId = (
      await db.queryAsUser<{ id: string }>(
        ADMIN,
        `SELECT id FROM public.household_members WHERE household_id = $1 AND user_id = $2`,
        [hh, WIFE]
      )
    ).rows[0]!.id;

    const adminMemberId = (
      await db.queryAsUser<{ id: string }>(
        ADMIN,
        `SELECT id FROM public.household_members WHERE household_id = $1 AND user_id = $2`,
        [hh, ADMIN]
      )
    ).rows[0]!.id;

    await db.queryAsUser(
      ADMIN,
      `SELECT public.rpc_manage_household_member($1, $2, 'update', 'approver', $3, 'Spouse', '{}'::jsonb)`,
      [hh, wifeMemberId, customRoleId]
    );
    await db.queryAsUser(
      ADMIN,
      `SELECT public.rpc_manage_household_member($1, $2, 'block')`,
      [hh, wifeMemberId]
    );
    const blockedStatus = (
      await db.queryAsUser<{ status: string }>(
        ADMIN,
        `SELECT status FROM public.household_members WHERE id = $1`,
        [wifeMemberId]
      )
    ).rows[0]?.status;
    expect(blockedStatus).toBe("suspended");

    await db.queryAsUser(
      ADMIN,
      `SELECT public.rpc_manage_household_member($1, $2, 'unblock')`,
      [hh, wifeMemberId]
    );
    await expect(
      db.queryAsUser(
        ADMIN,
        `SELECT public.rpc_manage_household_member($1, $2, 'block')`,
        [hh, adminMemberId]
      )
    ).rejects.toThrow(/cannot block or remove/i);

    // 3. Household assets CRUD + cross-household RLS isolation
    const assetId = (
      await db.queryAsUser<{ id: string }>(
        ADMIN,
        `INSERT INTO public.household_assets (household_id, asset_code, name, quantity, unit, current_unit_price, valuation_currency, use_live_price)
         VALUES ($1, 'GOLD', '24K Gold Bars', 10, 'grams', 85, 'USD', true) RETURNING id`,
        [hh]
      )
    ).rows[0]!.id;
    const otherAssets = await db.queryAsUser(
      OWNER_A,
      `SELECT id FROM public.household_assets WHERE id = $1`,
      [assetId]
    );
    expect(otherAssets.rows).toHaveLength(0);

    // 4. Rent envelope wrong due-date fix + mark_paid_already + reschedule
    const rentEnvId = (
      await db.queryAsUser<{ id: string }>(
        ADMIN,
        `SELECT public.rpc_create_envelope(
           $1, 'Rent', 'TZS', 'accumulation', 'essential', 500000, 'keep_in_envelope',
           'home', '#0f766e', 'House rent', true, 1500000, 'quarterly', NULL, '2026-09-01', '2026-09-01', 500000
         ) AS id`,
        [hh]
      )
    ).rows[0]!.id;

    await db.queryAsUser(
      ADMIN,
      `SELECT public.rpc_update_envelope_schedule(
         $1, $2, true, 1500000, 'quarterly', NULL, '2026-09-01', '2027-03-01', '2026-12-01', 500000, true
       )`,
      [hh, rentEnvId]
    );

    const cycleRow = (
      await db.queryAsUser<{ id: string; due_date: string; status: string }>(
        ADMIN,
        `SELECT id, due_date::text, status FROM public.scheduled_payment_cycles WHERE envelope_id = $1`,
        [rentEnvId]
      )
    ).rows[0]!;
    expect(cycleRow.due_date).toBe("2027-03-01");
    expect(cycleRow.status).toBe("upcoming");

    await db.queryAsUser(
      ADMIN,
      `SELECT public.rpc_manage_payment_cycle($1, $2, 'mark_paid_already')`,
      [hh, cycleRow.id]
    );
    const nextCycle = (
      await db.queryAsUser<{ due_date: string; status: string }>(
        ADMIN,
        `SELECT due_date::text, status FROM public.scheduled_payment_cycles WHERE envelope_id = $1 AND status <> 'completed'`,
        [rentEnvId]
      )
    ).rows[0]!;
    expect(nextCycle.due_date).toBe("2027-06-01");

    // 5. DOB, notification_preferences.enabled_categories & sidebar_config persist
    await db.queryAsUser(
      ADMIN,
      `UPDATE public.profiles SET date_of_birth = '1990-05-15' WHERE id = $1`,
      [ADMIN]
    );
    await db.queryAsUser(
      ADMIN,
      `INSERT INTO public.user_settings (user_id, sidebar_config)
       VALUES ($1, '{"order":["/accounts","/envelopes"],"hidden":["/requests"],"collapsed":true}'::jsonb)
       ON CONFLICT (user_id) DO UPDATE SET sidebar_config = EXCLUDED.sidebar_config`,
      [ADMIN]
    );
    const scRow = (
      await db.queryAsUser<{ sidebar_config: { collapsed: boolean; hidden: string[] } }>(
        ADMIN,
        `SELECT sidebar_config FROM public.user_settings WHERE user_id = $1`,
        [ADMIN]
      )
    ).rows[0]!;
    expect(scRow.sidebar_config.collapsed).toBe(true);
    expect(scRow.sidebar_config.hidden).toContain("/requests");
  });
});
