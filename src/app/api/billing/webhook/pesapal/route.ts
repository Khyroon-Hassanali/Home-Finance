import { NextRequest, NextResponse } from "next/server";
import { createServiceRoleClient } from "@/lib/supabase/server";
import { getPesapalTransactionStatus, isPesapalConfigured } from "@/lib/billing/pesapal";
import { sendPaymentReceiptEmail } from "@/lib/email/billing";
import { calculateCustomPlanPrice } from "@/lib/saas/plans";

const PLAN_LABELS: Record<string, string> = {
  personal: "Starter",
  household: "Pro",
  family_plus: "Family",
  custom: "Custom",
};

function formatAmount(amount: number, currency: string): string {
  const ccy = currency.toUpperCase();
  if (ccy === "TZS") return `TSh ${Math.round(amount).toLocaleString("en-US")}`;
  if (ccy === "USD") return `$${amount.toFixed(2)}`;
  return `${ccy} ${amount.toFixed(2)}`;
}

async function handlePesapalIpn(
  orderTrackingId: string,
  orderMerchantReference: string | null
) {
  if (!isPesapalConfigured()) {
    return NextResponse.json({ error: "Pesapal is not configured." }, { status: 503 });
  }

  if (!orderTrackingId) {
    return NextResponse.json({ error: "Missing OrderTrackingId." }, { status: 400 });
  }

  const tx = await getPesapalTransactionStatus(orderTrackingId);
  const supabase = createServiceRoleClient();

  const refId = orderMerchantReference || tx.merchantReference;
  const { data: invoice } = refId
    ? await supabase
        .from("billing_invoices")
        .select("*")
        .eq("id", refId)
        .maybeSingle()
    : await supabase
        .from("billing_invoices")
        .select("*")
        .eq("provider_reference", orderTrackingId)
        .maybeSingle();

  if (!invoice) {
    return NextResponse.json({
      orderNotificationType: "IPNCHANGE",
      orderTrackingId,
      orderMerchantReference: refId ?? "",
      status: 200,
    });
  }

  if (invoice.status === "paid") {
    return NextResponse.json({
      orderNotificationType: "IPNCHANGE",
      orderTrackingId,
      orderMerchantReference: String(invoice.id),
      status: 200,
    });
  }

  const existingMeta = (invoice.metadata ?? {}) as Record<string, unknown>;
  const expectedAmount = Number(invoice.amount ?? 0);
  const expectedCurrency = String(invoice.currency ?? "TZS").toUpperCase();

  // statusCode 1 = COMPLETED in Pesapal API v3
  if (
    tx.statusCode === 1 &&
    tx.amount + 0.01 >= expectedAmount &&
    tx.currency.toUpperCase() === expectedCurrency
  ) {
    const now = new Date();
    const periodEnd = new Date(now);
    if (invoice.billing_interval === "annual") {
      periodEnd.setFullYear(periodEnd.getFullYear() + 1);
    } else {
      periodEnd.setMonth(periodEnd.getMonth() + 1);
    }

    await supabase
      .from("billing_invoices")
      .update({
        status: "paid",
        paid_at: now.toISOString(),
        provider_reference: orderTrackingId,
        metadata: {
          ...existingMeta,
          confirmation_code: tx.confirmationCode,
          payment_method: tx.paymentMethod,
          pesapal_status: tx.statusDescription,
        },
        updated_at: now.toISOString(),
      })
      .eq("id", invoice.id);

    const isCustom = invoice.plan_code === "custom";
    const customQuote = isCustom
      ? calculateCustomPlanPrice({
          members: Number(existingMeta.custom_members ?? 1),
          accounts: Number(existingMeta.custom_accounts ?? 2),
          envelopes: Number(existingMeta.custom_envelopes ?? 6),
        })
      : null;

    await supabase.from("household_subscriptions").upsert(
      {
        household_id: invoice.household_id,
        plan_code: invoice.plan_code,
        status: "active",
        billing_interval: invoice.billing_interval,
        billing_currency: expectedCurrency,
        provider: "pesapal",
        provider_subscription_id: orderTrackingId,
        current_period_start: now.toISOString(),
        current_period_end: periodEnd.toISOString(),
        cancel_at_period_end: false,
        payment_failed_at: null,
        grace_period_ends_at: null,
        custom_max_members: customQuote?.members ?? null,
        custom_max_accounts: customQuote?.accounts ?? null,
        custom_max_envelopes: customQuote?.envelopes ?? null,
        custom_monthly_price_usd: customQuote?.monthlyUsd ?? null,
        custom_monthly_price_tzs: customQuote?.monthlyTzs ?? null,
        updated_at: now.toISOString(),
      },
      { onConflict: "household_id" }
    );

    try {
      const [hhRes, ownersRes] = await Promise.all([
        supabase.from("households").select("name").eq("id", invoice.household_id).maybeSingle(),
        supabase
          .from("household_members")
          .select("profiles(email)")
          .eq("household_id", invoice.household_id)
          .eq("status", "active")
          .eq("role", "owner"),
      ]);
      const directEmail =
        typeof existingMeta.customer_email === "string"
          ? existingMeta.customer_email.trim()
          : "";
      const ownerEmails = (ownersRes.data ?? [])
        .map((row) => {
          const p = (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles) as {
            email?: string | null;
          } | null;
          return p?.email?.trim() ?? "";
        })
        .filter(Boolean);
      const recipients = directEmail ? [directEmail] : Array.from(new Set(ownerEmails));

      if (recipients.length > 0) {
        const appOrigin = (
          process.env.NEXT_PUBLIC_APP_URL || "https://vellum.brandsphere.co.tz"
        ).replace(/\/+$/, "");
        await sendPaymentReceiptEmail({
          to: recipients,
          householdName: (hhRes.data?.name as string | undefined) ?? "Your Household",
          planLabel: PLAN_LABELS[String(invoice.plan_code)] ?? String(invoice.plan_code),
          billingInterval: String(invoice.billing_interval ?? "monthly"),
          amountFormatted: formatAmount(expectedAmount, expectedCurrency),
          appOrigin,
          isRenewal: false,
        });
      }
    } catch {
      // Non-blocking: DB state is already updated
    }
  } else if (tx.statusCode === 2 || tx.statusCode === 3) {
    // 2 = FAILED, 3 = REVERSED
    await supabase
      .from("billing_invoices")
      .update({
        status: "failed",
        provider_reference: orderTrackingId,
        metadata: {
          ...existingMeta,
          pesapal_status: tx.statusDescription,
        },
        updated_at: new Date().toISOString(),
      })
      .eq("id", invoice.id);
  }

  return NextResponse.json({
    orderNotificationType: "IPNCHANGE",
    orderTrackingId,
    orderMerchantReference: String(invoice.id),
    status: 200,
  });
}

export async function GET(request: NextRequest) {
  try {
    const sp = request.nextUrl.searchParams;
    const trackingId = sp.get("OrderTrackingId") ?? sp.get("orderTrackingId") ?? "";
    const merchantRef =
      sp.get("OrderMerchantReference") ?? sp.get("orderMerchantReference") ?? null;
    return await handlePesapalIpn(trackingId, merchantRef);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Pesapal IPN error." },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const trackingId = String(body.OrderTrackingId ?? body.orderTrackingId ?? "");
    const merchantRef =
      body.OrderMerchantReference != null || body.orderMerchantReference != null
        ? String(body.OrderMerchantReference ?? body.orderMerchantReference)
        : null;
    return await handlePesapalIpn(trackingId, merchantRef);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Pesapal IPN error." },
      { status: 500 }
    );
  }
}
