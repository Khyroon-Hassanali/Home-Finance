import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient, createServiceRoleClient } from "@/lib/supabase/server";
import { isPesapalConfigured, submitPesapalOrder } from "@/lib/billing/pesapal";
import {
  sendFounderUpgradeAlertEmail,
  sendInvoiceRequestEmail,
} from "@/lib/email/billing";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import {
  calculateCustomPlanPrice,
  CUSTOM_PLAN_BOUNDS,
  DEFAULT_PLANS,
  normalizePlanRow,
} from "@/lib/saas/plans";

const checkoutSchema = z
  .object({
    householdId: z.string().uuid(),
    planCode: z.enum(["personal", "household", "family_plus", "custom"]),
    billingInterval: z.enum(["monthly", "annual"]),
    billingCurrency: z.enum(["USD", "TZS", "EUR", "GBP", "KES"]),
    paymentMethodPreference: z.enum(["card", "mobile_money", "bank_transfer"]).default("card"),
    phoneNumber: z.string().max(30).optional(),
    notes: z.string().max(400).optional(),
    customMembers: z.coerce
      .number()
      .int()
      .min(CUSTOM_PLAN_BOUNDS.members.min)
      .max(CUSTOM_PLAN_BOUNDS.members.max)
      .optional(),
    customAccounts: z.coerce
      .number()
      .int()
      .min(CUSTOM_PLAN_BOUNDS.accounts.min)
      .max(CUSTOM_PLAN_BOUNDS.accounts.max)
      .optional(),
    customEnvelopes: z.coerce
      .number()
      .int()
      .min(CUSTOM_PLAN_BOUNDS.envelopes.min)
      .max(CUSTOM_PLAN_BOUNDS.envelopes.max)
      .optional(),
  })
  .superRefine((data, ctx) => {
    if (data.planCode === "custom") {
      if (data.customMembers == null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["customMembers"],
          message: "Select the number of household users for your Custom plan.",
        });
      }
      if (data.customAccounts == null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["customAccounts"],
          message: "Select the number of financial accounts for your Custom plan.",
        });
      }
      if (data.customEnvelopes == null) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["customEnvelopes"],
          message: "Select the number of envelopes/budgets for your Custom plan.",
        });
      }
    }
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
      phoneNumber,
      notes,
      customMembers,
      customAccounts,
      customEnvelopes,
    } = parsed.data;

    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const rl = checkRateLimit(`checkout:${getClientIp(request)}:${user.id}`, {
      limit: 15,
      windowMs: 15 * 60 * 1000,
    });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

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

    // Authoritative server-side price calculation (never trust client-supplied fees)
    const customQuote =
      planCode === "custom"
        ? calculateCustomPlanPrice({
            members: customMembers!,
            accounts: customAccounts!,
            envelopes: customEnvelopes!,
          })
        : null;

    let quotedAmount = 0;
    let usdAmountForStripe = 0;

    if (customQuote) {
      usdAmountForStripe =
        billingInterval === "annual" ? customQuote.annualUsd : customQuote.monthlyUsd;
      quotedAmount =
        billingCurrency === "TZS"
          ? billingInterval === "annual"
            ? customQuote.annualTzs
            : customQuote.monthlyTzs
          : usdAmountForStripe;
    } else {
      const { data: planRow } = await supabase
        .from("subscription_plans")
        .select("*")
        .eq("code", planCode)
        .maybeSingle();

      const resolvedPlan = planRow
        ? normalizePlanRow(planRow as Record<string, unknown>)
        : DEFAULT_PLANS.find((p) => p.code === planCode);

      if (resolvedPlan) {
        usdAmountForStripe =
          billingInterval === "annual"
            ? resolvedPlan.annual_price_usd
            : resolvedPlan.monthly_price_usd;
        quotedAmount =
          billingCurrency === "TZS"
            ? billingInterval === "annual"
              ? resolvedPlan.annual_price_tzs
              : resolvedPlan.monthly_price_tzs
            : usdAmountForStripe;
      }
    }

    const stripeKey = process.env.STRIPE_SECRET_KEY;
    const priceId = planCode !== "custom" ? getStripePriceId(planCode, billingInterval) : null;
    const appOrigin = (
      process.env.NEXT_PUBLIC_APP_URL ||
      request.headers.get("origin") ||
      "https://vellum.brandsphere.co.tz"
    ).replace(/\/+$/, "");
    const planLabels: Record<string, string> = {
      personal: "Starter",
      household: "Pro",
      family_plus: "Family",
      custom: "Custom",
    };

    // If Stripe is configured and card payment selected, create a real Checkout Session
    if (stripeKey && paymentMethodPreference === "card" && (priceId || customQuote)) {
      const origin = appOrigin;

      const params = new URLSearchParams();
      params.set("mode", "subscription");
      params.set("success_url", `${origin}/billing?checkout=success`);
      params.set("cancel_url", `${origin}/billing?checkout=canceled`);
      params.set("client_reference_id", householdId);
      if (user.email) {
        params.set("customer_email", user.email);
      }

      if (customQuote) {
        params.set("line_items[0][price_data][currency]", "usd");
        params.set(
          "line_items[0][price_data][unit_amount]",
          String(Math.round(usdAmountForStripe * 100))
        );
        params.set(
          "line_items[0][price_data][recurring][interval]",
          billingInterval === "annual" ? "year" : "month"
        );
        params.set(
          "line_items[0][price_data][product_data][name]",
          `Vellum Custom (${customQuote.members} Users, ${customQuote.accounts} Accounts, ${customQuote.envelopes} Envelopes)`
        );
        params.set("line_items[0][quantity]", "1");
        params.set("metadata[custom_members]", String(customQuote.members));
        params.set("metadata[custom_accounts]", String(customQuote.accounts));
        params.set("metadata[custom_envelopes]", String(customQuote.envelopes));
        params.set("subscription_data[metadata][custom_members]", String(customQuote.members));
        params.set("subscription_data[metadata][custom_accounts]", String(customQuote.accounts));
        params.set("subscription_data[metadata][custom_envelopes]", String(customQuote.envelopes));
      } else if (priceId) {
        params.set("line_items[0][price]", priceId);
        params.set("line_items[0][quantity]", "1");
      }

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

    // Automated East Africa Mobile Money / Card checkout via Pesapal API v3
    if (
      isPesapalConfigured() &&
      process.env.SUPABASE_SERVICE_ROLE_KEY &&
      (paymentMethodPreference === "mobile_money" ||
        (paymentMethodPreference === "card" && !stripeKey))
    ) {
      const admin = createServiceRoleClient();
      const { data: invoice, error: invErr } = await admin
        .from("billing_invoices")
        .insert({
          household_id: householdId,
          plan_code: planCode,
          billing_interval: billingInterval,
          currency: billingCurrency,
          amount: quotedAmount,
          provider: "pesapal",
          status: "pending",
          metadata: {
            custom_members: customQuote?.members ?? null,
            custom_accounts: customQuote?.accounts ?? null,
            custom_envelopes: customQuote?.envelopes ?? null,
            requested_by: user.id,
            customer_email: user.email ?? null,
          },
        })
        .select("id")
        .single();

      if (invErr || !invoice) {
        return NextResponse.json(
          { error: invErr?.message ?? "Failed to create pending invoice." },
          { status: 500 }
        );
      }

      const order = await submitPesapalOrder({
        merchantReference: String(invoice.id),
        amount: quotedAmount,
        currency: billingCurrency,
        description: `Vellum ${planLabels[planCode] ?? planCode} (${billingInterval})`,
        callbackUrl: `${appOrigin}/settings?tab=billing&checkout=pesapal`,
        email: user.email ?? "",
        phoneNumber: phoneNumber || notes || undefined,
      });

      await admin
        .from("billing_invoices")
        .update({
          provider_reference: order.orderTrackingId,
          updated_at: new Date().toISOString(),
        })
        .eq("id", invoice.id);

      return NextResponse.json({
        mode: "pesapal",
        url: order.redirectUrl,
        invoiceId: invoice.id,
      });
    }

    // Otherwise log a real upgrade request (for Mobile Money, bank transfer, or pre-gateway activation)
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
        requested_members: customQuote?.members ?? null,
        requested_accounts: customQuote?.accounts ?? null,
        requested_envelopes: customQuote?.envelopes ?? null,
        quoted_amount: quotedAmount,
      })
      .select("id")
      .single();

    if (insertErr) {
      return NextResponse.json({ error: insertErr.message }, { status: 400 });
    }

    let emailSent = false;
    if (user.email) {
      try {
        const { data: hhRow } = await supabase
          .from("households")
          .select("name")
          .eq("id", householdId)
          .maybeSingle();
        const methodLabels: Record<string, string> = {
          card: "Card",
          mobile_money: "Mobile Money",
          bank_transfer: "Bank Transfer",
        };
        const amountFormatted =
          billingCurrency === "TZS"
            ? `TSh ${Math.round(quotedAmount).toLocaleString("en-US")}`
            : billingCurrency === "USD"
              ? `$${quotedAmount.toFixed(2)}`
              : `${billingCurrency} ${quotedAmount.toFixed(2)}`;
        const customSummary = customQuote
          ? `${customQuote.members}u · ${customQuote.accounts}a · ${customQuote.envelopes}e`
          : undefined;
        const householdName = hhRow?.name ?? "Your Household";
        const planLabel = planLabels[planCode] ?? planCode;
        const paymentMethodLabel = methodLabels[paymentMethodPreference] ?? paymentMethodPreference;

        const emailRes = await sendInvoiceRequestEmail({
          to: user.email,
          householdName,
          planLabel,
          billingInterval,
          amountFormatted,
          paymentMethodLabel,
          referenceId: String(inserted.id),
          appOrigin,
          customSummary,
        });
        emailSent = emailRes.sent;

        const founderAlertEmail =
          process.env.FOUNDER_ALERT_EMAIL?.trim() || "hassanali.s.kassam@gmail.com";
        await sendFounderUpgradeAlertEmail({
          to: founderAlertEmail,
          householdName,
          customerEmail: user.email,
          planLabel,
          billingInterval,
          amountFormatted,
          paymentMethodLabel,
          referenceId: String(inserted.id),
          notes: notes ?? null,
          customSummary,
          appOrigin,
        }).catch(() => undefined);
      } catch {
        // Non-blocking: request is already logged in DB
      }
    }

    return NextResponse.json({
      mode: "request_logged",
      requestId: inserted.id,
      quotedAmount,
      emailSent,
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
