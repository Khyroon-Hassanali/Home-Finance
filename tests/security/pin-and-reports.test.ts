import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { hashPin, isPinValidFormat, verifyPin } from "@/lib/security/pin";
import { sanitizeCsvCell, serializeCsv } from "@/lib/reports/generator";

function walkFiles(dir: string): string[] {
  const results: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(ts|tsx|js|jsx|mjs)$/.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

describe("Security: scrypt App PIN", () => {
  it("validates 4–8 digit PIN format strictly", () => {
    expect(isPinValidFormat("1234")).toBe(true);
    expect(isPinValidFormat("12345678")).toBe(true);
    expect(isPinValidFormat("123")).toBe(false);
    expect(isPinValidFormat("123456789")).toBe(false);
    expect(isPinValidFormat("12ab")).toBe(false);
  });

  it("hashes with unique random salts and verifies in constant time", () => {
    const a = hashPin("4829");
    const b = hashPin("4829");
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
    expect(a.hash).not.toContain("4829");

    expect(verifyPin("4829", a.hash, a.salt)).toBe(true);
    expect(verifyPin("4828", a.hash, a.salt)).toBe(false);
    expect(verifyPin("4829", b.hash, a.salt)).toBe(false);
  });
});

describe("Security: CSV Export & Formula Injection Neutralization", () => {
  it("neutralizes dangerous leading characters and quotes RFC-4180 fields", () => {
    expect(sanitizeCsvCell("=SUM(A1:A2)")).toBe("'=SUM(A1:A2)");
    expect(sanitizeCsvCell("+cmd|' /C calc'!A0")).toBe("'+cmd|' /C calc'!A0");
    expect(sanitizeCsvCell("@HYPERLINK")).toBe("'@HYPERLINK");
    expect(sanitizeCsvCell("Hello, \"World\"")).toBe("\"Hello, \"\"World\"\"\"");
    expect(sanitizeCsvCell(125000)).toBe("125000");

    const csv = serializeCsv(
      ["Merchant", "Amount"],
      [
        ["=1+1", 5000],
        ["Shoppers, Plaza", 78000],
      ]
    );
    expect(csv).toBe("Merchant,Amount\r\n'=1+1,5000\r\n\"Shoppers, Plaza\",78000");
  });
});

describe("Security: Client Bundle Secret Isolation", () => {
  it("never exposes SUPABASE_SERVICE_ROLE_KEY or createServiceRoleClient inside any 'use client' file", () => {
    const srcFiles = walkFiles(path.resolve(process.cwd(), "src"));
    const violations: string[] = [];

    for (const file of srcFiles) {
      const content = readFileSync(file, "utf8");
      const firstLines = content.slice(0, 120);
      const isClient = /["']use client["']/.test(firstLines);
      if (isClient) {
        if (
          content.includes("SUPABASE_SERVICE_ROLE_KEY") ||
          content.includes("createServiceRoleClient")
        ) {
          violations.push(path.relative(process.cwd(), file));
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
