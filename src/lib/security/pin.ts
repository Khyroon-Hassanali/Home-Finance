import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

export const MAX_PIN_ATTEMPTS = 5;
export const LOCKOUT_MINUTES = 15;

export function isPinValidFormat(pin: string): boolean {
  return /^\d{4,8}$/.test(pin);
}

export function hashPin(pin: string): { hash: string; salt: string } {
  if (!isPinValidFormat(pin)) {
    throw new Error("PIN must be 4 to 8 digits.");
  }
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(pin, salt, 64).toString("hex");
  return { hash, salt };
}

export function verifyPin(pin: string, expectedHash: string, salt: string): boolean {
  if (!isPinValidFormat(pin) || !expectedHash || !salt) return false;
  try {
    const derived = scryptSync(pin, salt, 64);
    const expected = Buffer.from(expectedHash, "hex");
    if (derived.length !== expected.length) return false;
    return timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
