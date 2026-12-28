import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Opens and clicks of review request emails (docs/APPS.md §6.2). The email's button goes
 * to `/e/c/<token>` on the store's own site and the email carries a 1×1 image at
 * `/e/o/<token>`; the storefront reports them to the API, which records the event and
 * answers with where to go. The token names the request and which email it was, signed
 * so it can't be made up, and the only destination is that request's review page, so
 * the click link can't be used to send people elsewhere.
 *
 * Format: base64url(16 id bytes + 1 email byte) "." base64url(first 16 bytes of HMAC-SHA256).
 */
export type TrackedEmail = "request" | "reminder";

const sign = (secret: string, payload: Buffer) =>
  createHmac("sha256", secret).update("review-email:").update(payload).digest().subarray(0, 16);

export function emailTrackToken(secret: string, requestId: string, email: TrackedEmail): string {
  const payload = Buffer.concat([
    Buffer.from(requestId.replace(/-/g, ""), "hex"),
    Buffer.from([email === "reminder" ? 1 : 0]),
  ]);
  return `${payload.toString("base64url")}.${sign(secret, payload).toString("base64url")}`;
}

export function readEmailTrackToken(
  secret: string,
  token: string,
): { requestId: string; email: TrackedEmail } | null {
  const m = /^([A-Za-z0-9_-]{23})\.([A-Za-z0-9_-]{22})$/.exec(token);
  if (!m) return null;
  const payload = Buffer.from(m[1]!, "base64url");
  if (payload.length !== 17 || payload[16]! > 1) return null;
  const given = Buffer.from(m[2]!, "base64url");
  const want = sign(secret, payload);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
  const hex = payload.subarray(0, 16).toString("hex");
  return {
    requestId: `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`,
    email: payload[16] === 1 ? "reminder" : "request",
  };
}
