"use client";

import { useEffect, useRef, useState } from "react";
import { loadStripe, type Appearance, type Stripe, type StripeElements } from "@stripe/stripe-js";

/** A theme variable from the page (the storefront sets them on :root), or a fallback. */
export function cssVar(name: string, fallback: string): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/** Stripe's fields follow the store's theme: colors, corners and font. */
export function appearance(): Appearance {
  return {
    theme: "stripe",
    variables: {
      colorPrimary: cssVar("--sf-accent", "#111111"),
      colorBackground: cssVar("--sf-bg", "#ffffff"),
      colorText: cssVar("--sf-text", "#111111"),
      colorTextSecondary: cssVar("--sf-muted", "#6b6b6b"),
      colorDanger: "#d92d20",
      borderRadius: cssVar("--sf-box-radius", "8px"),
      fontFamily: cssVar("--sf-font-body", "system-ui, sans-serif"),
    },
    rules: {
      ".Input": { borderColor: cssVar("--sf-border", "#d9d9d9"), boxShadow: "none" },
      ".Tab": { borderColor: cssVar("--sf-border", "#d9d9d9"), boxShadow: "none" },
    },
  };
}

/** Wallet buttons: the theme's button corners (pill-shaped in pill themes). */
export function walletAppearance(): Appearance {
  const base = appearance();
  return {
    ...base,
    variables: { ...base.variables, borderRadius: cssVar("--sf-radius", "8px") },
  };
}

/** The store's web font, so Stripe's fields (drawn in frames) match the page. */
export function storeFonts(): { cssSrc: string }[] {
  const href = document.querySelector<HTMLLinkElement>(
    'link[rel="stylesheet"][href^="https://fonts.googleapis.com/"]',
  )?.href;
  return href ? [{ cssSrc: href }] : [];
}

/**
 * Card (and wallet) payment on the store's own page: Stripe's Payment Element, so card
 * details go straight to Stripe and never touch this server. After paying, Stripe sends
 * the shopper to `returnUrl`, where the API checks the payment with Stripe.
 */
export function StripePayment({
  publishableKey,
  clientSecret,
  returnUrl,
  amountLabel,
  email,
  wallets,
}: {
  publishableKey: string;
  clientSecret: string;
  returnUrl: string;
  amountLabel: string;
  email: string | null;
  /** Store's Apple Pay / Google Pay switches; missing means both on. */
  wallets?: { apple_pay: boolean; google_pay: boolean };
}) {
  const apple = wallets?.apple_pay ?? true;
  const google = wallets?.google_pay ?? true;
  const box = useRef<HTMLDivElement>(null);
  const stripe = useRef<Stripe | null>(null);
  const elements = useRef<StripeElements | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    let destroy: (() => void) | undefined;
    loadStripe(publishableKey)
      .then((s) => {
        if (gone || !box.current) return;
        if (!s) throw new Error("no stripe");
        const els = s.elements({ clientSecret, appearance: appearance(), fonts: storeFonts() });
        const el = els.create("payment", {
          layout: "tabs",
          wallets: { applePay: apple ? "auto" : "never", googlePay: google ? "auto" : "never" },
          ...(email && { defaultValues: { billingDetails: { email } } }),
        });
        el.on("ready", () => setReady(true));
        el.on("loaderror", () =>
          setError("The payment form didn't load. Reload the page to try again."),
        );
        el.mount(box.current);
        stripe.current = s;
        elements.current = els;
        destroy = () => el.destroy();
      })
      .catch(() => {
        if (!gone) setError("The payment form didn't load. Check your connection and reload.");
      });
    return () => {
      gone = true;
      destroy?.();
    };
  }, [publishableKey, clientSecret, email, apple, google]);

  const pay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stripe.current || !elements.current || busy) return;
    setBusy(true);
    setError(null);
    const r = await stripe.current.confirmPayment({
      elements: elements.current,
      confirmParams: { return_url: returnUrl },
    });
    // Only reached when Stripe didn't move on (declined card, missing field…).
    setError(r.error?.message ?? "The payment didn't go through. Try again.");
    setBusy(false);
  };

  return (
    <form onSubmit={pay} className="mt-6 flex flex-col gap-5" data-testid="stripe-payment">
      <div ref={box} className={ready ? "" : "min-h-40"} aria-busy={!ready} />
      {!ready && !error && <p className="text-sm text-muted">Loading the payment form…</p>}
      {error && (
        <p className="text-sm text-[#b42318]" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="sf-button w-full" disabled={!ready || busy}>
        {busy ? "Paying…" : `Pay ${amountLabel}`}
      </button>
      <p className="text-center text-xs text-muted">
        Payments are processed securely by Stripe. Your card details never reach our servers.
      </p>
    </form>
  );
}
