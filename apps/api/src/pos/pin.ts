import { pbkdf2Sync, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * POS PINs (docs/POS.md §4). Registers check PINs offline, so the hash goes to the
 * device: PBKDF2-SHA256 because every browser has it built in (Web Crypto). A PIN only
 * unlocks a register that is already paired; the device token is the real credential
 * and can be revoked from the admin.
 *
 * Format: "pbkdf2-sha256$<iterations>$<salt base64>$<hash base64>" (32-byte hash).
 */
export const PIN_ITERATIONS = 120_000;

export function hashPin(pin: string, iterations = PIN_ITERATIONS, salt = randomBytes(16)): string {
  const hash = pbkdf2Sync(pin, salt, iterations, 32, "sha256");
  return ["pbkdf2-sha256", iterations, salt.toString("base64"), hash.toString("base64")].join("$");
}

export function verifyPin(pin: string, stored: string): boolean {
  const [scheme, iter, salt, hash] = stored.split("$");
  if (scheme !== "pbkdf2-sha256" || !iter || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const actual = pbkdf2Sync(
    pin,
    Buffer.from(salt, "base64"),
    Number(iter),
    expected.length,
    "sha256",
  );
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
