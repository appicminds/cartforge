import { config, site } from "@/lib/config";

export const dynamic = "force-dynamic";

/**
 * The Reviews app's Google Shopping feed (Settings → Collecting): the API's XML as it is,
 * for Merchant Center. Not found while the store has the feed turned off.
 */
export async function GET() {
  const { storeId } = await site();
  const res = await fetch(`${config.apiUrl}/api/v1/storefront/reviews/google-feed.xml`, {
    headers: { "X-Store-Id": storeId, Accept: "application/xml" },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!res?.ok)
    return new Response("Not found", {
      status: res?.status === 404 ? 404 : 503,
      headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
    });
  return new Response(await res.text(), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
      "X-Robots-Tag": "noindex",
    },
  });
}
