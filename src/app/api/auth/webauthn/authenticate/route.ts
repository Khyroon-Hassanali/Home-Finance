import { NextRequest, NextResponse } from "next/server";
import {
  generateAuthenticationOptions,
  verifyAuthenticationResponse,
  type AuthenticatorTransportFuture,
} from "@simplewebauthn/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

interface StoredCredential {
  id: string;
  publicKey: string; // base64url
  counter: number;
  transports?: AuthenticatorTransportFuture[];
}

function getRpConfig(request: NextRequest) {
  const origin = process.env.WEBAUTHN_ORIGIN || request.nextUrl.origin;
  const rpID = process.env.WEBAUTHN_RP_ID || request.nextUrl.hostname;
  return { origin, rpID };
}

export async function GET(request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { data: settings } = await supabase
    .from("user_settings")
    .select("webauthn_credentials")
    .eq("user_id", user.id)
    .maybeSingle();

  const existing = (Array.isArray(settings?.webauthn_credentials)
    ? settings.webauthn_credentials
    : []) as StoredCredential[];

  if (existing.length === 0) {
    return NextResponse.json({ error: "No registered passkeys found" }, { status: 400 });
  }

  const { rpID } = getRpConfig(request);
  const options = await generateAuthenticationOptions({
    rpID,
    userVerification: "required",
    allowCredentials: existing.map((c) => ({ id: c.id, transports: c.transports })),
  });

  const res = NextResponse.json(options);
  res.cookies.set("hl_webauthn_auth_challenge", options.challenge, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 300,
  });
  return res;
}

export async function POST(request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const expectedChallenge = request.cookies.get("hl_webauthn_auth_challenge")?.value;
  if (!expectedChallenge) {
    return NextResponse.json({ error: "Missing or expired authentication challenge" }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  if (!body?.id) return NextResponse.json({ error: "Invalid assertion payload" }, { status: 400 });

  const { data: settings } = await supabase
    .from("user_settings")
    .select("webauthn_credentials")
    .eq("user_id", user.id)
    .maybeSingle();

  const existing = (Array.isArray(settings?.webauthn_credentials)
    ? settings.webauthn_credentials
    : []) as StoredCredential[];
  const matched = existing.find((c) => c.id === body.id);
  if (!matched) {
    return NextResponse.json({ error: "Credential not recognized" }, { status: 401 });
  }

  const { origin, rpID } = getRpConfig(request);

  try {
    const verification = await verifyAuthenticationResponse({
      response: body,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      credential: {
        id: matched.id,
        publicKey: new Uint8Array(Buffer.from(matched.publicKey, "base64url")),
        counter: matched.counter,
        transports: matched.transports,
      },
      requireUserVerification: true,
    });

    if (!verification.verified) {
      return NextResponse.json({ error: "Biometric verification failed" }, { status: 401 });
    }

    const updated = existing.map((c) =>
      c.id === matched.id
        ? { ...c, counter: verification.authenticationInfo.newCounter }
        : c
    );
    await supabase
      .from("user_settings")
      .update({
        webauthn_credentials: updated,
        pin_failed_attempts: 0,
        pin_locked_until: null,
        updated_at: new Date().toISOString(),
      })
      .eq("user_id", user.id);

    const res = NextResponse.json({ verified: true });
    res.cookies.delete("hl_webauthn_auth_challenge");
    res.cookies.set("hl_app_unlocked", "1", {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60,
    });
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Authentication failed" },
      { status: 401 }
    );
  }
}
