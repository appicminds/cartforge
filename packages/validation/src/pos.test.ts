import { describe, expect, it } from "vitest";
import { pairSchema, posPinSchema, posSaleSchema, registerCreateSchema } from "./pos.js";

const id = () => crypto.randomUUID();
const sale = (tenders: unknown[], total = 1000) => ({
  client_id: id(),
  shift_client_id: id(),
  staff_id: id(),
  receipt_number: "C1-1-000001",
  sold_at: new Date().toISOString(),
  lines: [{ variant_id: id(), product_title: "Kettle", quantity: 1, unit_price_minor: total }],
  subtotal_minor: total,
  discount_minor: 0,
  tax_minor: 0,
  total_minor: total,
  tenders,
});

describe("POS", () => {
  it("normalises register codes and tenders", () => {
    const r = registerCreateSchema.parse({ name: "Counter 1", location_id: id(), code: "c1" });
    expect(r).toMatchObject({
      code: "C1",
      tenders: ["cash", "card", "wallet"],
      default_float_minor: 0,
    });
  });

  it("refuses weak PINs", () => {
    expect(posPinSchema.safeParse("4821").success).toBe(true);
    for (const pin of ["1111", "1234", "4321", "12", "1234567", "12a4"])
      expect(posPinSchema.safeParse(pin).success, pin).toBe(false);
  });

  it("reads pairing codes typed with a dash", () => {
    expect(pairSchema.parse({ code: "abcd-2345" }).code).toBe("ABCD2345");
    expect(pairSchema.safeParse({ code: "ABCD-2O45" }).success).toBe(false);
  });

  it("needs tenders that add up to the total, and cash given ≥ cash taken", () => {
    expect(
      posSaleSchema.safeParse(sale([{ kind: "cash", amount_minor: 1000, tendered_minor: 1500 }]))
        .success,
    ).toBe(true);
    expect(
      posSaleSchema.safeParse(
        sale([
          { kind: "cash", amount_minor: 400 },
          { kind: "card", amount_minor: 600, reference: "4411" },
        ]),
      ).success,
    ).toBe(true);
    expect(posSaleSchema.safeParse(sale([{ kind: "cash", amount_minor: 900 }])).success).toBe(
      false,
    );
    expect(
      posSaleSchema.safeParse(sale([{ kind: "cash", amount_minor: 1000, tendered_minor: 500 }]))
        .success,
    ).toBe(false);
    expect(
      posSaleSchema.safeParse(sale([{ kind: "card", amount_minor: 1000, tendered_minor: 1000 }]))
        .success,
    ).toBe(false);
  });
});
