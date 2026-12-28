import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkRateLimit, getClientIp, rateLimitResponse } from "@/lib/security/rate-limit";

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

function detectAllowedFileType(
  bytes: Uint8Array
): { mimeType: string; ext: string } | null {
  if (bytes.length < 12) return null;

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mimeType: "image/jpeg", ext: "jpg" };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { mimeType: "image/png", ext: "png" };
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { mimeType: "image/webp", ext: "webp" };
  }
  // PDF: %PDF-
  if (
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return { mimeType: "application/pdf", ext: "pdf" };
  }
  return null;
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

    const rl = checkRateLimit(`receipt-upload:${getClientIp(request)}:${user.id}`, {
      limit: 30,
      windowMs: 15 * 60 * 1000,
    });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    const formData = await request.formData();
    const householdId = String(formData.get("householdId") ?? "");
    const file = formData.get("file");

    if (!/^[0-9a-f-]{36}$/i.test(householdId)) {
      return NextResponse.json({ error: "Valid householdId is required." }, { status: 400 });
    }

    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Receipt file is required." }, { status: 400 });
    }

    if (file.size === 0 || file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: "Receipt file must be between 1 byte and 5 MB." },
        { status: 400 }
      );
    }

    const { data: canRecord } = await supabase.rpc("has_household_permission", {
      p_household_id: householdId,
      p_permission: "record_expense",
    });
    if (!canRecord) {
      return NextResponse.json({ error: "Unauthorized." }, { status: 403 });
    }

    const arrayBuffer = await file.arrayBuffer();
    const bytes = new Uint8Array(arrayBuffer);
    const detected = detectAllowedFileType(bytes);
    if (!detected) {
      return NextResponse.json(
        { error: "Only valid JPEG, PNG, WebP images, or PDF receipts are allowed." },
        { status: 400 }
      );
    }

    const safeStoragePath = `${householdId}/${crypto.randomUUID()}.${detected.ext}`;
    const { error: uploadErr } = await supabase.storage
      .from("receipts")
      .upload(safeStoragePath, bytes, {
        contentType: detected.mimeType,
        upsert: false,
      });

    if (uploadErr) {
      return NextResponse.json({ error: uploadErr.message }, { status: 400 });
    }

    const cleanFileName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    return NextResponse.json({
      storagePath: safeStoragePath,
      fileName: cleanFileName,
      mimeType: detected.mimeType,
      sizeBytes: file.size,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to upload receipt." },
      { status: 500 }
    );
  }
}
