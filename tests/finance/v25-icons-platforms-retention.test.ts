import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createTestDb, type TestDb } from "../helpers/pglite-db";
import {
  getVisibleCatalogIcons,
  getVisibleIconCategories,
} from "@/lib/icons/catalog";
import {
  getRetentionCutoffDate,
  normalizeRetentionPolicy,
} from "@/lib/household/retention";

const FOUNDER_ID = "60000000-0000-0000-0000-000000000001";
const REGULAR_ID = "60000000-0000-0000-0000-000000000002";

describe("Location-Aware Icons (Crypto, Faith, Local Banks, Mobile Money, Platforms)", () => {
  it("shows US banks & US mobile money (Zelle/Venmo/Cash App) and hides KE/TZ providers", () => {
    const icons = getVisibleCatalogIcons("US");
    const keys = new Set(icons.map((i) => i.key));
    expect(keys.has("bank_chase")).toBe(true);
    expect(keys.has("bank_bofa")).toBe(true);
    expect(keys.has("mm_zelle")).toBe(true);
    expect(keys.has("mm_venmo")).toBe(true);
    expect(keys.has("mm_cashapp")).toBe(true);
    expect(keys.has("bank_crdb")).toBe(false);
    expect(keys.has("bank_equity")).toBe(false);
    expect(keys.has("mm_mpesa")).toBe(false);
    expect(keys.has("mm_mixx")).toBe(false);
  });

  it("shows KE banks & KE mobile money and hides US/TZ-only providers", () => {
    const icons = getVisibleCatalogIcons("KE");
    const keys = new Set(icons.map((i) => i.key));
    expect(keys.has("bank_equity")).toBe(true);
    expect(keys.has("bank_kcb")).toBe(true);
    expect(keys.has("bank_coop_ke")).toBe(true);
    expect(keys.has("mm_mpesa")).toBe(true);
    expect(keys.has("mm_tkash")).toBe(true);
    expect(keys.has("bank_chase")).toBe(false);
    expect(keys.has("mm_mixx")).toBe(false);
  });

  it("shows TZ banks & TZ mobile money and hides US/KE-only providers", () => {
    const icons = getVisibleCatalogIcons("TZ");
    const keys = new Set(icons.map((i) => i.key));
    expect(keys.has("bank_crdb")).toBe(true);
    expect(keys.has("bank_nmb")).toBe(true);
    expect(keys.has("mm_mpesa")).toBe(true);
    expect(keys.has("mm_mixx")).toBe(true);
    expect(keys.has("bank_chase")).toBe(false);
    expect(keys.has("bank_coop_ke")).toBe(false);
  });

  it("shows Muslim, Christian, Jewish, Crypto, and Payment Platforms globally, respecting hideCrypto", () => {
    const gbCats = getVisibleIconCategories("GB");
    expect(gbCats.some((c) => c.key === "local_banks" && c.label === "Banks (GB)")).toBe(true);
    expect(gbCats.some((c) => c.key === "faith")).toBe(true);
    expect(gbCats.some((c) => c.key === "platforms")).toBe(true);
    expect(gbCats.some((c) => c.key === "crypto")).toBe(true);

    const noCryptoCats = getVisibleIconCategories("US", { hideCrypto: true });
    expect(noCryptoCats.some((c) => c.key === "crypto")).toBe(false);

    const icons = getVisibleCatalogIcons("KE", { hideCrypto: true });
    const keys = new Set(icons.map((i) => i.key));
    expect(keys.has("crypto_btc")).toBe(false);
    expect(keys.has("faith_mosque")).toBe(true);
    expect(keys.has("faith_church")).toBe(true);
    expect(keys.has("faith_menorah")).toBe(true);
    expect(keys.has("plat_stripe")).toBe(true);
    expect(keys.has("plat_paypal")).toBe(true);
  });

  it("hides mobile_money tab automatically for countries with no configured mobile money", () => {
    const caCats = getVisibleIconCategories("CA");
    expect(caCats.some((c) => c.key === "mobile_money")).toBe(false);
    expect(caCats.some((c) => c.key === "local_banks")).toBe(true);
  });
});

describe("Data Retention Policy Helpers", () => {
  it("normalizes values to valid policies defaulting to 6m and computes exact cutoffs", () => {
    expect(normalizeRetentionPolicy("invalid")).toBe("6m");
    expect(normalizeRetentionPolicy(null)).toBe("6m");
    expect(normalizeRetentionPolicy("permanent")).toBe("permanent");

    const now = new Date("2026-12-29T12:00:00Z");
    expect(getRetentionCutoffDate("permanent", now)).toBeNull();
    expect(getRetentionCutoffDate("3m", now)?.toISOString().slice(0, 10)).toBe("2026-09-29");
    expect(getRetentionCutoffDate("6m", now)?.toISOString().slice(0, 10)).toBe("2026-06-29");
    expect(getRetentionCutoffDate("1y", now)?.toISOString().slice(0, 10)).toBe("2025-12-29");
    expect(getRetentionCutoffDate("2y", now)?.toISOString().slice(0, 10)).toBe("2024-12-29");
    expect(getRetentionCutoffDate("5y", now)?.toISOString().slice(0, 10)).toBe("2021-12-29");
  });
});

describe("Migration 0025: Payment Platforms, Business Accounts & Data Retention", () => {
  let db: TestDb;
  let founderHh: string;
  let regularHh: string;

  beforeAll(async () => {
    db = await createTestDb();
    await db.seedUser(FOUNDER_ID, "Founder", "hassanali.s.kassam@gmail.com");
    await db.seedUser(REGULAR_ID, "Regular", "regular25@vellum.test");

    founderHh = (
      await db.queryAsUser<{ id: string }>(
        FOUNDER_ID,
        `SELECT public.rpc_create_household('Founder Home', 'TZS', 1, 25) AS id`
      )
    ).rows[0]!.id;

    regularHh = (
      await db.queryAsUser<{ id: string }>(
        REGULAR_ID,
        `SELECT public.rpc_create_household('Regular Home', 'USD', 1, 25) AS id`
      )
    ).rows[0]!.id;
  }, 30000);

  afterAll(async () => {
    await db?.close();
  });

  it("supports creating Stripe payment_platform and PayPal business_account accounts", async () => {
    const stripeId = (
      await db.queryAsUser<{ id: string }>(
        REGULAR_ID,
        `SELECT public.rpc_create_financial_account($1, 'Stripe SaaS', 'payment_platform', 'USD', 1200) AS id`,
        [regularHh]
      )
    ).rows[0]!.id;

    const paypalId = (
      await db.queryAsUser<{ id: string }>(
        REGULAR_ID,
        `SELECT public.rpc_create_financial_account($1, 'PayPal Freelance', 'business_account', 'USD', 450) AS id`,
        [regularHh]
      )
    ).rows[0]!.id;

    const rows = await db.queryAsUser<{ id: string; account_type: string }>(
      REGULAR_ID,
      `SELECT id, account_type::text FROM public.financial_accounts WHERE id IN ($1, $2) ORDER BY name`,
      [stripeId, paypalId]
    );
    expect(rows.rows.map((r) => r.account_type)).toEqual(["business_account", "payment_platform"]);
  });

  it("defaults founder households to permanent, regular households to 6m, and prunes expired operational data safely", async () => {
    const founderPolicy = (
      await db.pg.query<{ data_retention_policy: string }>(
        `SELECT data_retention_policy FROM public.households WHERE id = $1`,
        [founderHh]
      )
    ).rows[0]!.data_retention_policy;
    expect(founderPolicy).toBe("permanent");

    const regularPolicy = (
      await db.pg.query<{ data_retention_policy: string }>(
        `SELECT data_retention_policy FROM public.households WHERE id = $1`,
        [regularHh]
      )
    ).rows[0]!.data_retention_policy;
    expect(regularPolicy).toBe("6m");

    // Founder cleanup skips permanently
    const skipRes = (
      await db.queryAsUser<{ res: { skipped: boolean; deleted_count: number } }>(
        FOUNDER_ID,
        `SELECT public.rpc_enforce_data_retention($1, now()) AS res`,
        [founderHh]
      )
    ).rows[0]!.res;
    expect(skipRes.skipped).toBe(true);
    expect(skipRes.deleted_count).toBe(0);

    // Seed an old read notification (10 months old) and a recent read notification (1 month old)
    await db.pg.query(
      `INSERT INTO public.notifications (household_id, user_id, category, title, body, is_read, created_at)
       VALUES
         ($1, $2, 'system', 'Old Alert', 'Should prune', true, now() - interval '10 months'),
         ($1, $2, 'system', 'Recent Alert', 'Should stay', true, now() - interval '1 month')`,
      [regularHh, REGULAR_ID]
    );

    const cleanRes = (
      await db.queryAsUser<{ res: { skipped: boolean; deleted_count: number } }>(
        REGULAR_ID,
        `SELECT public.rpc_enforce_data_retention($1, now()) AS res`,
        [regularHh]
      )
    ).rows[0]!.res;
    expect(cleanRes.skipped).toBe(false);
    expect(cleanRes.deleted_count).toBe(1);

    const remaining = await db.pg.query<{ title: string }>(
      `SELECT title FROM public.notifications WHERE household_id = $1`,
      [regularHh]
    );
    const titles = remaining.rows.map((r) => r.title);
    expect(titles).toContain("Recent Alert");
    expect(titles).not.toContain("Old Alert");
  });

  it("allows authenticated members with permissions to manage household_assets, custom_roles, and read billing_invoices with RLS isolation", async () => {
    const assetId = (
      await db.queryAsUser<{ id: string }>(
        FOUNDER_ID,
        `INSERT INTO public.household_assets (
          household_id, asset_code, name, quantity, unit, purchase_price_total, current_unit_price, valuation_currency, created_by
        ) VALUES ($1, 'GOLD', 'Gold Bar', 10, 'g', 800, 85, 'USD', $2) RETURNING id`,
        [founderHh, FOUNDER_ID]
      )
    ).rows[0]!.id;

    // Cross-household user cannot see or delete founder's gold asset
    const otherSee = await db.queryAsUser(REGULAR_ID, `SELECT id FROM public.household_assets`);
    expect(otherSee.rows).toHaveLength(0);
    await db.queryAsUser(REGULAR_ID, `DELETE FROM public.household_assets WHERE id = $1`, [assetId]);

    // Founder can update and delete their own gold asset
    await db.queryAsUser(
      FOUNDER_ID,
      `UPDATE public.household_assets SET quantity = 12 WHERE id = $1`,
      [assetId]
    );
    const updated = await db.queryAsUser<{ quantity: string }>(
      FOUNDER_ID,
      `SELECT quantity::text FROM public.household_assets WHERE id = $1`,
      [assetId]
    );
    expect(Number(updated.rows[0]!.quantity)).toBe(12);

    // Custom role CRUD & billing_invoices SELECT work for authenticated owner
    await db.queryAsUser(
      FOUNDER_ID,
      `INSERT INTO public.household_custom_roles (household_id, name, base_role, created_by)
       VALUES ($1, 'Bookkeeper', 'member', $2)`,
      [founderHh, FOUNDER_ID]
    );
    const invRows = await db.queryAsUser(FOUNDER_ID, `SELECT id FROM public.billing_invoices`);
    expect(Array.isArray(invRows.rows)).toBe(true);
  });

  it("records existing physical cash savings opening balance idempotently via rpc_record_savings_opening_balance", async () => {
    const savId = (
      await db.queryAsUser<{ id: string }>(
        FOUNDER_ID,
        `SELECT public.rpc_create_savings_account($1, 'Home Safe Cash', 'TZS', 'physical_cash', 1000000, NULL, 'Physical cash kept at home', true, 1) AS id`,
        [founderHh]
      )
    ).rows[0]!.id;

    const tx1 = (
      await db.queryAsUser<{ id: string }>(
        FOUNDER_ID,
        `SELECT public.rpc_record_savings_opening_balance($1, $2, 350000, 'Existing safe cash', 'sav-open-idem-1') AS id`,
        [founderHh, savId]
      )
    ).rows[0]!.id;

    // Idempotent retry returns same transaction without double-counting
    const tx2 = (
      await db.queryAsUser<{ id: string }>(
        FOUNDER_ID,
        `SELECT public.rpc_record_savings_opening_balance($1, $2, 350000, 'Existing safe cash', 'sav-open-idem-1') AS id`,
        [founderHh, savId]
      )
    ).rows[0]!.id;
    expect(tx2).toBe(tx1);

    const bal = (
      await db.queryAsUser<{ bal: string }>(
        FOUNDER_ID,
        `SELECT la.cached_balance::text AS bal
         FROM public.savings_accounts sa
         JOIN public.ledger_accounts la ON la.id = sa.ledger_account_id
         WHERE sa.id = $1`,
        [savId]
      )
    ).rows[0]!.bal;
    expect(Number(bal)).toBe(350000);

    const net = (
      await db.pg.query<{ net: string }>(
        `SELECT COALESCE(SUM(signed_amount), 0)::text AS net FROM public.ledger_entries WHERE transaction_id = $1`,
        [tx1]
      )
    ).rows[0]!.net;
    expect(Number(net)).toBe(0);
  });

  it("allows active members to record salary/income into a chosen bank account while keeping viewers blocked", async () => {
    const memberId = "60000000-0000-0000-0000-000000000003";
    const viewerId = "60000000-0000-0000-0000-000000000004";
    await db.seedUser(memberId, "Spouse Member", "spouse28@vellum.test");
    await db.seedUser(viewerId, "Read Only Viewer", "viewer28@vellum.test");

    await db.pg.query(
      `INSERT INTO public.household_members (household_id, user_id, role, status)
       VALUES ($1, $2, 'member', 'active'), ($1, $3, 'viewer', 'active')`,
      [founderHh, memberId, viewerId]
    );

    const bankId = (
      await db.queryAsUser<{ id: string }>(
        FOUNDER_ID,
        `SELECT public.rpc_create_financial_account($1, 'Salary Bank', 'bank', 'TZS', 0) AS id`,
        [founderHh]
      )
    ).rows[0]!.id;

    // Member can record salary directly into bank account
    await db.queryAsUser(
      memberId,
      `SELECT public.rpc_record_income($1, $2, 2500000, 'TZS', 'Monthly Salary', now(), 'sal-mem-1')`,
      [founderHh, bankId]
    );

    const bal = (
      await db.queryAsUser<{ bal: string }>(
        FOUNDER_ID,
        `SELECT la.cached_balance::text AS bal
         FROM public.financial_accounts fa
         JOIN public.ledger_accounts la ON la.id = fa.ledger_account_id
         WHERE fa.id = $1`,
        [bankId]
      )
    ).rows[0]!.bal;
    expect(Number(bal)).toBe(2500000);

    // Viewer remains blocked
    await expect(
      db.queryAsUser(
        viewerId,
        `SELECT public.rpc_record_income($1, $2, 100000, 'TZS', 'Blocked', now(), 'sal-view-1')`,
        [founderHh, bankId]
      )
    ).rejects.toThrow(/Unauthorized/i);
  });
});
