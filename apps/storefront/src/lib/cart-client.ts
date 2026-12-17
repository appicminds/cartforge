"use client";

import type { AddResult } from "./cart-add";

/** Fired on window when the bag's item count changes (the header badge listens). */
export const CART_COUNT_EVENT = "cf:cart-count";

export function announceCartCount(count: number) {
  window.dispatchEvent(new CustomEvent(CART_COUNT_EVENT, { detail: { count } }));
}

/**
 * Adds to the bag without re-rendering the page: one small request, then the
 * header badge is told the new count.
 */
export async function addToBag(
  variantId: string,
  quantity = 1,
  properties: { name: string; value: string }[] = [],
  addons: string[] = [],
): Promise<AddResult> {
  try {
    const res = await fetch("/api/cart", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ variant_id: variantId, quantity, properties, addons }),
      cache: "no-store",
    });
    const r = (await res.json()) as AddResult;
    if (r.ok) announceCartCount(r.count);
    return r;
  } catch {
    return {
      ok: false,
      message: "We couldn't reach the store. Check your connection and try again.",
      count: 0,
      notices: [],
    };
  }
}
