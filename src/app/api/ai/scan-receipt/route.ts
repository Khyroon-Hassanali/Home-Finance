import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { checkRateLimit, rateLimitResponse } from "@/lib/security/rate-limit";

const ALLOWED_MIME_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);
const MAX_FILE_BYTES = 5 * 1024 * 1024;

export interface ScannedReceiptData {
  amount: number | null;
  currency: string | null;
  merchant_name: string | null;
  description: string | null;
  category: string | null;
  date: string | null;
}

const EXTRACTION_PROMPT = `Extract the purchase details from this receipt image and return ONLY a single valid JSON object with these exact keys:
{
  "amount": number or null (grand total paid, numeric only, no commas or currency symbols),
  "currency": string or null (ISO 3-letter code e.g. TZS, USD, EUR, GBP, KES),
  "merchant_name": string or null (store or vendor name),
  "description": string or null (concise summary of items, max 60 chars),
  "category": string or null (one of: Groceries, Dining, Transport, Utilities, Health, Shopping, Fuel, Housing, Entertainment, Other),
  "date": string or null (YYYY-MM-DD if visible)
}
If any field is unreadable or absent, use null. Do not wrap in markdown or add explanation.`;

function parseAiJson(raw: string): ScannedReceiptData | null {
  const cleaned = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();
  const match = cleaned.match(/\{[\s\S]*\}/);
  if (!match) return null;
  try {
    const parsed = JSON.parse(match[0]) as Record<string, unknown>;
    const amtNum =
      typeof parsed.amount === "number"
        ? parsed.amount
        : typeof parsed.amount === "string"
          ? Number(parsed.amount.replace(/[^0-9.]/g, ""))
          : NaN;
    return {
      amount: Number.isFinite(amtNum) && amtNum > 0 ? amtNum : null,
      currency:
        typeof parsed.currency === "string" && /^[A-Za-z]{3}$/.test(parsed.currency.trim())
          ? parsed.currency.trim().toUpperCase()
          : null,
      merchant_name:
        typeof parsed.merchant_name === "string" && parsed.merchant_name.trim()
          ? parsed.merchant_name.trim().slice(0, 80)
          : null,
      description:
        typeof parsed.description === "string" && parsed.description.trim()
          ? parsed.description.trim().slice(0, 120)
          : null,
      category:
        typeof parsed.category === "string" && parsed.category.trim()
          ? parsed.category.trim().slice(0, 40)
          : null,
      date:
        typeof parsed.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(parsed.date.trim())
          ? parsed.date.trim()
          : null,
    };
  } catch {
    return null;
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

    const rl = checkRateLimit(`scan-receipt:${user.id}`, { limit: 15, windowMs: 60_000 });
    if (!rl.allowed) return rateLimitResponse(rl.retryAfterSeconds);

    const formData = await request.formData();
    const file = formData.get("file");
    const householdId = String(formData.get("householdId") ?? "").trim();

    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Receipt image file is required." }, { status: 400 });
    }

    if (!ALLOWED_MIME_TYPES.has(file.type)) {
      return NextResponse.json(
        { error: "Only JPG, PNG, or WebP images can be scanned." },
        { status: 400 }
      );
    }

    if (file.size > MAX_FILE_BYTES) {
      return NextResponse.json(
        { error: "Receipt image must be 5 MB or smaller." },
        { status: 400 }
      );
    }

    if (householdId) {
      const { data: member } = await supabase
        .from("household_members")
        .select("id")
        .eq("household_id", householdId)
        .eq("user_id", user.id)
        .eq("status", "active")
        .maybeSingle();

      if (!member) {
        return NextResponse.json({ error: "Unauthorized household access." }, { status: 403 });
      }
    }

    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    const openaiKey = process.env.OPENAI_API_KEY?.trim();

    if (!geminiKey && !openaiKey) {
      return NextResponse.json({
        configured: false,
        message:
          "AI receipt scanning is ready — add GEMINI_API_KEY or OPENAI_API_KEY in Vercel Environment Variables to enable automatic extraction.",
      });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const base64 = buffer.toString("base64");

    let rawText = "";
    let provider: "gemini" | "openai" = "gemini";

    if (geminiKey) {
      provider = "gemini";
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            signal: controller.signal,
            body: JSON.stringify({
              contents: [
                {
                  parts: [
                    { text: EXTRACTION_PROMPT },
                    { inlineData: { mimeType: file.type, data: base64 } },
                  ],
                },
              ],
              generationConfig: {
                temperature: 0.1,
                responseMimeType: "application/json",
              },
            }),
          }
        );

        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`Gemini error (${res.status}): ${errText.slice(0, 200)}`);
        }

        const json = (await res.json()) as {
          candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        };
        rawText = json.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
      } finally {
        clearTimeout(timeout);
      }
    } else if (openaiKey) {
      provider = "openai";
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 15_000);
      try {
        const res = await fetch("https://api.openai.com/v1/chat/completions", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${openaiKey}`,
          },
          signal: controller.signal,
          body: JSON.stringify({
            model: "gpt-4o-mini",
            temperature: 0.1,
            response_format: { type: "json_object" },
            messages: [
              {
                role: "user",
                content: [
                  { type: "text", text: EXTRACTION_PROMPT },
                  {
                    type: "image_url",
                    image_url: { url: `data:${file.type};base64,${base64}` },
                  },
                ],
              },
            ],
          }),
        });

        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`OpenAI error (${res.status}): ${errText.slice(0, 200)}`);
        }

        const json = (await res.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        rawText = json.choices?.[0]?.message?.content ?? "";
      } finally {
        clearTimeout(timeout);
      }
    }

    const extracted = parseAiJson(rawText);
    if (!extracted) {
      return NextResponse.json(
        {
          configured: true,
          provider,
          error: "Could not read structured details from this receipt image. Please enter them manually.",
        },
        { status: 422 }
      );
    }

    return NextResponse.json({
      configured: true,
      provider,
      data: extracted,
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : "Failed to scan receipt.",
      },
      { status: 500 }
    );
  }
}
