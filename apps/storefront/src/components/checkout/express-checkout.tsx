"use client";

import { useEffect, useRef, useState } from "react";
import {
  loadStripe,
  type StripeExpressCheckoutElementConfirmEvent,
  type StripeExpressCheckoutElementShippingAddressChangeEvent,
  type StripeExpressCheckoutElementShippingRateChangeEvent,
} from "@stripe/stripe-js";
import { expressQuote } from "@/app/actions/checkout";
import type { PlaceResult } from "@/app/checkout/place/route";
import type { CheckoutView, ShippingOption } from "@/lib/commerce-types";
import { walletAppearance, storeFonts } from "./stripe-payment";

/** A delivery option with the order total it makes; `amount`s are in Stripe's units. */
type Quote = ShippingOption & { total_minor: number; amount: number; shipping_amount: number };

/** One of our delivery options as the wallet sheet lists it. */
function toRate(q: Quote) {
  const days = (n: number | null | undefined) =>
    n == null ? undefined : { unit: "business_day" as const, value: Math.max(1, n) };
  const min = days(q.estimate?.min_days);
  const max = days(q.estimate?.max_days);
  return {
    id: q.id,
    displayName: q.name,
    amount: q.shipping_amount,
    ...(min || max
      ? { deliveryEstimate: { ...(min && { minimum: min }), ...(max && { maximum: max }) } }
      : {}),
  };
}

function paidUrl(returnUrl: string, intentId: string): string {
  const u = new URL(returnUrl, window.location.href);
  u.searchParams.set("payment_intent", intentId);
  return u.toString();
}

/**
 * Apple Pay / Google Pay above the address form. The wallet sheet shares the shopper's name,
 * email, phone and delivery address; the sheet lists the store's delivery options with live
 * prices and the order total; paying places the order and confirms it with Stripe.
 * Hidden on devices with neither wallet.
 */
export function ExpressCheckout({
  view,
  startCountry,
  onMessage,
}: {
  view: CheckoutView;
  startCountry?: string;
  onMessage: (message: string | null) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(false);
  const config = view.stripe!;
  const phoneMode = view.phone_mode;
  const countries = view.shipping_countries;
  const onMessageRef = useRef(onMessage);
  onMessageRef.current = onMessage;

  useEffect(() => {
    let gone = false;
    let destroy: (() => void) | undefined;
    const quotes = { list: [] as Quote[], picked: null as Quote | null };
    const key = crypto.randomUUID();

    (async () => {
      const s = await loadStripe(config.publishable_key);
      if (gone || !s || !box.current) return;
      // Delivery options for the country checkout starts on, for the sheet's first view.
      const first =
        startCountry && (await expressQuote({ country: startCountry, region: null, city: null }));
      if (gone) return;
      if (first && first.length) {
        quotes.list = first;
        quotes.picked = first[0]!;
      }
      const els = s.elements({
        mode: "payment",
        amount: quotes.picked?.amount ?? config.amount,
        currency: config.currency,
        appearance: walletAppearance(),
        fonts: storeFonts(),
      });
      const ece = els.create("expressCheckout", {
        paymentMethods: {
          applePay: config.wallets?.apple_pay === false ? "never" : "auto",
          googlePay: config.wallets?.google_pay === false ? "never" : "auto",
          link: "never",
          paypal: "never",
          amazonPay: "never",
          klarna: "never",
        },
        buttonType: { applePay: "plain", googlePay: "plain" },
        buttonHeight: 48,
        layout: { maxColumns: 2, maxRows: 1, overflow: "never" },
      });
      ece.on("ready", (e) => {
        const a = e.availablePaymentMethods;
        setAvailable(!!(a?.applePay || a?.googlePay));
      });
      ece.on("click", (e) => {
        onMessageRef.current(null);
        e.resolve({
          emailRequired: true,
          phoneNumberRequired: phoneMode !== "hidden",
          shippingAddressRequired: true,
          ...(countries && { allowedShippingCountries: countries }),
          ...(quotes.list.length && { shippingRates: quotes.list.map((q) => toRate(q)) }),
        });
      });
      ece.on(
        "shippingaddresschange",
        async (e: StripeExpressCheckoutElementShippingAddressChangeEvent) => {
          const a = e.address;
          const list = await expressQuote({
            country: (a.country ?? "").toUpperCase(),
            region: a.state || null,
            city: a.city || null,
          });
          if (!list?.length) return e.reject();
          quotes.list = list;
          quotes.picked = list[0]!;
          els.update({ amount: list[0]!.amount });
          e.resolve({ shippingRates: list.map((q) => toRate(q)) });
        },
      );
      ece.on("shippingratechange", (e: StripeExpressCheckoutElementShippingRateChangeEvent) => {
        const q = quotes.list.find((x) => x.id === e.shippingRate.id);
        if (!q) return e.reject();
        quotes.picked = q;
        els.update({ amount: q.amount });
        e.resolve();
      });
      ece.on("confirm", async (e: StripeExpressCheckoutElementConfirmEvent) => {
        const fail = (message: string) => {
          e.paymentFailed({ reason: "fail", message });
          onMessageRef.current(message);
        };
        const sub = await els.submit();
        if (sub.error) return fail(sub.error.message ?? "The payment didn't go through.");
        const ship = e.shippingAddress;
        const picked = quotes.list.find((q) => q.id === e.shippingRate?.id) ?? quotes.picked;
        if (!ship?.address || !picked) return fail("Choose a delivery address and option.");
        let r: PlaceResult;
        try {
          const res = await fetch("/checkout/express", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              email: e.billingDetails?.email ?? "",
              phone: e.billingDetails?.phone ?? null,
              name: ship.name || e.billingDetails?.name || "",
              address: {
                line1: ship.address.line1 ?? "",
                line2: ship.address.line2 ?? null,
                city: ship.address.city ?? "",
                state: ship.address.state ?? null,
                postal_code: ship.address.postal_code ?? null,
                country: ship.address.country ?? "",
              },
              shipping_method_id: picked.id,
              expected_total_minor: picked.total_minor,
              idempotency_key: key,
              // The line under the buttons says paying this way accepts the terms.
              terms_accepted: !!view.terms?.required,
            }),
          });
          if (res.redirected) return window.location.assign(res.url);
          r = (await res.json()) as PlaceResult;
        } catch {
          return fail("We couldn't reach the store. Check your connection.");
        }
        if (!r.ok) {
          const first = r.errors && Object.values(r.errors)[0];
          return fail(first ?? r.message ?? "We couldn't place your order.");
        }
        if ("next" in r) return window.location.assign(r.next);
        const paid = await s.confirmPayment({
          elements: els,
          clientSecret: r.client_secret,
          confirmParams: { return_url: r.return_url },
          redirect: "if_required",
        });
        if (paid.error) {
          // The order is placed and waiting: paying again happens on its page.
          fail(paid.error.message ?? "The payment didn't go through.");
          return window.location.assign(r.order_url);
        }
        window.location.assign(paidUrl(r.return_url, paid.paymentIntent.id));
      });
      ece.mount(box.current);
      destroy = () => ece.destroy();
    })().catch(() => setAvailable(false));

    return () => {
      gone = true;
      destroy?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- set up once per page
  }, []);

  return (
    <section
      aria-labelledby="express-h"
      className={available ? "flex flex-col gap-4" : "hidden"}
      data-testid="express-checkout"
    >
      <h2 id="express-h" className="sf-co-h">
        Express checkout
      </h2>
      <div ref={box} />
      {view.terms && (view.terms.required || view.terms.url) && (
        <p className="text-sm text-muted">
          By paying with Apple Pay or Google Pay, you agree to our{" "}
          {view.terms.url ? (
            <a
              href={view.terms.url}
              target="_blank"
              rel="noopener noreferrer"
              className="sf-link text-ink"
            >
              terms and conditions
            </a>
          ) : (
            "terms and conditions"
          )}
          .
        </p>
      )}
      <div className="flex items-center gap-4 text-sm text-muted" aria-hidden>
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>
    </section>
  );
}
