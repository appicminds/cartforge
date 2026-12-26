import "server-only";
import { config, site } from "@/lib/config";

const TOKEN = /^[a-f0-9]{32}$/;
const PATH = /^\/(products\/[A-Za-z0-9][A-Za-z0-9-]{0,254}|wishlist)$/;

/**
 * Tells the API a Wishlist email was opened or clicked. For a click it answers with
 * the page to go to (the product, or the wishlist); anything unexpected gives null.
 */
export async function wishlistEmailEvent(
  token: string,
  kind: "open" | "click",
): Promise<string | null> {
  if (!TOKEN.test(token)) return null;
  try {
    const { storeId } = await site();
    const res = await fetch(`${config.apiUrl}/api/v1/storefront/wishlist/email-events`, {
      method: "POST",
      headers: {
        "X-Store-Id": storeId,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ token, kind }),
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return null;
    const path = ((await res.json()) as { data?: { path?: unknown } }).data?.path;
    // Only ever a page on this store.
    return typeof path === "string" && PATH.test(path) ? path : null;
  } catch {
    return null;
  }
}
