"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

/**
 * Which header the page gets: the slim checkout header on checkout, the "Back to store"
 * one on order confirmation pages, else the store's own header (null).
 */
export function chromeMode(path: string | null): "checkout" | "order" | null {
  if (path === "/checkout") return "checkout";
  if (path?.startsWith("/orders/")) return "order";
  return null;
}

/**
 * Picks the header by the address in the browser. The root layout is kept when a shopper
 * moves between pages inside the site (links, the back button), so choosing it on the
 * server left the checkout header on the home page after checkout.
 */
export function HeaderSwitch({
  store,
  checkout,
  order,
}: {
  store: ReactNode;
  checkout: ReactNode;
  order: ReactNode;
}) {
  const mode = chromeMode(usePathname());
  return <>{mode === "checkout" ? checkout : mode === "order" ? order : store}</>;
}

/** The store's footer and cart drawer: left out on checkout and order pages. */
export function StoreChromeOnly({ children }: { children: ReactNode }) {
  return chromeMode(usePathname()) ? null : <>{children}</>;
}
