import {
  computeTotals,
  selectDiscounts,
  type DiscountRule,
  type Totals,
} from "@cartforge/checkout-engine";
import type { PosBootstrap, PosCatalogItem } from "@cartforge/types";
import type { CustomerRef } from "./db";

/**
 * The sale being rung up. Priced with the same engine the server uses
 * (@cartforge/checkout-engine), so the receipt and the order agree.
 */
export interface CartLine {
  variant_id: string;
  product_title: string;
  variant_title: string;
  sku: string | null;
  unit_price_minor: number;
  quantity: number;
  /** Manual discount on the whole line. */
  discount_minor: number;
  /** Stock showed none when added (the sale will still be recorded and flagged). */
  short: boolean;
  /** For store discounts that target products or collections. */
  product_id?: string;
  collection_ids?: string[];
}

export interface Cart {
  lines: CartLine[];
  /** Manual discount on the whole sale, spread over lines. */
  discount_minor: number;
  note: string;
  /** Who's buying, when the customer gives a phone number or email. */
  customer?: CustomerRef | null;
  /** A store discount code typed at the till. */
  code?: string;
}

export const EMPTY_CART: Cart = { lines: [], discount_minor: 0, note: "", customer: null };

export function lineTitle(l: Pick<CartLine, "product_title" | "variant_title">): string {
  return l.variant_title ? `${l.product_title} — ${l.variant_title}` : l.product_title;
}

export function addItem(cart: Cart, item: PosCatalogItem, quantity = 1): Cart {
  const i = cart.lines.findIndex((l) => l.variant_id === item.variant_id && l.discount_minor === 0);
  const inCart = cart.lines
    .filter((l) => l.variant_id === item.variant_id)
    .reduce((n, l) => n + l.quantity, 0);
  const short = item.tracked && !item.continue_selling && (item.available ?? 0) < inCart + quantity;
  if (i >= 0) {
    const lines = [...cart.lines];
    lines[i] = { ...lines[i]!, quantity: lines[i]!.quantity + quantity, short };
    return { ...cart, lines };
  }
  return {
    ...cart,
    lines: [
      ...cart.lines,
      {
        variant_id: item.variant_id,
        product_title: item.product_title,
        variant_title: item.variant_title,
        sku: item.sku,
        unit_price_minor: item.price_minor,
        product_id: item.product_id,
        collection_ids: item.collection_ids,
        quantity,
        discount_minor: 0,
        short,
      },
    ],
  };
}

export function setQuantity(cart: Cart, index: number, quantity: number): Cart {
  if (quantity <= 0) return removeLine(cart, index);
  const lines = [...cart.lines];
  const line = lines[index]!;
  // A line discount can't be larger than the line.
  const max = line.unit_price_minor * quantity;
  lines[index] = { ...line, quantity, discount_minor: Math.min(line.discount_minor, max) };
  return { ...cart, lines };
}

export function removeLine(cart: Cart, index: number): Cart {
  return { ...cart, lines: cart.lines.filter((_, i) => i !== index) };
}

export function setLineDiscount(cart: Cart, index: number, amount: number): Cart {
  const lines = [...cart.lines];
  const line = lines[index]!;
  const max = line.unit_price_minor * line.quantity;
  lines[index] = { ...line, discount_minor: Math.max(0, Math.min(Math.round(amount), max)) };
  return { ...cart, lines };
}

export function setCartDiscount(cart: Cart, amount: number): Cart {
  const after = cart.lines.reduce(
    (n, l) => n + l.unit_price_minor * l.quantity - l.discount_minor,
    0,
  );
  return { ...cart, discount_minor: Math.max(0, Math.min(Math.round(amount), after)) };
}

/** A percentage of an amount, in minor units (half up). */
export const percentOf = (amount: number, percent: number) =>
  Math.round((amount * Math.max(0, Math.min(percent, 100))) / 100);

export function totals(cart: Cart, tax: PosBootstrap["tax"]): Totals {
  return computeTotals({
    lines: cart.lines.map((l, i) => ({
      key: String(i),
      unit_price_minor: l.unit_price_minor,
      quantity: l.quantity,
      requires_shipping: false,
    })),
    line_discounts: cart.lines.map((l) => l.discount_minor),
    discount_minor: cart.discount_minor,
    shipping_minor: 0,
    tax: {
      rate_bps: tax.rate_bps,
      prices_include_tax: tax.prices_include_tax,
      tax_shipping: false,
    },
  });
}

export const itemCount = (cart: Cart) => cart.lines.reduce((n, l) => n + l.quantity, 0);

export interface Priced {
  totals: Totals;
  /** Store discounts applied, as sent with the sale. */
  applied: { id: string; title: string; code: string | null; amount_minor: number }[];
  /** Per line: manual + store discounts, as sent with the sale. */
  line_discounts: number[];
  /** Manual + store order-level discount, as sent with the sale. */
  order_discount_minor: number;
  /** Why the typed code doesn't apply, if it doesn't. */
  code_problem: string | null;
}

/**
 * The sale's price with the store's discounts (POS-2): automatic ones, plus the code typed
 * at the till, chosen by the same engine as online checkout, then any manual discount on
 * top. A line's discounts together never exceed the line.
 */
export function priceCart(cart: Cart, boot: Pick<PosBootstrap, "tax" | "discounts">): Priced {
  const now = Date.now();
  const code = cart.code?.trim().toLowerCase() || null;
  const live = (boot.discounts ?? []).filter((d) => !d.ends_at || Date.parse(d.ends_at) > now);
  const rules = live.filter(
    (d) => d.code === null || (code !== null && d.code.toLowerCase() === code),
  ) as DiscountRule[];
  const lines = cart.lines.map((l, i) => ({
    key: String(i),
    product_id: l.product_id ?? "",
    collection_ids: l.collection_ids ?? [],
    unit_price_minor: l.unit_price_minor,
    quantity: l.quantity,
  }));
  const sel = rules.length && lines.length ? selectDiscounts(rules, lines, null) : null;
  const line_discounts = cart.lines.map((l, i) =>
    Math.min(
      l.unit_price_minor * l.quantity,
      l.discount_minor + (sel?.line_minor.get(String(i)) ?? 0),
    ),
  );
  const order_discount_minor = cart.discount_minor + (sel?.order_minor ?? 0);
  const t = computeTotals({
    lines: cart.lines.map((l, i) => ({
      key: String(i),
      unit_price_minor: l.unit_price_minor,
      quantity: l.quantity,
      requires_shipping: false,
    })),
    line_discounts,
    discount_minor: order_discount_minor,
    shipping_minor: 0,
    tax: {
      rate_bps: boot.tax.rate_bps,
      prices_include_tax: boot.tax.prices_include_tax,
      tax_shipping: false,
    },
  });
  const applied = (sel?.applied ?? []).map((r) => ({
    id: r.rule.id,
    title: r.rule.title,
    code: r.rule.code,
    amount_minor: r.amount_minor,
  }));
  let code_problem: string | null = null;
  if (code) {
    const known = live.find((d) => d.code?.toLowerCase() === code);
    if (!known) code_problem = "This code isn't valid at the till.";
    else if (!applied.some((a) => a.id === known.id))
      code_problem = known.min_subtotal_minor
        ? "This code needs a bigger sale."
        : "This code doesn't apply to these items.";
  }
  return { totals: t, applied, line_discounts, order_discount_minor, code_problem };
}
