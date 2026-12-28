import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

const portalSchema = z.object({
  householdId: z.string().uuid(),
});

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const rl = checkRateLimit(`billing-portal:${user.id}`, {
    limit: 10,
    windowMs: 10 * 60_000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

  const stripeKey = process.env.STRIPE_SECRET_KEY;
  if (!stripeKey) {
    return NextResponse.json(
      { error: "Stripe Customer Portal is not configured yet." },
      { status: 503 }
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = portalSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid householdId." }, { status: 400 });
  }

  const { householdId } = parsed.data;
  const { data: canManage } = await supabase.rpc("has_household_permission", {
    p_household_id: householdId,
    p_permission: "manage_household",
  });

  if (!canManage) {
    return NextResponse.json(
      { error: "Only household owners can manage payment methods and invoices." },
      { status: 403 }
    );
  }

  const { data: subRow } = await supabase
    .from("household_subscriptions")
    .select("provider_customer_id")
    .eq("household_id", householdId)
    .maybeSingle();

  const customerId = subRow?.provider_customer_id as string | null | undefined;
  if (!customerId) {
    return NextResponse.json(
      { error: "No Stripe billing profile found for this household yet." },
      { status: 404 }
    );
  }

  const appOrigin = (
    process.env.NEXT_PUBLIC_APP_URL ||
    request.headers.get("origin") ||
    "https://vellum.brandsphere.co.tz"
  ).replace(/\/+$/, "");

  const params = new URLSearchParams();
  params.set("customer", customerId);
  params.set("return_url", `${appOrigin}/settings?tab=billing`);

  const stripeRes = await fetch("https://api.stripe.com/v1/billing_portal/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${stripeKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });

  const data = (await stripeRes.json()) as { url?: string; error?: { message?: string } };
  if (!stripeRes.ok || !data.url) {
    return NextResponse.json(
      { error: data.error?.message ?? "Failed to open Stripe billing portal." },
      { status: 502 }
    );
  }

  return NextResponse.json({ url: data.url });
}
