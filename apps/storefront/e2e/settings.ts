import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** A setting the API runs with: the environment, else the repo's .env, else `fallback`. */
export function setting(name: string, fallback: string): string {
  if (process.env[name]) return process.env[name]!;
  try {
    const line = readFileSync(join(__dirname, "../../../.env"), "utf8")
      .split("\n")
      .find((l) => l.startsWith(`${name}=`));
    if (line) return line.slice(name.length + 1).trim();
  } catch {
    // no .env
  }
  return fallback;
}

/** The cron endpoints' secret. playwright.config passes the same value to an API it starts. */
export const CRON_SECRET = setting("CRON_SECRET", "e2e-only-cron-secret-0123456789");

const DATABASE_URL = setting(
  "DATABASE_URL",
  "postgresql://cartforge:cartforge@localhost:5432/cartforge",
);

/** Runs SQL on the test database (to move dates, or read what has no API). */
export const sql = (q: string) =>
  execFileSync("psql", [DATABASE_URL.replace(/\?.*$/, ""), "-qtAc", q], {
    encoding: "utf8",
  }).trim();

/** A review-request link token, signed as the API does (store-apps/reviews/api/review-token.ts). */
export function reviewToken(id: string) {
  const sig = createHmac("sha256", setting("SESSION_SECRET", ""))
    .update(`review-request:${id}`)
    .digest()
    .subarray(0, 16);
  return `${Buffer.from(id.replace(/-/g, ""), "hex").toString("base64url")}.${sig.toString("base64url")}`;
}

/** A review email's open/click token, signed as the API does (store-apps/reviews/api/review-email-tracking.ts). */
export function emailTrackToken(id: string, email: "request" | "reminder" = "request") {
  const payload = Buffer.concat([
    Buffer.from(id.replace(/-/g, ""), "hex"),
    Buffer.from([email === "reminder" ? 1 : 0]),
  ]);
  const sig = createHmac("sha256", setting("SESSION_SECRET", ""))
    .update("review-email:")
    .update(payload)
    .digest()
    .subarray(0, 16);
  return `${payload.toString("base64url")}.${sig.toString("base64url")}`;
}
