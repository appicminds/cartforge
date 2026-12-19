"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  loadStripe,
  type Stripe,
  type StripeCardNumberElement,
  type StripeElementStyle,
  type StripeExpressCheckoutElementConfirmEvent,
} from "@stripe/stripe-js";
import type { PlaceResult } from "@/app/checkout/place/route";
import type { AddressInput, CheckoutView, FormState } from "@/lib/commerce-types";
import { cssVar, storeFonts, walletAppearance } from "./stripe-payment";
import { Icon } from "@/components/theme/icons";

export type Wallet = "apple_pay" | "google_pay";
export const WALLETS: { key: Wallet; label: string; stripe: "applePay" | "googlePay" }[] = [
  { key: "apple_pay", label: "Apple Pay", stripe: "applePay" },
  { key: "google_pay", label: "Google Pay", stripe: "googlePay" },
];

type Config = NonNullable<CheckoutView["stripe"]>;
type CardPart = "number" | "expiry" | "cvc";
/** An order placed but not paid yet: paying again reuses it (no second order). */
interface Pending {
  client_secret: string;
  return_url: string;
  order_url: string;
}

/**
 * A colour at an opacity, as plain rgba(): Stripe's fields don't read color-mix(), so the
 * placeholder matches the other fields' (muted at 75%, as in globals.css) this way.
 */
function faded(color: string, alpha: number): string {
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx) return color;
  ctx.fillStyle = color;
  const hex = /^#([0-9a-f]{6})$/i.exec(ctx.fillStyle)?.[1];
  if (!hex) return color;
  const n = parseInt(hex, 16);
  return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

/** Card fields drawn by Stripe, in the theme's colours and font. */
function cardStyle(): StripeElementStyle {
  return {
    base: {
      color: cssVar("--sf-text", "#111111"),
      fontFamily: cssVar("--sf-font-body", "system-ui, sans-serif"),
      fontSize: "16px",
      "::placeholder": { color: faded(cssVar("--sf-muted", "#6b6b6b"), 0.75) },
    },
    invalid: { color: "#d92d20", iconColor: "#d92d20" },
  };
}

/** Where Stripe's own return trip would land, with the payment to check. */
function paidUrl(returnUrl: string, intentId: string): string {
  const u = new URL(returnUrl, window.location.href);
  u.searchParams.set("payment_intent", intentId);
  return u.toString();
}

/**
 * Stripe paid on the checkout page itself: card fields, Apple Pay and Google Pay.
 * Card details go from the shopper's browser straight to Stripe; this store only ever
 * sees Stripe's payment id. The order is placed first (as for every online payment),
 * then paid; a declined card can be retried on the same order.
 */
export function useStripeInline({
  config,
  email,
  phone,
  address,
  form,
  onState,
}: {
  config: Config | null | undefined;
  email: string | null;
  phone?: string | null;
  /** The billing address (or the shipping one when they're the same). */
  address?: AddressInput | null;
  form: React.RefObject<HTMLFormElement | null>;
  onState: (s: FormState) => void;
}) {
  const stripe = useRef<Stripe | null>(null);
  const card = useRef<StripeCardNumberElement | null>(null);
  const mounts = useRef<Partial<Record<CardPart | Wallet, HTMLDivElement | null>>>({});
  const pending = useRef<Pending | null>(null);
  const [ready, setReady] = useState(false);
  const [wallets, setWallets] = useState<Record<Wallet, boolean>>({
    apple_pay: false,
    google_pay: false,
  });
  const [complete, setComplete] = useState<Record<CardPart, boolean>>({
    number: false,
    expiry: false,
    cvc: false,
  });
  const [cardError, setCardError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [placed, setPlaced] = useState<string | null>(null);
  const onStateRef = useRef(onState);
  onStateRef.current = onState;

  /** Places the order (once) and answers how to pay it, or null after showing the problem. */
  const place = useCallback(async (): Promise<Pending | null> => {
    if (pending.current) return pending.current;
    if (!form.current) return null;
    const fd = new FormData(form.current);
    fd.set("payment_method", "stripe");
    let r: PlaceResult;
    try {
      const res = await fetch("/checkout/place", { method: "POST", body: fd });
      // The cart is gone (placed in another tab…): the server sent us to the cart.
      if (res.redirected) {
        window.location.assign(res.url);
        return null;
      }
      r = (await res.json()) as PlaceResult;
    } catch {
      onStateRef.current({ message: "We couldn't reach the store. Check your connection." });
      return null;
    }
    if (!r.ok) {
      onStateRef.current({ message: r.message, errors: r.errors });
      return null;
    }
    if ("next" in r) {
      window.location.assign(r.next);
      return null;
    }
    pending.current = r;
    setPlaced(r.order_url);
    return r;
  }, [form]);

  const pk = config?.publishable_key;
  const amount = config?.amount;
  const currency = config?.currency;
  const appleOn = config?.wallets?.apple_pay !== false;
  const googleOn = config?.wallets?.google_pay !== false;
  useEffect(() => {
    if (!pk || amount === undefined || !currency) return;
    let gone = false;
    const cleanup: (() => void)[] = [];
    loadStripe(pk)
      .then((s) => {
        if (gone || !s) return;
        stripe.current = s;
        const fonts = storeFonts();

        // Card: three fields, like the store's own inputs.
        const els = s.elements({ fonts });
        const style = cardStyle();
        const parts = {
          number: els.create("cardNumber", { style, showIcon: true }),
          expiry: els.create("cardExpiry", { style }),
          cvc: els.create("cardCvc", { style }),
        };
        for (const [part, el] of Object.entries(parts) as [CardPart, (typeof parts)["number"]][]) {
          el.on("change", (e) => {
            setComplete((c) => ({ ...c, [part]: e.complete }));
            setCardError(e.error?.message ?? null);
          });
          const box = mounts.current[part];
          if (box) el.mount(box);
          cleanup.push(() => el.destroy());
        }
        parts.number.on("ready", () => setReady(true));
        card.current = parts.number;

        // Apple Pay / Google Pay: one button each, shown only where the device has it.
        for (const w of WALLETS) {
          const box = mounts.current[w.key];
          // Turned off in the store's Stripe settings.
          if (!box || !(w.key === "apple_pay" ? appleOn : googleOn)) continue;
          const wEls = s.elements({
            mode: "payment",
            amount,
            currency,
            appearance: walletAppearance(),
            fonts,
          });
          const ece = wEls.create("expressCheckout", {
            paymentMethods: {
              applePay: w.key === "apple_pay" ? "auto" : "never",
              googlePay: w.key === "google_pay" ? "auto" : "never",
              link: "never",
              paypal: "never",
              amazonPay: "never",
              klarna: "never",
            },
            buttonType: { applePay: "buy", googlePay: "buy" },
            buttonHeight: 48,
            layout: { maxColumns: 1, maxRows: 1, overflow: "never" },
          });
          ece.on("ready", (e) =>
            setWallets((v) => ({ ...v, [w.key]: !!e.availablePaymentMethods?.[w.stripe] })),
          );
          ece.on("click", (e) => {
            // The wallet sheet needs an answer at once: check the form first.
            const problem = precheck(form.current);
            if (problem) return onStateRef.current(problem);
            e.resolve();
          });
          ece.on("confirm", async (e: StripeExpressCheckoutElementConfirmEvent) => {
            const fail = (message?: string) => {
              e.paymentFailed({ reason: "fail", message });
            };
            const sub = await wEls.submit();
            if (sub.error) return fail(sub.error.message);
            const p = await place();
            if (!p) return fail();
            const r = await s.confirmPayment({
              elements: wEls,
              clientSecret: p.client_secret,
              confirmParams: { return_url: p.return_url },
              redirect: "if_required",
            });
            if (r.error) {
              fail(r.error.message);
              onStateRef.current({ message: r.error.message ?? "The payment didn't go through." });
              return;
            }
            window.location.assign(paidUrl(p.return_url, r.paymentIntent.id));
          });
          ece.mount(box);
          cleanup.push(() => ece.destroy());
        }
      })
      .catch(() => {
        if (!gone) setCardError("Card payment didn't load. Check your connection and reload.");
      });
    return () => {
      gone = true;
      cleanup.forEach((f) => f());
    };
  }, [pk, amount, currency, appleOn, googleOn, form, place]);

  /** "Place order" with the card: check the fields, place the order, then pay (3DS pops up). */
  const payByCard = async (name: string) => {
    if (busy) return;
    if (!stripe.current || !card.current) {
      setCardError("Card payment is still loading. Try again in a moment.");
      return;
    }
    if (!name) return setCardError("Enter the name on the card.");
    if (!complete.number || !complete.expiry || !complete.cvc)
      return setCardError(cardError ?? "Enter your full card details.");
    setBusy(true);
    setCardError(null);
    onStateRef.current({});
    const p = await place();
    if (!p) return setBusy(false);
    const r = await stripe.current.confirmCardPayment(p.client_secret, {
      payment_method: {
        card: card.current,
        billing_details: {
          name,
          email: email ?? undefined,
          phone: phone ?? address?.phone ?? undefined,
          ...(address && {
            address: {
              line1: address.address1,
              line2: address.address2 ?? undefined,
              city: address.city,
              state: address.region ?? undefined,
              postal_code: address.postal_code ?? undefined,
              country: address.country,
            },
          }),
        },
      },
    });
    if (r.error) {
      setCardError(r.error.message ?? "The payment didn't go through. Try another card.");
      setBusy(false);
      return;
    }
    // Paid: the return page checks it with Stripe and shows the order.
    window.location.assign(paidUrl(p.return_url, r.paymentIntent.id));
  };

  const mount = (key: CardPart | Wallet) => (el: HTMLDivElement | null) => {
    mounts.current[key] = el;
  };

  return { ready, wallets, cardError, busy, placed, payByCard, mount };
}

/** What would make the order fail, caught before a wallet sheet opens. */
function precheck(form: HTMLFormElement | null): FormState | null {
  const terms = form?.querySelector<HTMLInputElement>('input[name="terms"]');
  if (terms && !terms.checked)
    return {
      message: "Please accept the terms to continue.",
      errors: { terms: "Please accept the terms to continue." },
    };
  return null;
}

/** Card brand marks next to "Credit / debit card". */
const BRANDS: { name: string; className: string }[] = [
  { name: "AMEX", className: "border-[#2e77bb] bg-[#2e77bb] text-white" },
  { name: "VISA", className: "border-line bg-white italic text-[#1a1f71]" },
  { name: "Mastercard", className: "border-line bg-white text-[#222]" },
  { name: "UnionPay", className: "border-line bg-white text-[#222]" },
];

/** The card networks taken, as small badges. */
export function CardBrands() {
  return (
    <span
      className="flex flex-wrap items-center gap-1.5"
      aria-label="Cards accepted: American Express, Visa, Mastercard, UnionPay"
    >
      {BRANDS.map((b) => (
        <span
          key={b.name}
          aria-hidden
          className={`rounded-[4px] border px-2 py-1 text-[10px] font-bold leading-none tracking-wide ${b.className}`}
        >
          {b.name === "Mastercard" ? (
            <span className="inline-flex items-center gap-1">
              <span className="relative inline-block h-2.5 w-4">
                <span className="absolute left-0 top-0 size-2.5 rounded-full bg-[#eb001b]" />
                <span className="absolute right-0 top-0 size-2.5 rounded-full bg-[#f79e1b] mix-blend-multiply" />
              </span>
              Mastercard
            </span>
          ) : (
            b.name
          )}
        </span>
      ))}
    </span>
  );
}

/** Name on card + Stripe's card number, expiry and security code fields. */
export function CardFields({
  s,
  defaultName,
}: {
  s: ReturnType<typeof useStripeInline>;
  defaultName: string;
}) {
  return (
    <div className="flex flex-col gap-3" data-testid="card-fields">
      <div>
        <label htmlFor="card-name" className="mb-1 block text-sm">
          Name on card
        </label>
        <input
          id="card-name"
          name="card_name"
          autoComplete="cc-name"
          placeholder="Name as shown on card"
          defaultValue={defaultName}
          className="sf-field w-full"
        />
      </div>
      <div>
        <span className="mb-1 block text-sm">Card number</span>
        <div ref={s.mount("number")} className="sf-field sf-stripe-field" />
        <div className="mt-2">
          <CardBrands />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[8.5rem_8.5rem_minmax(0,1fr)] sm:items-end">
        <div>
          <span className="mb-1 block text-sm">Expiry date</span>
          <div ref={s.mount("expiry")} className="sf-field sf-stripe-field" />
        </div>
        <div>
          <span className="mb-1 block text-sm">Security code</span>
          <div ref={s.mount("cvc")} className="sf-field sf-stripe-field" />
        </div>
        <p className="col-span-2 flex items-start gap-2 text-xs text-muted sm:col-span-1 sm:pb-1">
          <Icon name="shield" className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
          <span>
            <span className="block font-semibold text-accent">Secure data encryption</span>
            Your card details are encrypted during payment.
          </span>
        </p>
      </div>
      {!s.ready && !s.cardError && <p className="text-sm text-muted">Loading card fields…</p>}
      {s.cardError && (
        <p className="text-sm text-error" role="alert">
          {s.cardError}
        </p>
      )}
      {s.placed && (
        <p className="text-sm text-muted">
          Your order is saved. Try another card, or{" "}
          <a href={s.placed} className="sf-link">
            pay later from your order page
          </a>
          .
        </p>
      )}
    </div>
  );
}
