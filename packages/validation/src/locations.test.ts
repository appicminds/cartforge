import { describe, expect, it } from "vitest";
import { locationCreateSchema, locationUpdateSchema, stockTransferSchema } from "./locations.js";

const A = crypto.randomUUID();
const B = crypto.randomUUID();
const V = crypto.randomUUID();

describe("locations", () => {
  it("defaults to a shop and normalises the code", () => {
    expect(locationCreateSchema.parse({ name: " Gulberg shop ", code: "gul-1" })).toEqual({
      name: "Gulberg shop",
      kind: "shop",
      code: "GUL-1",
    });
  });

  it("rejects blank names and odd codes", () => {
    expect(locationCreateSchema.safeParse({ name: "  " }).success).toBe(false);
    expect(locationCreateSchema.safeParse({ name: "X", code: "a b" }).success).toBe(false);
  });

  it("lets an update clear the code and address", () => {
    expect(locationUpdateSchema.parse({ code: null, address: null })).toEqual({
      code: null,
      address: null,
    });
  });
});

describe("stock transfers", () => {
  const ok = { from_location_id: A, to_location_id: B, items: [{ variant_id: V, quantity: 5 }] };

  it("accepts a simple transfer", () => {
    expect(stockTransferSchema.parse(ok)).toEqual(ok);
  });

  it("refuses the same location on both sides", () => {
    const r = stockTransferSchema.safeParse({ ...ok, to_location_id: A });
    expect(r.success).toBe(false);
  });

  it("refuses zero quantities, empty and repeated items", () => {
    expect(
      stockTransferSchema.safeParse({ ...ok, items: [{ variant_id: V, quantity: 0 }] }).success,
    ).toBe(false);
    expect(stockTransferSchema.safeParse({ ...ok, items: [] }).success).toBe(false);
    expect(
      stockTransferSchema.safeParse({ ...ok, items: [ok.items[0], { variant_id: V, quantity: 1 }] })
        .success,
    ).toBe(false);
  });
});
