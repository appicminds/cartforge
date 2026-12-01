import type { PosBootstrap, PosOrderLookup } from "@cartforge/types";
import { totals } from "./cart";
import type { ReturnRecord, SaleRecord } from "./db";

/**
 * Returns at the till (POS-2). The money back for an item is what the customer actually
 * paid for it: its share of the line after discounts, plus tax when tax was added on top.
 */
export function paidPerLine(
  line: PosOrderLookup["lines"][number],
  pricesIncludeTax: boolean,
): number {
  return (
    line.unit_price_minor * line.quantity -
    line.discount_minor +
    (pricesIncludeTax ? 0 : line.tax_minor)
  );
}

/** Refund for returning `picks[i]` of each line i, never more than is left on the sale. */
export function refundAmount(lookup: PosOrderLookup, picks: number[]): number {
  let amount = 0;
  lookup.lines.forEach((line, i) => {
    const n = Math.min(picks[i] ?? 0, line.quantity - line.returned);
    if (n > 0)
      amount += Math.round((paidPerLine(line, lookup.prices_include_tax) * n) / line.quantity);
  });
  return Math.min(amount, lookup.total_minor - lookup.refunded_minor);
}

/**
 * A sale made on this device, in the shape of a server lookup, so it can be returned
 * offline. `returns` are this device's earlier returns of it.
 */
export function lookupFromSale(
  sale: SaleRecord,
  boot: PosBootstrap,
  returns: ReturnRecord[],
): PosOrderLookup {
  const d = sale.data;
  const t = totals(
    {
      lines: d.lines.map((l) => ({
        variant_id: l.variant_id,
        product_title: l.product_title,
        variant_title: l.variant_title ?? "",
        sku: l.sku ?? null,
        unit_price_minor: l.unit_price_minor,
        quantity: l.quantity,
        discount_minor: l.discount_minor ?? 0,
        short: false,
      })),
      discount_minor: d.cart_discount_minor ?? 0,
      note: "",
    },
    boot.tax,
  );
  const returned = new Map<string, number>();
  for (const r of returns)
    for (const l of r.lines)
      returned.set(
        l.variant_id ?? l.product_title,
        (returned.get(l.variant_id ?? l.product_title) ?? 0) + l.quantity,
      );
  return {
    order_id: "",
    client_id: sale.client_id,
    number: sale.order_number ?? "",
    receipt_number: sale.receipt_number,
    placed_at: sale.sold_at,
    currency: boot.store.currency,
    total_minor: d.total_minor,
    refunded_minor: returns.reduce((n, r) => n + r.amount_minor, 0),
    prices_include_tax: boot.tax.prices_include_tax,
    lines: d.lines.map((l, i) => {
      const key = l.variant_id ?? l.product_title;
      const used = Math.min(returned.get(key) ?? 0, l.quantity);
      returned.set(key, (returned.get(key) ?? 0) - used);
      return {
        variant_id: l.variant_id,
        product_title: l.product_title,
        variant_title: l.variant_title ?? "",
        quantity: l.quantity,
        returned: used,
        unit_price_minor: l.unit_price_minor,
        discount_minor: t.lines[i]!.discount_minor,
        tax_minor: t.lines[i]!.tax_minor,
      };
    }),
    paid_with: d.tenders.map((x) => ({
      kind: x.kind,
      amount_minor: x.amount_minor,
      label: { cash: "Cash", card: "Card", wallet: "Wallet / Raast" }[x.kind],
    })),
  };
}
