import type { NextRequest } from "next/server";
import { commerce } from "@/lib/commerce";
import { rememberOrder, submitOrder } from "@/lib/place-order";

/** What the on-page card / wallet payment gets back after placing the order. */
export type PlaceResult =
  | { ok: false; message?: string; errors?: Record<string, string> }
  | { ok: true; order_url: string; next: string }
  | { ok: true; order_url: string; client_secret: string; return_url: string };

/** Same site only: a form on another site must not place orders with this cart. */
function sameOrigin(req: NextRequest): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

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
  const { order } = r;
  await rememberOrder(order);
  const target = `${order.order_id}?key=${encodeURIComponent(order.access_key)}`;
  const order_url = `/orders/${target}`;
  if (!order.pay_online) return json({ ok: true, order_url, next: order_url });

  const pay = await commerce.startPayment(order.order_id, order.access_key);
  const embedded = pay.ok ? pay.data.embedded : undefined;
  // Anything else (Stripe's own page, or a hiccup): the pay page sorts it out.
  if (!embedded) return json({ ok: true, order_url, next: `/checkout/pay/${target}` });
  return json({
    ok: true,
    order_url,
    client_secret: embedded.client_secret,
    return_url: embedded.return_url,
  });
}
