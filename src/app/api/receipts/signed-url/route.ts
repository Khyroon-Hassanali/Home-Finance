import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";

export async function GET(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const rl = checkRateLimit(`receipt-url:${getClientIp(request)}:${user.id}`, {
      limit: 60,
      windowMs: 5 * 60 * 1000,
    });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    const url = new URL(request.url);
    const storagePath = (url.searchParams.get("path") ?? "").trim();
    const segments = storagePath.split("/");
    const householdId = segments[0] ?? "";

    if (!/^[0-9a-f-]{36}$/i.test(householdId) || storagePath.includes("..") || segments.length < 2) {
      return NextResponse.json({ error: "Invalid receipt path." }, { status: 400 });
    }

    const { data: isMember } = await supabase.rpc("is_household_member", {
      p_household_id: householdId,
    });
    if (!isMember) {
      return NextResponse.json({ error: "Forbidden." }, { status: 403 });
    }

    const { data, error } = await supabase.storage
      .from("receipts")
      .createSignedUrl(storagePath, 300); // 5-minute expiring signed URL

    if (error || !data?.signedUrl) {
      return NextResponse.json({ error: error?.message ?? "Receipt not found." }, { status: 404 });
    }

    return NextResponse.json({ signedUrl: data.signedUrl, expiresIn: 300 });
  } catch {
    return NextResponse.json({ error: "Failed to generate signed URL." }, { status: 500 });
  }
}
