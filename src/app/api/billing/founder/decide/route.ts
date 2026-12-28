import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { sendPaymentReceiptEmail } from "@/lib/email/billing";

const decideSchema = z.object({
  requestId: z.string().uuid(),
  action: z.enum(["activate", "cancel"]),
});

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body." }, { status: 400 });
  }

  const parsed = decideSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request." },
      { status: 400 }
    );
  }

  const { requestId, action } = parsed.data;

  // Fetch request metadata while it is still readable via founder RPC
  const listRes = await supabase.rpc("rpc_founder_list_upgrade_requests_v2");
  if (listRes.error) {
    return NextResponse.json({ error: listRes.error.message }, { status: 403 });
  }

  const reqItem = Array.isArray(listRes.data)
    ? (listRes.data as Array<Record<string, unknown>>).find(
        (r) => String(r.id) === requestId
      )
    : undefined;

  const { error: decideErr } = await supabase.rpc("rpc_founder_decide_upgrade_request", {
    p_request_id: requestId,
    p_action: action,
  });

  if (decideErr) {
    const status = decideErr.message.toLowerCase().includes("unauthorized") ? 403 : 400;
    return NextResponse.json({ error: decideErr.message }, { status });
  }

  let emailSent = false;
  if (action === "activate" && reqItem && typeof reqItem.contact_email === "string" && reqItem.contact_email.trim()) {
    try {
      const currency = String(reqItem.billing_currency ?? "USD").toUpperCase();
      const amount = Number(reqItem.quoted_amount ?? 0);
      const amountFormatted =
        currency === "TZS"
          ? `TSh ${Math.round(amount).toLocaleString("en-US")}`
          : currency === "USD"
            ? `$${amount.toFixed(2)}`
            : `${currency} ${amount.toFixed(2)}`;
      const appOrigin = (
        process.env.NEXT_PUBLIC_APP_URL ||
        request.headers.get("origin") ||
        "https://vellum.brandsphere.co.tz"
      ).replace(/\/+$/, "");

      const emailRes = await sendPaymentReceiptEmail({
        to: reqItem.contact_email.trim(),
        householdName: String(reqItem.household_name ?? "Your Household"),
        planLabel: String(reqItem.plan_name ?? reqItem.plan_code ?? "Pro"),
        billingInterval: String(reqItem.billing_interval ?? "monthly"),
        amountFormatted,
        appOrigin,
        isRenewal: false,
      });
      emailSent = emailRes.sent;
    } catch {
      // Non-blocking: activation already succeeded in DB
    }
  }

  return NextResponse.json({ ok: true, emailSent });
}
