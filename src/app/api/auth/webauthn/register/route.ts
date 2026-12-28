import { NextRequest, NextResponse } from "next/server";
import {
  generateRegistrationOptions,
  verifyRegistrationResponse,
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
  const rpName = process.env.WEBAUTHN_RP_NAME || "HearthLedger";
  return { origin, rpID, rpName };
}

export async function GET(request: NextRequest) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { rpID, rpName } = getRpConfig(request);
  const { data: settings } = await supabase
    .from("user_settings")
    .select("webauthn_credentials")
    .eq("user_id", user.id)
    .maybeSingle();

  const existing = (Array.isArray(settings?.webauthn_credentials)
    ? settings.webauthn_credentials
    : []) as StoredCredential[];

  const options = await generateRegistrationOptions({
    rpName,
    rpID,
    userName: user.email ?? user.id,
    userDisplayName: user.email ?? "HearthLedger Member",
    attestationType: "none",
    excludeCredentials: existing.map((c) => ({ id: c.id, transports: c.transports })),
    authenticatorSelection: {
      userVerification: "required",
      residentKey: "preferred",
    },
  });

  const res = NextResponse.json(options);
  res.cookies.set("hl_webauthn_reg_challenge", options.challenge, {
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

  const expectedChallenge = request.cookies.get("hl_webauthn_reg_challenge")?.value;
  if (!expectedChallenge) {
    return NextResponse.json({ error: "Missing or expired registration challenge" }, { status: 400 });
  }

  const body = await request.json().catch(() => null);
  if (!body) return NextResponse.json({ error: "Invalid attestation payload" }, { status: 400 });

  const { origin, rpID } = getRpConfig(request);

  try {
    const verification = await verifyRegistrationResponse({
      response: body,
      expectedChallenge,
      expectedOrigin: origin,
      expectedRPID: rpID,
      requireUserVerification: true,
    });

    if (!verification.verified || !verification.registrationInfo) {
      return NextResponse.json({ error: "Biometric/passkey verification failed" }, { status: 400 });
    }

    const cred = verification.registrationInfo.credential;
    const { data: settings } = await supabase
      .from("user_settings")
      .select("webauthn_credentials")
      .eq("user_id", user.id)
      .maybeSingle();

    const existing = (Array.isArray(settings?.webauthn_credentials)
      ? settings.webauthn_credentials
      : []) as StoredCredential[];

    const newCred: StoredCredential = {
      id: cred.id,
      publicKey: Buffer.from(cred.publicKey).toString("base64url"),
      counter: cred.counter,
      transports: cred.transports,
    };

    const { error } = await supabase.from("user_settings").upsert(
      {
        user_id: user.id,
        webauthn_credentials: [...existing, newCred],
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    );
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });

    const res = NextResponse.json({ verified: true });
    res.cookies.delete("hl_webauthn_reg_challenge");
    return res;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Registration failed" },
      { status: 400 }
    );
  }
}
