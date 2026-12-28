import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // 2 MB

function detectAvatarType(buf: Buffer): { mime: string; ext: string } | null {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return { mime: "image/png", ext: "png" };
  }
  if (
    buf.length >= 12 &&
    buf.toString("ascii", 0, 4) === "RIFF" &&
    buf.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

export async function POST(request: Request) {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const rl = checkRateLimit(`avatar-upload:${user.id}`, {
    limit: 10,
    windowMs: 10 * 60_000,
  });
  if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json({ error: "Expected multipart form data." }, { status: 400 });
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Select an image file to upload." }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_AVATAR_BYTES) {
    return NextResponse.json(
      { error: "Avatar image must be between 1 byte and 2 MB." },
      { status: 400 }
    );
  }

  const buf = Buffer.from(await file.arrayBuffer());
  const detected = detectAvatarType(buf);
  if (!detected) {
    return NextResponse.json(
      { error: "Only JPEG, PNG, and WebP images are supported." },
      { status: 400 }
    );
  }

  const objectPath = `${user.id}/avatar.${detected.ext}`;
  let avatarUrl = "";

  const uploadRes = await supabase.storage
    .from("avatars")
    .upload(objectPath, buf, {
      contentType: detected.mime,
      upsert: true,
    });

  if (!uploadRes.error) {
    const { data: pub } = supabase.storage.from("avatars").getPublicUrl(objectPath);
    avatarUrl = `${pub.publicUrl}?v=${Date.now()}`;
  } else {
    // Graceful fallback if bucket policy isn't provisioned yet: store compact data URI
    if (buf.length > 350 * 1024) {
      return NextResponse.json(
        { error: "Avatar upload failed. Please try a smaller image (under 350 KB)." },
        { status: 500 }
      );
    }
    avatarUrl = `data:${detected.mime};base64,${buf.toString("base64")}`;
  }

  const { error: profileErr } = await supabase
    .from("profiles")
    .update({ avatar_url: avatarUrl, updated_at: new Date().toISOString() })
    .eq("id", user.id);

  if (profileErr) {
    return NextResponse.json({ error: profileErr.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, avatarUrl });
}

export async function DELETE() {
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return NextResponse.json({ error: "Authentication required." }, { status: 401 });
  }

  const { error } = await supabase
    .from("profiles")
    .update({ avatar_url: null, updated_at: new Date().toISOString() })
    .eq("id", user.id);

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
