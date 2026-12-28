import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { sendPaymentFailedEmail, sendPaymentReceiptEmail } from "@/lib/email/billing";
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

const PLAN_LABELS: Record<string, string> = {
  personal: "Starter",
  household: "Pro",
  family_plus: "Family",
  custom: "Custom",
};

function formatStripeAmount(cents: unknown, currency: unknown): string {
  const ccy = typeof currency === "string" ? currency.toUpperCase() : "USD";
  if (typeof cents !== "number" || !Number.isFinite(cents)) return ccy;
  const amount = cents / 100;
  if (ccy === "USD") return `$${amount.toFixed(2)}`;
  if (ccy === "TZS") return `TSh ${Math.round(cents).toLocaleString("en-US")}`;
  return `${ccy} ${amount.toFixed(2)}`;
}

async function resolveHouseholdBillingTarget(
  supabase: ReturnType<typeof getServiceSupabase>,
  householdId: string
): Promise<{ householdName: string; emails: string[] }> {
  const [hhRes, ownersRes] = await Promise.all([
    supabase.from("households").select("name").eq("id", householdId).maybeSingle(),
    supabase
      .from("household_members")
      .select("profiles(email)")
      .eq("household_id", householdId)
      .eq("status", "active")
      .eq("role", "owner"),
  ]);

  const emails = (ownersRes.data ?? [])
    .map((row) => {
      const p = (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles) as {
        email?: string | null;
      } | null;
      return p?.email?.trim() ?? "";
    })
    .filter(Boolean);

  return {
    householdName: (hhRes.data?.name as string | undefined) ?? "Your Household",
    emails: Array.from(new Set(emails)),
  };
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

        try {
          const appOrigin = (
            process.env.NEXT_PUBLIC_APP_URL || "https://vellum.brandsphere.co.tz"
          ).replace(/\/+$/, "");
          const target = await resolveHouseholdBillingTarget(supabase, householdId);
          const customerDetails = obj.customer_details as { email?: string } | undefined;
          const directEmail =
            customerDetails?.email?.trim() ||
            (typeof obj.customer_email === "string" ? obj.customer_email.trim() : "");
          const recipients = directEmail ? [directEmail] : target.emails;
          if (recipients.length > 0) {
            await sendPaymentReceiptEmail({
              to: recipients,
              householdName: target.householdName,
              planLabel: PLAN_LABELS[planCode] ?? planCode,
              billingInterval,
              amountFormatted: formatStripeAmount(obj.amount_total, obj.currency),
              appOrigin,
              isRenewal: false,
            });
          }
        } catch {
          // Non-blocking: webhook must return 200 after updating DB
        }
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
    } else if (event.type === "invoice.payment_succeeded") {
      const subId = obj.subscription as string | undefined;
      if (subId && obj.billing_reason === "subscription_cycle") {
        try {
          const { data: subRow } = await supabase
            .from("household_subscriptions")
            .select("household_id, plan_code, billing_interval")
            .eq("provider_subscription_id", subId)
            .maybeSingle();
          if (subRow?.household_id) {
            const appOrigin = (
              process.env.NEXT_PUBLIC_APP_URL || "https://vellum.brandsphere.co.tz"
            ).replace(/\/+$/, "");
            const target = await resolveHouseholdBillingTarget(
              supabase,
              String(subRow.household_id)
            );
            const directEmail =
              typeof obj.customer_email === "string" ? obj.customer_email.trim() : "";
            const recipients = directEmail ? [directEmail] : target.emails;
            if (recipients.length > 0) {
              await sendPaymentReceiptEmail({
                to: recipients,
                householdName: target.householdName,
                planLabel: PLAN_LABELS[String(subRow.plan_code)] ?? String(subRow.plan_code),
                billingInterval: String(subRow.billing_interval ?? "monthly"),
                amountFormatted: formatStripeAmount(obj.amount_paid, obj.currency),
                invoiceUrl:
                  typeof obj.hosted_invoice_url === "string" ? obj.hosted_invoice_url : null,
                appOrigin,
                isRenewal: true,
              });
            }
          }
        } catch {
          // Non-blocking
        }
      }
    } else if (event.type === "invoice.payment_failed") {
      const subId = obj.subscription as string | undefined;
      if (subId) {
        const { data: updatedSub } = await supabase
          .from("household_subscriptions")
          .update({
            status: "past_due",
            updated_at: new Date().toISOString(),
          })
          .eq("provider_subscription_id", subId)
          .select("household_id")
          .maybeSingle();

        try {
          const appOrigin = (
            process.env.NEXT_PUBLIC_APP_URL || "https://vellum.brandsphere.co.tz"
          ).replace(/\/+$/, "");
          const directEmail =
            typeof obj.customer_email === "string" ? obj.customer_email.trim() : "";
          let householdName = "Your Household";
          let ownerEmails: string[] = [];
          if (updatedSub?.household_id) {
            const target = await resolveHouseholdBillingTarget(
              supabase,
              String(updatedSub.household_id)
            );
            householdName = target.householdName;
            ownerEmails = target.emails;
          }
          const recipients = directEmail ? [directEmail] : ownerEmails;
          if (recipients.length > 0) {
            await sendPaymentFailedEmail({
              to: recipients,
              householdName,
              amountFormatted:
                typeof obj.amount_due === "number"
                  ? formatStripeAmount(obj.amount_due, obj.currency)
                  : null,
              invoiceUrl:
                typeof obj.hosted_invoice_url === "string" ? obj.hosted_invoice_url : null,
              appOrigin,
            });
          }
        } catch {
          // Non-blocking
        }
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
