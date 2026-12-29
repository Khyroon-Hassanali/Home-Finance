import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const createTokenSchema = z.object({
  householdId: z.string().uuid(),
  platform: z.enum(["telegram", "whatsapp"]),
  label: z.string().trim().min(1).max(60).optional(),
  defaultAccountId: z.string().uuid().nullable().optional(),
});

export async function GET(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const householdId = searchParams.get("householdId");
    if (!householdId) {
      return NextResponse.json({ error: "householdId is required." }, { status: 400 });
    }

    const { data, error } = await supabase
      .from("bot_integrations")
      .select("id, household_id, platform, label, default_account_id, is_active, last_used_at, created_at")
      .eq("household_id", householdId)
      .eq("user_id", user.id)
      .order("created_at", { ascending: false });

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ integrations: data ?? [] });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load bot tokens." },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const body = await request.json().catch(() => null);
    const parsed = createTokenSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid bot token configuration." }, { status: 400 });
    }

    const { householdId, platform, label, defaultAccountId } = parsed.data;
    const plainToken = `vlm_bot_${randomBytes(24).toString("hex")}`;
    const apiTokenHash = createHash("sha256").update(plainToken).digest("hex");

    const { data, error } = await supabase
      .from("bot_integrations")
      .insert({
        household_id: householdId,
        user_id: user.id,
        platform,
        label: label ?? (platform === "telegram" ? "Telegram Quick-Log" : "WhatsApp Quick-Log"),
        api_token_hash: apiTokenHash,
        default_account_id: defaultAccountId ?? null,
        is_active: true,
      })
      .select("id, household_id, platform, label, default_account_id, is_active, last_used_at, created_at")
      .single();

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({
      integration: data,
      plainToken,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to create bot token." },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      return NextResponse.json({ error: "Authentication required." }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const id = searchParams.get("id");
    if (!id) {
      return NextResponse.json({ error: "Token id is required." }, { status: 400 });
    }

    const { error } = await supabase
      .from("bot_integrations")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }

    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to revoke bot token." },
      { status: 500 }
    );
  }
}
