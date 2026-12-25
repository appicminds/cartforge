import "server-only";
import { config, site } from "@/lib/config";

const TOKEN = /^[\w-]{23}\.[\w-]{22}$/;

/**
 * Tells the API a review request email was opened or clicked (docs/APPS.md §6.2). For a
 * click it answers with the review page to go to; anything unexpected gives null.
 */
export async function emailEvent(token: string, kind: "open" | "click"): Promise<string | null> {
  if (!TOKEN.test(token)) return null;
  try {
    const { storeId } = await site();
    const res = await fetch(`${config.apiUrl}/api/v1/storefront/review-email-events`, {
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
    const json = (await res.json()) as { data?: { path?: string | null } };
    const path = json.data?.path;
    // Only ever a page on this store.
    return typeof path === "string" && /^\/reviews\/write\/[\w-]+\.[\w-]+$/.test(path)
      ? path
      : null;
  } catch {
    return null;
  }
}
