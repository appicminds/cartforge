import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * The link in a review-request email: the request id and a signature over it,
 * so nothing secret is stored and the reminder can carry the same link. Only
 * this server (SESSION_SECRET) can make one. Expiry and unsubscribes live on
 * the request row, so a link can still be refused after it was made.
 *
 * Format: base64url(16 id bytes) "." base64url(first 16 bytes of HMAC-SHA256).
 */
const sign = (secret: string, id: string) =>
  createHmac("sha256", secret).update(`review-request:${id}`).digest().subarray(0, 16);

export function reviewRequestToken(secret: string, id: string): string {
  const bytes = Buffer.from(id.replace(/-/g, ""), "hex");
  return `${bytes.toString("base64url")}.${sign(secret, id).toString("base64url")}`;
}

/** The request id the token was made for, or null when it is malformed or forged. */
export function readReviewRequestToken(secret: string, token: string): string | null {
  const m = /^([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{22})$/.exec(token);
  if (!m) return null;
  const hex = Buffer.from(m[1]!, "base64url").toString("hex");
  if (hex.length !== 32) return null;
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  const given = Buffer.from(m[2]!, "base64url");
  const want = sign(secret, id);
  return given.length === want.length && timingSafeEqual(given, want) ? id : null;
}
