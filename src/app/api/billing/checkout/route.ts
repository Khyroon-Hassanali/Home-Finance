import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const checkoutSchema = z.object({
  householdId: z.string().uuid(),
  planCode: z.enum(["personal", "household", "family_plus"]),
  billingInterval: z.enum(["monthly", "annual"]),
  billingCurrency: z.enum(["USD", "TZS", "EUR", "GBP", "KES"]),
  paymentMethodPreference: z.enum(["card", "mobile_money", "bank_transfer"]).default("card"),
  notes: z.string().max(400).optional(),
});

function getStripePriceId(planCode: string, interval: string): string | null {
  const key = `STRIPE_PRICE_${planCode.toUpperCase()}_${interval.toUpperCase()}`;
  return process.env[key] ?? null;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = checkoutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid checkout payload." },
        { status: 400 }
      );
    }

    const {
      householdId,
      planCode,
      billingInterval,
      billingCurrency,
      paymentMethodPreference,
      notes,
    } = parsed.data;

    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const { data: canManage } = await supabase.rpc("has_household_permission", {
      p_household_id: householdId,
      p_permission: "manage_household",
    });

    if (!canManage) {
      return NextResponse.json(
        { error: "Only household owners can manage subscription upgrades." },
        { status: 403 }
      );
    }

    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const priceId = getStripePriceId(planCode, billingInterval);

    // If Stripe is configured and card payment selected, create a real Checkout Session
    if (stripeKey && priceId && paymentMethodPreference === "card") {
      const origin =
        process.env.NEXT_PUBLIC_APP_URL ??
        request.headers.get("origin") ??
        "http://localhost:3000";

      const params = new URLSearchParams();
      params.set("mode", "subscription");
      params.set("success_url", `${origin}/billing?checkout=success`);
      params.set("cancel_url", `${origin}/billing?checkout=canceled`);
      params.set("client_reference_id", householdId);
      if (user.email) {
        params.set("customer_email", user.email);
      }
      params.set("line_items[0][price]", priceId);
      params.set("line_items[0][quantity]", "1");
      params.set("metadata[household_id]", householdId);
      params.set("metadata[plan_code]", planCode);
      params.set("metadata[billing_interval]", billingInterval);
      params.set("subscription_data[metadata][household_id]", householdId);
      params.set("subscription_data[metadata][plan_code]", planCode);
      params.set("subscription_data[metadata][billing_interval]", billingInterval);

      const stripeRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${stripeKey}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: params.toString(),
      });

      const stripeData = (await stripeRes.json()) as {
        url?: string;
        error?: { message?: string };
      };

      if (!stripeRes.ok || !stripeData.url) {
        return NextResponse.json(
          { error: stripeData.error?.message ?? "Failed to create Stripe checkout session." },
          { status: 502 }
        );
      }

      return NextResponse.json({ mode: "stripe", url: stripeData.url });
    }

    // Otherwise log a real upgrade request (for Mobile Money, bank transfer, or pre-Stripe activation)
    const { data: inserted, error: insertErr } = await supabase
      .from("billing_upgrade_requests")
      .insert({
        household_id: householdId,
        requested_by: user.id,
        plan_code: planCode,
        billing_interval: billingInterval,
        billing_currency: billingCurrency,
        payment_method_preference: paymentMethodPreference,
        contact_email: user.email ?? "",
        notes: notes ?? null,
        status: "pending",
      })
      .select("id")
      .single();

    if (insertErr) {
      return NextResponse.json({ error: insertErr.message }, { status: 400 });
    }

    return NextResponse.json({
      mode: "request_logged",
      requestId: inserted.id,
      message:
        paymentMethodPreference === "mobile_money"
          ? "Mobile Money upgrade request logged. We will send payment instructions to your email shortly."
          : paymentMethodPreference === "bank_transfer"
            ? "Bank transfer upgrade request logged. Invoice instructions will be emailed shortly."
            : "Upgrade request logged. Stripe billing can be enabled anytime by adding STRIPE_SECRET_KEY and price IDs.",
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process upgrade request." },
      { status: 500 }
    );
  }
}
