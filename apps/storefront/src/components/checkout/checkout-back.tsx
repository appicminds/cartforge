"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";

/** Where "Back" leads from a checkout step: one step back (Payment → Information → Cart). */
export function backHref(step: string | null): { href: string; label: string } {
  if (step === "payment" || step === "shipping")
    return { href: "/checkout?step=information", label: "to information" };
  return { href: "/cart", label: "to cart" };
}

/** The checkout header's "Back": one step back at a time, as the shopper came. */
export function CheckoutBack() {
  const back = backHref(useSearchParams().get("step"));
  return (
    <Link
      href={back.href}
      className="inline-flex items-center gap-1.5 justify-self-start text-sm font-medium"
      data-testid="checkout-back"
    >
      <svg
        aria-hidden
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <path d="m15 18-6-6 6-6" />
      </svg>
      Back<span className="sr-only"> {back.label}</span>
    </Link>
  );
}
