import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";
import {
  LOCKOUT_MINUTES,
  MAX_PIN_ATTEMPTS,
  hashPin,
  isPinValidFormat,
  verifyPin,
} from "@/lib/security/pin";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("setup"),
    pin: z.string().refine(isPinValidFormat, "PIN must be 4 to 8 digits"),
  }),
  z.object({
    action: z.literal("verify"),
    pin: z.string().min(1),
  }),
  z.object({
    action: z.literal("change"),
    currentPin: z.string().min(1),
    newPin: z.string().refine(isPinValidFormat, "New PIN must be 4 to 8 digits"),
  }),
  z.object({
    action: z.literal("disable"),
    currentPin: z.string().min(1),
  }),
  z.object({
    action: z.literal("config"),
    autoLockMinutes: z.number().int().min(0).max(120),
    lockOnBackground: z.boolean(),
  }),
]);

export async function GET() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data } = await supabase
    .from("user_settings")
    .select("pin_hash, auto_lock_minutes, lock_on_background, pin_locked_until, webauthn_credentials")
    .eq("user_id", user.id)
    .maybeSingle();

  const creds = Array.isArray(data?.webauthn_credentials) ? data.webauthn_credentials : [];

  // Never expose pin_hash or pin_salt to clients
  return NextResponse.json({
    pinEnabled: Boolean(data?.pin_hash),
    autoLockMinutes: Number(data?.auto_lock_minutes ?? 5),
    lockOnBackground: Boolean(data?.lock_on_background ?? false),
    lockedUntil: (data?.pin_locked_until as string | null) ?? null,
    hasWebAuthn: creds.length > 0,
  });
}

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const rl = checkRateLimit(`pin:${getClientIp(request)}:${user.id}`, {
    limit: 20,
    windowMs: 15 * 60 * 1000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

  const body = await request.json().catch(() => null);
  const parsed = actionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 }
    );
  }

  const { data: settings } = await supabase
    .from("user_settings")
    .select("*")
    .eq("user_id", user.id)
    .maybeSingle();

  const input = parsed.data;

  if (input.action === "config") {
    const { error } = await supabase.from("user_settings").upsert(
      {
        user_id: user.id,
        auto_lock_minutes: input.autoLockMinutes,
        lock_on_background: input.lockOnBackground,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    return NextResponse.json({ ok: true });
  }

  if (input.action === "setup") {
    const { hash, salt } = hashPin(input.pin);
    const { error } = await supabase.from("user_settings").upsert(
      {
        user_id: user.id,
        pin_hash: hash,
        pin_salt: salt,
        pin_failed_attempts: 0,
        pin_locked_until: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    const res = NextResponse.json({ ok: true, pinEnabled: true });
    res.cookies.set("hl_app_unlocked", "1", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60,
    });
    return res;
  }

  // Remaining actions require an existing PIN and check lockout state
  if (!settings?.pin_hash || !settings?.pin_salt) {
    return NextResponse.json({ error: "App PIN is not enabled" }, { status: 400 });
  }

  if (settings.pin_locked_until && new Date(settings.pin_locked_until as string) > new Date()) {
    return NextResponse.json(
      { error: "PIN temporarily locked due to repeated failed attempts. Try again later or sign in again." },
      { status: 429 }
    );
  }

  const submittedPin = input.action === "verify" ? input.pin : input.currentPin;
  const ok = verifyPin(submittedPin, settings.pin_hash as string, settings.pin_salt as string);

  if (!ok) {
    const attempts = Number(settings.pin_failed_attempts ?? 0) + 1;
    const lockedUntil =
      attempts >= MAX_PIN_ATTEMPTS
        ? new Date(Date.now() + LOCKOUT_MINUTES * 60 * 1000).toISOString()
        : null;
    await supabase
      .from("user_settings")
      .update({
        pin_failed_attempts: attempts,
        pin_locked_until: lockedUntil,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", user.id);

    return NextResponse.json(
      {
        error: lockedUntil
          ? `Too many failed attempts. Locked for ${LOCKOUT_MINUTES} minutes.`
          : `Incorrect PIN (${MAX_PIN_ATTEMPTS - attempts} attempts remaining).`,
      },
      { status: lockedUntil ? 429 : 401 }
    );
  }

  if (input.action === "verify") {
    await supabase
      .from("user_settings")
      .update({ pin_failed_attempts: 0, pin_locked_until: null, updated_at: new Date().toISOString() })
      .eq("user_id", user.id);
    const res = NextResponse.json({ ok: true });
    res.cookies.set("hl_app_unlocked", "1", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60,
    });
    return res;
  }

  if (input.action === "change") {
    const { hash, salt } = hashPin(input.newPin);
    await supabase
      .from("user_settings")
      .update({
        pin_hash: hash,
        pin_salt: salt,
        pin_failed_attempts: 0,
        pin_locked_until: null,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", user.id);
    return NextResponse.json({ ok: true });
  }

  // disable
  await supabase
    .from("user_settings")
    .update({
      pin_hash: null,
      pin_salt: null,
      pin_failed_attempts: 0,
      pin_locked_until: null,
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", user.id);

  return NextResponse.json({ ok: true, pinEnabled: false });
}
