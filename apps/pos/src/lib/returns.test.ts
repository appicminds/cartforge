import { describe, expect, it } from "vitest";
import type { PosOrderLookup } from "@cartforge/types";
import { refundAmount } from "./returns";

const lookup = (over: Partial<PosOrderLookup> = {}): PosOrderLookup => ({
  order_id: "o1",
  client_id: null,
  number: "1001",
  receipt_number: "C1-1-000001",
  placed_at: new Date().toISOString(),
  currency: "PKR",
  total_minor: 2340,
  refunded_minor: 0,
  prices_include_tax: false,
  lines: [
    // 2 × 1000 with 200 off the line, 17% tax added: paid 1800 + 306 = 2106
    {
      variant_id: "a",
      product_title: "A",
      variant_title: "",
      quantity: 2,
      returned: 0,
      unit_price_minor: 1000,
      discount_minor: 200,
      tax_minor: 306,
    },
    // 1 × 200, tax 34: paid 234
    {
      variant_id: "b",
      product_title: "B",
      variant_title: "",
      quantity: 1,
      returned: 0,
      unit_price_minor: 200,
      discount_minor: 0,
      tax_minor: 34,
    },
  ],
  paid_with: [{ kind: "cash", amount_minor: 2340, label: "Cash" }],
  ...over,
});

describe("refund for a return", () => {
  it("gives back what was paid for the items, discount and tax included", () => {
    expect(refundAmount(lookup(), [1, 0])).toBe(1053);
    expect(refundAmount(lookup(), [2, 1])).toBe(2340);
  });

  it("never returns more than is left on the sale", () => {
    const l = lookup({ refunded_minor: 2000 });
    l.lines[0]!.returned = 1;
    expect(refundAmount(l, [5, 1])).toBe(340);
  });

  it("doesn't add tax back when prices already include it", () => {
    const l = lookup({ prices_include_tax: true, total_minor: 2000 });
    expect(refundAmount(l, [0, 1])).toBe(200);
  });
});
