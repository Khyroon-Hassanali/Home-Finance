import { NextRequest, NextResponse } from "next/server";
import { getLiveFxRates } from "@/lib/finance/live-fx";

export async function GET(request: NextRequest) {
  const rawBase = request.nextUrl.searchParams.get("base") ?? "TZS";
  const base = rawBase.trim().toUpperCase().replace(/[^A-Z]/g, "").slice(0, 6) || "TZS";
  const payload = await getLiveFxRates(base);
  return NextResponse.json(payload, {
    headers: {
      "Cache-Control": "public, s-maxage=900, stale-while-revalidate=1800",
    },
  });
}
