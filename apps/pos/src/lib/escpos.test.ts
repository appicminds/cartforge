import { describe, expect, it } from "vitest";
import type { PosBootstrap } from "@cartforge/types";
import type { SaleRecord } from "./db";
import { DRAWER_KICK, EscPos, receiptBytes, toAscii } from "./escpos";

const text = (b: Uint8Array) => String.fromCharCode(...b);
const has = (b: Uint8Array, seq: readonly number[]) =>
  text(b).includes(String.fromCharCode(...seq));

const boot = {
  store: { name: "Noor Fabrics", currency: "PKR", locale: "en-PK", logo_url: null },
  location: { name: "Gulberg" },
  register: { receipt_header: "Thank you for shopping", receipt_footer: "Exchange in 7 days" },
  tax: { label: "GST", prices_include_tax: true },
} as unknown as PosBootstrap;

const sale = {
  receipt_number: "C1-000042",
  sold_at: "2026-12-03T10:00:00Z",
  staff_name: "Ayesha",
  customer: null,
  order_number: null,
  data: {
    lines: [
      {
        product_title: "Lawn suit",
        variant_title: "Blue",
        quantity: 2,
        unit_price_minor: 1500,
        discount_minor: 0,
      },
    ],
    subtotal_minor: 3000,
    discount_minor: 0,
    tax_minor: 0,
    total_minor: 3000,
    tenders: [{ kind: "cash", amount_minor: 3000, tendered_minor: 5000 }],
  },
} as unknown as SaleRecord;

describe("ESC/POS receipts", () => {
  it("starts with initialise and ends with a cut", () => {
    const b = new EscPos(32).line("hi").cut().bytes();
    expect([...b.slice(0, 2)]).toEqual([0x1b, 0x40]);
    expect([...b.slice(-4)]).toEqual([0x1d, 0x56, 0x42, 0x00]);
  });

  it("lays rows out to the paper width", () => {
    const b = new EscPos(32).row("Subtotal", "Rs 3,000").bytes();
    const line = text(b.slice(2)).split("\n")[0]!;
    expect(line).toHaveLength(32);
    expect(line.startsWith("Subtotal")).toBe(true);
    expect(line.endsWith("Rs 3,000")).toBe(true);
  });

  it("keeps text to ASCII the printer can show", () => {
    expect(toAscii("Café – 2 × Rs\u00a01,500 ₨")).toBe("Cafe - 2 x Rs 1,500 Rs");
    expect(toAscii("نور")).toBe("???");
  });

  it("prints the sale, change and the receipt barcode; opens the drawer when asked", () => {
    const b = receiptBytes(sale, boot, { columns: 48, drawer: true });
    const t = text(b);
    expect(t).toContain("Noor Fabrics");
    expect(t).toContain("Lawn suit - Blue");
    expect(t).toMatch(/Change {2,}Rs\s?2,000/);
    // Code 128 set B with the receipt number.
    expect(t).toContain(`\x1dk${String.fromCharCode(73, 11)}{BC1-000042`);
    expect(has(b, DRAWER_KICK)).toBe(true);
    expect(has(receiptBytes(sale, boot), DRAWER_KICK)).toBe(false);
  });

  it("gift receipts leave out prices", () => {
    const t = text(receiptBytes(sale, boot, { gift: true }));
    expect(t).toContain("GIFT RECEIPT");
    expect(t).not.toContain("TOTAL");
    expect(t).not.toContain("3,000");
  });
});
