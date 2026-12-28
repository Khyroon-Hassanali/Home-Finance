import { NextResponse } from "next/server";

export async function GET() {
  const configured = Boolean(
    process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  );

  return NextResponse.json({
    status: "ok",
    service: "hearth-ledger",
    timestamp: new Date().toISOString(),
    supabaseConfigured: configured,
  });
}
