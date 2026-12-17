import "server-only";
import { cartToken, commerce, rememberCart, type ApiFailure } from "./commerce";
import type { CartNotice } from "./commerce-types";

export interface AddResult {
  ok: boolean;
  message: string;
  count: number;
  notices: CartNotice[];
  /** Cart subtotal after adding (for "add Rs. 300 more for free delivery"). */
  subtotal_minor?: number;
}

export const clampQty = (v: unknown, fallback = 1) => {
  const n = Number.parseInt(String(v ?? ""), 10);
  return Number.isFinite(n) ? Math.min(99, Math.max(0, n)) : fallback;
};

/**
 * Adds a variant, creating the cart on first use (or after it expired), and
 * updates the cart cookies. Shared by the server action and /api/cart.
 */
export async function addLine(
  variantId: string,
  quantity: number,
  properties: { name: string; value: string }[] = [],
  /** Chosen add-on option ids (one per group; the server prices them). */
  addons: string[] = [],
): Promise<AddResult> {
  const n = Math.max(1, clampQty(quantity));
  let token = await cartToken();
  let res = token ? await commerce.addLine(token, variantId, n, properties, addons) : null;
  if (!token || (res && !res.ok && res.code === "CART_NOT_FOUND")) {
    const created = await commerce.createCart();
    if (!created.ok) return { ok: false, message: created.message, count: 0, notices: [] };
    token = created.data.token;
    res = await commerce.addLine(token, variantId, n, properties, addons);
  }
  if (!res!.ok) {
    const f = res as ApiFailure;
    return { ok: false, message: f.message, count: 0, notices: [] };
  }
  const cart = res!.data;
  await rememberCart(token!, cart.item_count);
  const reduced = cart.notices.find((n) => n.kind === "quantity_reduced" && n.line_id === null);
  return {
    ok: true,
    message: reduced?.message ?? "Added to your cart.",
    count: cart.item_count,
    notices: cart.notices,
    subtotal_minor: cart.subtotal_minor,
  };
}
