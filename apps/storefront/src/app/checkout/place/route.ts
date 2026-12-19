import type { NextRequest } from "next/server";
import { payOnPage, sameOrigin, submitOrder, type PlaceResult } from "@/lib/place-order";

export type { PlaceResult } from "@/lib/place-order";

/**
 * Places the order for a card or wallet payment made on the checkout page, and starts the
 * Stripe payment. A route (not a server action) so the page stays as it is while the
 * shopper pays: a server action that sets cookies re-renders the page, and the cart is
 * gone by then.
 */
export async function POST(req: NextRequest): Promise<Response> {
  const json = (body: PlaceResult, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!sameOrigin(req)) return json({ ok: false, message: "Reload the page and try again." }, 403);

  const r = await submitOrder(await req.formData());
  if (!r.ok) return json({ ok: false, ...r.state });
  return json(await payOnPage(r.order));
}
