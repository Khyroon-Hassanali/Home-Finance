import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { calculateCustomPlanPrice } from "@/lib/saas/plans";

function verifyStripeSignature(payload: string, sigHeader: string, secret: string): boolean {
  const parts = sigHeader.split(",").reduce<Record<string, string[]>>((acc, item) => {
    const [key, value] = item.split("=");
    if (key && value) {
      acc[key] = acc[key] ?? [];
      acc[key].push(value);
    }
    return acc;
  }, {});

  const timestamp = parts.t?.[0];
  const signatures = parts.v1 ?? [];
  if (!timestamp || signatures.length === 0) return false;

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`, "utf8")
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "hex");
  return signatures.some((sig) => {
    try {
      const sigBuf = Buffer.from(sig, "hex");
      return sigBuf.length === expectedBuf.length && timingSafeEqual(sigBuf, expectedBuf);
    } catch {
      return false;
    }
  });
}

function getServiceSupabase() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error("Supabase service-role credentials are not configured.");
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export async function POST(request: Request) {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return NextResponse.json(
      { error: "STRIPE_WEBHOOK_SECRET is not configured." },
      { status: 503 }
    );
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing stripe-signature header." }, { status: 400 });
  }

  const rawBody = await request.text();
  if (!verifyStripeSignature(rawBody, signature, webhookSecret)) {
    return NextResponse.json({ error: "Invalid webhook signature." }, { status: 400 });
  }

  let event: {
    type: string;
    data: { object: Record<string, unknown> };
  };

  try {
    event = JSON.parse(rawBody) as typeof event;
  } catch {
    return NextResponse.json({ error: "Malformed JSON body." }, { status: 400 });
  }

  const supabase = getServiceSupabase();
  const obj = event.data.object;
  const metadata = (obj.metadata ?? {}) as Record<string, string>;

  try {
    if (event.type === "checkout.session.completed") {
      const householdId = metadata.household_id ?? (obj.client_reference_id as string | undefined);
      const planCode = metadata.plan_code ?? "household";
      const billingInterval = metadata.billing_interval === "annual" ? "annual" : "monthly";

      if (householdId) {
        const isCustom = planCode === "custom";
        const customQuote = isCustom
          ? calculateCustomPlanPrice({
              members: Number(metadata.custom_members ?? 1),
              accounts: Number(metadata.custom_accounts ?? 2),
              envelopes: Number(metadata.custom_envelopes ?? 6),
            })
          : null;

        await supabase
          .from("household_subscriptions")
          .upsert(
            {
              household_id: householdId,
              plan_code: planCode,
              status: "active",
              billing_interval: billingInterval,
              billing_currency: "USD",
              provider: "stripe",
              provider_customer_id: (obj.customer as string | null) ?? null,
              provider_subscription_id: (obj.subscription as string | null) ?? null,
              current_period_start: new Date().toISOString(),
              cancel_at_period_end: false,
              custom_max_members: customQuote?.members ?? null,
              custom_max_accounts: customQuote?.accounts ?? null,
              custom_max_envelopes: customQuote?.envelopes ?? null,
              custom_monthly_price_usd: customQuote?.monthlyUsd ?? null,
              custom_monthly_price_tzs: customQuote?.monthlyTzs ?? null,
              updated_at: new Date().toISOString(),
            },
            { onConflict: "household_id" }
          );
      }
    } else if (event.type === "customer.subscription.updated") {
      const subId = obj.id as string | undefined;
      const statusMap: Record<string, string> = {
        active: "active",
        trialing: "trialing",
        past_due: "past_due",
        canceled: "canceled",
        unpaid: "past_due",
        incomplete_expired: "expired",
      };
      const rawStatus = String(obj.status ?? "");
      const mappedStatus = statusMap[rawStatus];
      const periodEndSec = typeof obj.current_period_end === "number" ? obj.current_period_end : null;
      const periodStartSec =
        typeof obj.current_period_start === "number" ? obj.current_period_start : null;

      if (subId && mappedStatus) {
        await supabase
          .from("household_subscriptions")
          .update({
            status: mappedStatus,
            plan_code: metadata.plan_code ?? undefined,
            cancel_at_period_end: Boolean(obj.cancel_at_period_end),
            current_period_start: periodStartSec
              ? new Date(periodStartSec * 1000).toISOString()
              : undefined,
            current_period_end: periodEndSec
              ? new Date(periodEndSec * 1000).toISOString()
              : undefined,
            updated_at: new Date().toISOString(),
          })
          .eq("provider_subscription_id", subId);
      }
    } else if (event.type === "customer.subscription.deleted") {
      const subId = obj.id as string | undefined;
      if (subId) {
        await supabase
          .from("household_subscriptions")
          .update({
            status: "expired",
            cancel_at_period_end: false,
            updated_at: new Date().toISOString(),
          })
          .eq("provider_subscription_id", subId);
      }
    } else if (event.type === "invoice.payment_failed") {
      const subId = obj.subscription as string | undefined;
      if (subId) {
        await supabase
          .from("household_subscriptions")
          .update({
            status: "past_due",
            updated_at: new Date().toISOString(),
          })
          .eq("provider_subscription_id", subId);
      }
    }

    return NextResponse.json({ received: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Webhook processing error." },
      { status: 500 }
    );
  }
}
