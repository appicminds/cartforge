import { describe, expect, it } from "vitest";
import type { PosCatalogItem } from "@cartforge/types";
import { EMPTY_CART, addItem, setCartDiscount, setLineDiscount, setQuantity, totals } from "./cart";

const item = (over: Partial<PosCatalogItem> = {}): PosCatalogItem => ({
  variant_id: "v1",
  product_id: "p1",
  product_title: "Kettle",
  variant_title: "",
  sku: "KET",
  barcode: "896400",
  price_minor: 2500,
  image_url: null,
  tracked: true,
  continue_selling: false,
  available: 2,
  ...over,
});

const noTax = { rate_bps: 0, label: "Tax", prices_include_tax: false };

describe("register cart", () => {
  it("adds the same item to one line and marks it short past the shop's stock", () => {
    let cart = addItem(EMPTY_CART, item());
    cart = addItem(cart, item());
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]).toMatchObject({ quantity: 2, short: false });
    cart = addItem(cart, item());
    expect(cart.lines[0]).toMatchObject({ quantity: 3, short: true });
  });

  it("takes line and sale discounts, never below zero", () => {
    let cart = addItem(EMPTY_CART, item({ available: 10 }), 2);
    cart = setLineDiscount(cart, 0, 99_999);
    expect(cart.lines[0]!.discount_minor).toBe(5000);
    cart = setLineDiscount(cart, 0, 500);
    cart = setCartDiscount(cart, 450);
    expect(totals(cart, noTax)).toMatchObject({
      subtotal_minor: 5000,
      discount_minor: 950,
      total_minor: 4050,
    });
    cart = setQuantity(cart, 0, 0);
    expect(cart.lines).toHaveLength(0);
  });

  it("adds tax on top or reads it from inclusive prices", () => {
    const cart = addItem(EMPTY_CART, item({ price_minor: 1000, available: 5 }));
    expect(totals(cart, { rate_bps: 1700, label: "GST", prices_include_tax: false })).toMatchObject(
      { tax_minor: 170, total_minor: 1170 },
    );
    expect(totals(cart, { rate_bps: 1700, label: "GST", prices_include_tax: true })).toMatchObject({
      tax_minor: 145,
      total_minor: 1000,
    });
  });
});
