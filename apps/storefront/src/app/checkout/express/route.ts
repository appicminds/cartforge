import type { NextRequest } from "next/server";
import {
  payOnPage,
  sameOrigin,
  submitExpress,
  type ExpressPayment,
  type PlaceResult,
} from "@/lib/place-order";

/** The page's JSON, checked field by field (the API validates the address itself). */
function parse(v: unknown): ExpressPayment | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  const a = (o.address ?? {}) as Record<string, unknown>;
  const s = (x: unknown, max: number) =>
    typeof x === "string" && x.trim().length <= max ? x.trim() : null;
  const p: ExpressPayment = {
    email: s(o.email, 254) ?? "",
    phone: s(o.phone, 30),
    name: s(o.name, 160) ?? "",
    address: {
      line1: s(a.line1, 200) ?? "",
      line2: s(a.line2, 200),
      city: s(a.city, 100) ?? "",
      state: s(a.state, 100),
      postal_code: s(a.postal_code, 20),
      country: (s(a.country, 2) ?? "").toUpperCase(),
    },
    shipping_method_id: s(o.shipping_method_id, 100) ?? "",
    expected_total_minor: Number.isSafeInteger(o.expected_total_minor)
      ? (o.expected_total_minor as number)
      : -1,
    idempotency_key: s(o.idempotency_key, 100) ?? "",
    terms_accepted: o.terms_accepted === true,
  };
  const ok =
    p.email &&
    /^[A-Z]{2}$/.test(p.address.country) &&
    p.shipping_method_id &&
    p.expected_total_minor >= 0 &&
    p.idempotency_key.length >= 8;
  return ok ? p : null;
}

/**
 * Express checkout (Apple Pay / Google Pay above the address form): saves what the wallet
 * shared, places the order and starts the Stripe payment the page then confirms.
 */
export async function POST(req: NextRequest): Promise<Response> {
  const json = (body: PlaceResult, status = 200) =>
    Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
  if (!sameOrigin(req)) return json({ ok: false, message: "Reload the page and try again." }, 403);
  const payment = parse(await req.json().catch(() => null));
  if (!payment)
    return json({ ok: false, message: "Your wallet didn't share everything we need." }, 400);

  const r = await submitExpress(payment);
  if (!r.ok) return json({ ok: false, ...r.state });
  return json(await payOnPage(r.order));
}
