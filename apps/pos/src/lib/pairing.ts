/**
 * Pairing codes (docs/POS.md §2): 8 characters shown in the admin, typed on the device.
 * The alphabet leaves out look-alikes (0/O, 1/I/L) so codes survive being read aloud.
 */
export const PAIRING_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const PAIRING_LENGTH = 8;

/** Uppercases and drops spaces and dashes; null if it can't be a code. */
export function normalizePairingCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  if (code.length !== PAIRING_LENGTH) return null;
  return [...code].every((c) => PAIRING_ALPHABET.includes(c)) ? code : null;
}

/** "ABCD2345" → "ABCD-2345", as the admin shows it. */
export function formatPairingCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}
