import "server-only";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cartToken, commerce, forgetCart, type ApiFailure, LAST_ORDER_COOKIE } from "./commerce";
import type { AddressInput, CheckoutUpdateInput, FormState } from "./commerce-types";

export const str = (fd: FormData, k: string) => {
  const v = fd.get(k);
  return typeof v === "string" ? v.trim() : "";
};

export function address(fd: FormData, prefix: string): AddressInput {
  const f = (k: string) => str(fd, `${prefix}.${k}`) || null;
  return {
    first_name: f("first_name"),
    last_name: str(fd, `${prefix}.last_name`),
    company: f("company"),
    address1: str(fd, `${prefix}.address1`),
    address2: f("address2"),
    city: str(fd, `${prefix}.city`),
    region: f("region"),
    postal_code: f("postal_code"),
    country: str(fd, `${prefix}.country`),
    phone: f("phone"),
  };
}

function failure(r: ApiFailure): FormState {
  if (r.code === "CART_NOT_FOUND" || r.code === "CHECKOUT_COMPLETED") redirect("/cart");
  const errors: Record<string, string> = {};
  for (const f of r.fields) errors[f.path] ??= f.message;
  return { message: r.fields.length ? "Please check the highlighted fields." : r.message, errors };
}

export async function patch(body: CheckoutUpdateInput): Promise<FormState | null> {
  const token = await cartToken();
  if (!token) redirect("/cart");
  const r = await commerce.updateCheckout(token, body);
  return r.ok ? null : failure(r);
}

type Placed = Extract<Awaited<ReturnType<typeof commerce.complete>>, { ok: true }>["data"];

/**
 * Step 3's form → the checkout (payment, billing, custom fields, terms), then the order.
 * Shared by the form action and the on-page card/wallet payment.
 */
export async function submitOrder(
  fd: FormData,
): Promise<{ ok: true; order: Placed } | { ok: false; state: FormState }> {
  const token = await cartToken();
  if (!token) redirect("/cart");
  const method = str(fd, "payment_method");
  const body: CheckoutUpdateInput = {
    // Card, Apple Pay and Google Pay are all Stripe ("stripe:apple_pay"…).
    payment_method: (method.startsWith("stripe:") ? "stripe" : method) || null,
    terms_accepted: fd.get("terms") === "on",
  };
  if (fd.get("ships") === "1") {
    const same = fd.get("billing") !== "different";
    body.billing_same_as_shipping = same;
    if (!same) body.billing_address = address(fd, "billing_address");
  }
  const custom: Record<string, string | boolean> = {};
  for (const [k, v] of fd.entries()) {
    if (k.startsWith("custom.") && typeof v === "string") custom[k.slice(7)] = v;
  }
  for (const k of String(fd.get("custom_checkboxes") ?? "")
    .split(",")
    .filter(Boolean))
    custom[k] = fd.get(`custom.${k}`) === "on";
  if (Object.keys(custom).length || fd.has("custom_checkboxes")) body.custom_fields = custom;

  const err = await patch(body);
  if (err) return { ok: false, state: err };

  const key = str(fd, "idempotency_key");
  const expected = Number.parseInt(str(fd, "expected_total"), 10);
  const r = await commerce.complete(token, key, Number.isFinite(expected) ? expected : 0);
  if (!r.ok) {
    revalidatePath("/checkout"); // show the current totals
    if (r.code === "CHECKOUT_CHANGED")
      return {
        ok: false,
        state: {
          message: "Your order total changed. Please review it and place your order again.",
        },
      };
    return { ok: false, state: failure(r) };
  }
  return { ok: true, order: r.data };
}

/** The cart is done; keep the order's key in this browser for the trip to pay and back. */
export async function rememberOrder(order: { order_id: string; access_key: string }) {
  await forgetCart();
  (await cookies()).set(LAST_ORDER_COOKIE, `${order.order_id}.${order.access_key}`, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 24 * 60 * 60,
  });
}

/** What the on-page card / wallet payment gets back after placing the order. */
export type PlaceResult =
  | { ok: false; message?: string; errors?: Record<string, string> }
  | { ok: true; order_url: string; next: string }
  | { ok: true; order_url: string; client_secret: string; return_url: string };

/** Same site only: a form on another site must not place orders with this cart. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (!origin) return false;
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** A placed order → how the page pays it: Stripe on the page, else the pay page. */
export async function payOnPage(order: Placed): Promise<PlaceResult> {
  await rememberOrder(order);
  const target = `${order.order_id}?key=${encodeURIComponent(order.access_key)}`;
  const order_url = `/orders/${target}`;
  if (!order.pay_online) return { ok: true, order_url, next: order_url };
  const pay = await commerce.startPayment(order.order_id, order.access_key);
  const embedded = pay.ok ? pay.data.embedded : undefined;
  // Anything else (Stripe's own page, or a hiccup): the pay page sorts it out.
  if (!embedded) return { ok: true, order_url, next: `/checkout/pay/${target}` };
  return {
    ok: true,
    order_url,
    client_secret: embedded.client_secret,
    return_url: embedded.return_url,
  };
}

/** A wallet's "Ada Lovelace" → first and last name (one word: the last name). */
function splitName(name: string | null | undefined): { first: string | null; last: string } {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return { first: null, last: parts[0] ?? "" };
  return { first: parts.slice(0, -1).join(" "), last: parts.at(-1)! };
}

export interface ExpressPayment {
  email: string;
  phone: string | null;
  name: string;
  address: {
    line1: string;
    line2: string | null;
    city: string;
    state: string | null;
    postal_code: string | null;
    country: string;
  };
  shipping_method_id: string;
  expected_total_minor: number;
  idempotency_key: string;
  /** Shown "by paying you agree to the terms" under the wallet buttons. */
  terms_accepted: boolean;
}

/**
 * Express checkout: the wallet sheet's details onto the checkout (contact, delivery address,
 * delivery option, Stripe), then the order.
 */
export async function submitExpress(
  p: ExpressPayment,
): Promise<{ ok: true; order: Placed } | { ok: false; state: FormState }> {
  const token = await cartToken();
  if (!token) redirect("/cart");
  const { first, last } = splitName(p.name);
  const err = await patch({
    email: p.email,
    phone: p.phone || null,
    shipping_address: {
      first_name: first,
      last_name: last,
      company: null,
      address1: p.address.line1,
      address2: p.address.line2 || null,
      city: p.address.city,
      region: p.address.state || null,
      postal_code: p.address.postal_code || null,
      country: p.address.country,
      phone: p.phone || null,
    },
    shipping_method_id: p.shipping_method_id,
    billing_same_as_shipping: true,
    payment_method: "stripe",
    ...(p.terms_accepted && { terms_accepted: true }),
  });
  if (err) return { ok: false, state: err };
  const r = await commerce.complete(token, p.idempotency_key, p.expected_total_minor);
  if (!r.ok) {
    revalidatePath("/checkout");
    if (r.code === "CHECKOUT_CHANGED")
      return { ok: false, state: { message: "Your order total changed. Please try again." } };
    return { ok: false, state: failure(r) };
  }
  return { ok: true, order: r.data };
}
