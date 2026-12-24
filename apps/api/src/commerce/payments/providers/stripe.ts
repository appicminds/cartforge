import { createHmac, timingSafeEqual } from "node:crypto";
import { fromUnits, stripeDigits, toUnits } from "../amounts";
import {
  ProviderError,
  SignatureError,
  type OnlineProvider,
  type ProviderContext,
  type ProviderMessage,
  type SessionRequest,
} from "../provider";

const API = "https://api.stripe.com/v1";
/** Stripe rejects webhook timestamps older than this to stop replays. */
const TOLERANCE_S = 300;

function form(obj: Record<string, string | number | undefined | null>): string {
  return Object.entries(obj)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
}

async function call(ctx: ProviderContext, method: "GET" | "POST", path: string, body?: string) {
  const key = ctx.credentials.secret_key ?? "";
  if (ctx.mode === "live" ? !key.startsWith("sk_live_") : !key.startsWith("sk_test_"))
    throw new ProviderError(
      `Stripe ${ctx.mode} mode needs a ${ctx.mode === "live" ? "sk_live_" : "sk_test_"} secret key.`,
    );
  const res = await ctx.http.request(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": "2024-06-20",
    },
    body,
  });
  let json: Record<string, unknown>;
  try {
    json = JSON.parse(res.text) as Record<string, unknown>;
  } catch {
    throw new ProviderError(`Stripe answered ${res.status}.`);
  }
  if (res.status >= 400) {
    const err = json.error as { message?: string } | undefined;
    throw new ProviderError(`Stripe: ${err?.message ?? `error ${res.status}`}`);
  }
  return json;
}

/** Stripe-Signature: "t=<unix>,v1=<hex hmac of `${t}.${body}`>" (possibly several v1). */
export function verifyStripeSignature(
  raw: Buffer,
  header: string | undefined,
  secret: string,
  nowS = Math.floor(Date.now() / 1000),
): void {
  if (!header || !secret) throw new SignatureError("Missing Stripe signature");
  const parts = header.split(",").map((p) => p.split("=", 2) as [string, string]);
  const t = Number(parts.find(([k]) => k === "t")?.[1]);
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!Number.isFinite(t) || !sigs.length) throw new SignatureError("Malformed Stripe signature");
  if (Math.abs(nowS - t) > TOLERANCE_S) throw new SignatureError("Stale Stripe signature");
  const expected = createHmac("sha256", secret).update(`${t}.`).update(raw).digest();
  const ok = sigs.some((s) => {
    const got = Buffer.from(s, "hex");
    return got.length === expected.length && timingSafeEqual(got, expected);
  });
  if (!ok) throw new SignatureError("Stripe signature mismatch");
}

type Session = {
  id: string;
  url?: string;
  payment_status?: string;
  status?: string;
  amount_total?: number;
  currency?: string;
  payment_intent?: string | null;
};

const fromSession = (s: Session, external: string, source: string): ProviderMessage => ({
  reference: s.id,
  external_id: external,
  outcome: s.payment_status === "paid" ? "paid" : s.status === "expired" ? "canceled" : "pending",
  amount_minor:
    s.amount_total !== undefined && s.currency
      ? fromUnits(s.amount_total, s.currency.toUpperCase(), stripeDigits(s.currency))
      : undefined,
  currency: s.currency?.toUpperCase(),
  charge_id: s.payment_intent ?? undefined,
  evidence: { source, session: s.id, payment_status: s.payment_status, status: s.status },
});

type Intent = {
  id: string;
  object?: string;
  status?: string;
  amount?: number;
  amount_received?: number;
  currency?: string;
  client_secret?: string;
  last_payment_error?: { message?: string } | null;
};

const INTENT_ID = /^pi_[A-Za-z0-9_]+$/;

const fromIntent = (pi: Intent, external: string, source: string): ProviderMessage => {
  const outcome =
    pi.status === "succeeded"
      ? "paid"
      : pi.status === "canceled"
        ? "canceled"
        : pi.status === "requires_payment_method"
          ? "failed"
          : "pending";
  const amount = pi.status === "succeeded" ? (pi.amount_received ?? pi.amount) : pi.amount;
  return {
    reference: pi.id,
    external_id: external,
    outcome,
    amount_minor:
      amount !== undefined && pi.currency
        ? fromUnits(amount, pi.currency.toUpperCase(), stripeDigits(pi.currency))
        : undefined,
    currency: pi.currency?.toUpperCase(),
    // Refunds take the payment intent.
    charge_id: pi.id,
    ...(outcome === "failed" && {
      reason: pi.last_payment_error?.message ?? "The card payment didn't go through.",
    }),
    evidence: { source, payment_intent: pi.id, status: pi.status },
  };
};

/** A publishable key for this mode turns on paying on the store's own page. */
function publishableKey(ctx: ProviderContext): string | null {
  const pk = (ctx.credentials.publishable_key ?? "").trim();
  if (!pk) return null;
  if (ctx.mode === "live" ? !pk.startsWith("pk_live_") : !pk.startsWith("pk_test_"))
    throw new ProviderError(
      `Stripe ${ctx.mode} mode needs a ${ctx.mode === "live" ? "pk_live_" : "pk_test_"} publishable key.`,
    );
  return pk;
}

/**
 * Stripe: with a publishable key, a PaymentIntent the storefront pays with the Payment
 * Element on its own page; without one, Stripe Checkout (Stripe's hosted page). Cards,
 * Apple Pay, Google Pay… either way.
 */
/**
 * The shopper as a Stripe Customer (found by email, else created), so the payment shows their
 * name and email in the Dashboard and repeat buyers group together. Never blocks the payment.
 */
async function customerFor(ctx: ProviderContext, req: SessionRequest): Promise<string | null> {
  if (!req.email) return null;
  const details = form({
    email: req.email,
    name: req.customer_name,
    phone: req.phone,
    "address[line1]": req.shipping?.line1,
    "address[line2]": req.shipping?.line2,
    "address[city]": req.shipping?.city,
    "address[state]": req.shipping?.region,
    "address[postal_code]": req.shipping?.postal_code,
    "address[country]": req.shipping?.country,
  });
  try {
    const found = (await call(
      ctx,
      "GET",
      `/customers?${form({ email: req.email, limit: 1 })}`,
    )) as { data?: { id?: string }[] };
    const id = found.data?.[0]?.id;
    const c = (await call(ctx, "POST", id ? `/customers/${id}` : "/customers", details)) as {
      id?: string;
    };
    return typeof c.id === "string" && c.id.startsWith("cus_") ? c.id : null;
  } catch {
    return null;
  }
}

export const stripe: OnlineProvider = {
  key: "stripe",

  async createSession(ctx, req) {
    const pk = publishableKey(ctx);
    if (pk) {
      const customer = await customerFor(ctx, req);
      const ship = req.shipping;
      const pi = (await call(
        ctx,
        "POST",
        "/payment_intents",
        form({
          amount: toUnits(req.amount_minor, req.currency, stripeDigits(req.currency)),
          currency: req.currency.toLowerCase(),
          "automatic_payment_methods[enabled]": "true",
          description: req.description,
          receipt_email: req.email,
          customer,
          "shipping[name]": ship?.name,
          "shipping[phone]": ship?.phone,
          "shipping[address][line1]": ship?.line1,
          "shipping[address][line2]": ship?.line2,
          "shipping[address][city]": ship?.city,
          "shipping[address][state]": ship?.region,
          "shipping[address][postal_code]": ship?.postal_code,
          "shipping[address][country]": ship?.country,
          "metadata[order_id]": req.order_id,
          "metadata[order_number]": req.order_number,
          "metadata[payment_id]": req.payment_id,
          "metadata[customer_name]": req.customer_name,
          "metadata[customer_email]": req.email,
          "metadata[customer_phone]": req.phone,
        }),
      )) as unknown as Intent;
      if (!pi.id || !pi.client_secret) throw new ProviderError("Stripe didn't start the payment.");
      return {
        reference: pi.id,
        redirect: {
          method: "GET",
          url: req.return_url,
          fields: {},
          embedded: {
            provider: "stripe",
            publishable_key: pk,
            client_secret: pi.client_secret,
            return_url: req.return_url,
            amount_minor: req.amount_minor,
            currency: req.currency,
            email: req.email,
            wallets: {
              apple_pay: (ctx.credentials.apple_pay ?? "on") === "on",
              google_pay: (ctx.credentials.google_pay ?? "on") === "on",
            },
          },
        },
      };
    }
    const json = (await call(
      ctx,
      "POST",
      "/checkout/sessions",
      form({
        mode: "payment",
        "line_items[0][quantity]": 1,
        "line_items[0][price_data][currency]": req.currency.toLowerCase(),
        "line_items[0][price_data][unit_amount]": toUnits(
          req.amount_minor,
          req.currency,
          stripeDigits(req.currency),
        ),
        "line_items[0][price_data][product_data][name]": req.description,
        client_reference_id: req.order_id,
        customer_email: req.email,
        "metadata[order_id]": req.order_id,
        "metadata[payment_id]": req.payment_id,
        "payment_intent_data[metadata][order_id]": req.order_id,
        success_url: `${req.return_url}${req.return_url.includes("?") ? "&" : "?"}session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: req.cancel_url,
      }),
    )) as unknown as Session;
    if (!json.id || !json.url) throw new ProviderError("Stripe didn't return a checkout page.");
    return { reference: json.id, redirect: { method: "GET", url: json.url, fields: {} } };
  },

  async handleReturn(ctx, params) {
    // Paid on the store's page: Stripe adds ?payment_intent=pi_… to the return address.
    const intent = params.payment_intent;
    if (intent) {
      if (!INTENT_ID.test(intent)) throw new SignatureError("Malformed Stripe payment");
      // Never trust the redirect: ask Stripe.
      const pi = (await call(ctx, "GET", `/payment_intents/${intent}`)) as unknown as Intent;
      return { kind: "message", message: fromIntent(pi, `${pi.id}:return:${pi.status}`, "return") };
    }
    const id = params.session_id;
    if (!id || !/^cs_[A-Za-z0-9_]+$/.test(id)) throw new SignatureError("Missing Stripe session");
    // Never trust the redirect: ask Stripe.
    const s = (await call(ctx, "GET", `/checkout/sessions/${id}`)) as unknown as Session;
    return {
      kind: "message",
      message: fromSession(s, `${s.id}:return:${s.payment_status}`, "return"),
    };
  },

  async handleWebhook(ctx, raw, headers) {
    verifyStripeSignature(raw, headers["stripe-signature"], ctx.credentials.webhook_secret ?? "");
    const event = JSON.parse(raw.toString("utf8")) as {
      id: string;
      type: string;
      data: { object: Session & Intent };
    };
    const s = event.data.object;
    switch (event.type) {
      case "payment_intent.succeeded":
      case "payment_intent.payment_failed":
      case "payment_intent.canceled":
        return { message: fromIntent(s, event.id, "webhook") };
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded":
      case "checkout.session.expired":
        return { message: fromSession(s, event.id, "webhook") };
      case "checkout.session.async_payment_failed":
        return { message: { ...fromSession(s, event.id, "webhook"), outcome: "failed" } };
      default:
        return { message: null };
    }
  },

  async refund(ctx, p) {
    if (!p.charge_id) throw new ProviderError("This payment has no Stripe payment to refund.");
    const r = (await call(
      ctx,
      "POST",
      "/refunds",
      form({
        payment_intent: p.charge_id,
        amount: toUnits(p.amount_minor, p.currency, stripeDigits(p.currency)),
      }),
    )) as { id?: string; status?: string };
    if (!r.id || r.status === "failed" || r.status === "canceled")
      throw new ProviderError("Stripe couldn't refund this payment.");
    return { reference: r.id };
  },
};
