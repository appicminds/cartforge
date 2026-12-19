import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SEED_STORES } from "@cartforge/database/seed";
import { api, createTestApp, login, RUN } from "./app";

const MAIN = SEED_STORES.main.id;

type Variant = {
  id: string;
  title: string;
  sku: string | null;
  price_minor: number | null;
  compare_at_minor: number | null;
  inventory_tracking: boolean;
  inventory: { on_hand: number; available: number };
};
const byTitle = (vs: Variant[]) => Object.fromEntries(vs.map((v) => [v.title, v]));

/**
 * The product page saves options, renames and the variants table with the product
 * itself (`variant_setup`), so a new product gets its variants in one step and an
 * existing one saves everything with one Save.
 */
describe("variant setup saved with the product", () => {
  let app: INestApplication;
  let admin: ReturnType<typeof api>;
  let catalog: ReturnType<typeof api>;

  beforeAll(async () => {
    app = await createTestApp();
    admin = api(app, await login(app, "admin@cartforge.test"), MAIN);
    catalog = api(app, await login(app, "catalog@cartforge.test"), MAIN);
  });
  afterAll(async () => {
    await app.close();
  });

  it("creates a product with its variants, prices and starting stock", async () => {
    const res = await admin
      .post("/products", {
        title: `Setup tee ${RUN}`,
        product_type: "variable",
        variant_setup: {
          options: [
            { name: "Size", values: ["S", "M"] },
            { name: "Color", values: ["Red", "Blue"] },
          ],
          variants: [
            { combination: ["S", "Red"], price_minor: 1000, sku: `SET-SR-${RUN}`, on_hand: 4 },
            { combination: ["S", "Blue"], price_minor: 1000 },
            { combination: ["M", "Red"], price_minor: 1200, compare_at_minor: 1500 },
            { combination: ["M", "Blue"], price_minor: 1200, inventory_tracking: false },
          ],
        },
      })
      .expect(201);
    const p = res.body.data;
    expect(p.product_type).toBe("variable");
    expect(p.options.map((o: { name: string }) => o.name)).toEqual(["Size", "Color"]);
    const v = byTitle(p.variants);
    expect(Object.keys(v)).toEqual(["S / Red", "S / Blue", "M / Red", "M / Blue"]);
    expect(v["S / Red"]).toMatchObject({
      price_minor: 1000,
      sku: `SET-SR-${RUN}`,
      inventory: { on_hand: 4 },
    });
    expect(v["M / Red"]).toMatchObject({ price_minor: 1200, compare_at_minor: 1500 });
    expect(v["M / Blue"]!.inventory_tracking).toBe(false);

    const moves = await admin
      .get(`/inventory/movements?variant_id=${v["S / Red"]!.id}`)
      .expect(200);
    expect(moves.body.data[0]).toMatchObject({ movement_type: "initial", quantity_after: 4 });
  });

  it("publishes on create only when every variant has a price", async () => {
    const bad = await admin
      .post("/products", {
        title: `Unpriced ${RUN}`,
        product_type: "variable",
        status: "active",
        variant_setup: {
          options: [{ name: "Size", values: ["S", "M"] }],
          variants: [{ combination: ["S"], price_minor: 900 }],
        },
      })
      .expect(422);
    expect(bad.body.error.fields[0].message).toContain("M");

    await admin
      .post("/products", {
        title: `Priced ${RUN}`,
        product_type: "variable",
        status: "active",
        variant_setup: {
          options: [{ name: "Size", values: ["S", "M"] }],
          variants: [
            { combination: ["S"], price_minor: 900 },
            { combination: ["M"], price_minor: 900 },
          ],
        },
      })
      .expect(201);
  });

  it("rolls the whole create back when a variant is invalid", async () => {
    const title = `Rolled back ${RUN}`;
    const res = await admin
      .post("/products", {
        title,
        product_type: "variable",
        variant_setup: {
          options: [{ name: "Size", values: ["S", "M"] }],
          variants: [{ combination: ["S"], price_minor: 900, sku: `SET-SR-${RUN}` }],
        },
      })
      .expect(422);
    // Shown on that row of the variants table.
    expect(res.body.error.fields[0]).toMatchObject({ path: "variants.0.sku", code: "taken" });
    const list = await admin.get(`/products?q=${encodeURIComponent(title)}`).expect(200);
    expect(list.body.data).toHaveLength(0);
  });

  describe("saving an existing product", () => {
    let id: string;
    let ids: Record<string, string>;
    beforeAll(async () => {
      const res = await admin
        .post("/products", {
          title: `Rename ${RUN}`,
          product_type: "variable",
          variant_setup: {
            options: [{ name: "Colour", values: ["Red", "Blue"] }],
            variants: [
              { combination: ["Red"], price_minor: 500, on_hand: 3 },
              { combination: ["Blue"], price_minor: 600, on_hand: 2 },
            ],
          },
        })
        .expect(201);
      id = res.body.data.id;
      ids = Object.fromEntries(res.body.data.variants.map((v: Variant) => [v.title, v.id]));
    });

    it("keeps variants (and their stock) when an option or value is renamed", async () => {
      const res = await admin
        .patch(`/products/${id}`, {
          variant_setup: {
            options: [{ name: "Color", values: ["Crimson", "Blue"] }],
            renames: {
              options: [{ from: "Colour", to: "Color" }],
              values: [{ option: "Color", from: "Red", to: "Crimson" }],
            },
          },
        })
        .expect(200);
      const v = byTitle(res.body.data.variants);
      expect(v["Crimson"]).toMatchObject({ id: ids["Red"], price_minor: 500 });
      expect(v["Crimson"]!.inventory.on_hand).toBe(3);
      expect(v["Blue"]!.id).toBe(ids["Blue"]);
    });

    it("previews renames the same way (nothing removed)", async () => {
      const res = await catalog
        .post(`/products/${id}/options/preview`, {
          options: [{ name: "Shade", values: ["Crimson", "Navy"] }],
          renames: {
            options: [{ from: "Color", to: "Shade" }],
            values: [{ option: "Shade", from: "Blue", to: "Navy" }],
          },
        })
        .expect(200);
      expect(res.body.data.remove).toEqual([]);
      expect(res.body.data.keep).toHaveLength(2);
    });

    it("saves table edits, new variants and product fields together", async () => {
      const res = await admin
        .patch(`/products/${id}`, {
          title: `Renamed ${RUN}`,
          variant_setup: {
            options: [{ name: "Color", values: ["Crimson", "Blue", "Green"] }],
            variants: [
              { combination: ["Crimson"], price_minor: 550, on_hand: 10 },
              { combination: ["Blue"], price_minor: 600 },
              { combination: ["Green"], price_minor: 700, on_hand: 1 },
            ],
          },
        })
        .expect(200);
      expect(res.body.data.title).toBe(`Renamed ${RUN}`);
      const v = byTitle(res.body.data.variants);
      expect(v["Crimson"]).toMatchObject({ price_minor: 550, inventory: { on_hand: 10 } });
      expect(v["Green"]).toMatchObject({ price_minor: 700, inventory: { on_hand: 1 } });
      const moves = await admin.get(`/inventory/movements?variant_id=${v["Crimson"]!.id}`);
      expect(moves.body.data[0]).toMatchObject({
        movement_type: "correction",
        quantity_before: 3,
        quantity_after: 10,
      });
    });

    it("reports every bad row, and changes nothing", async () => {
      const res = await admin
        .patch(`/products/${id}`, {
          title: `Should not stick ${RUN}`,
          variant_setup: {
            options: [{ name: "Color", values: ["Crimson", "Blue", "Green"] }],
            variants: [
              { combination: ["Crimson"], price_minor: 900, compare_at_minor: 100 },
              { combination: ["Purple"], price_minor: 100 },
            ],
          },
        })
        .expect(422);
      const paths = res.body.error.fields.map((f: { path: string }) => f.path);
      expect(paths).toEqual(expect.arrayContaining(["variant_setup.variants.0.compare_at_minor"]));
      const after = await admin.get(`/products/${id}`).expect(200);
      expect(after.body.data.title).toBe(`Renamed ${RUN}`);
    });

    it("needs confirmation to remove variants", async () => {
      const res = await admin
        .patch(`/products/${id}`, {
          variant_setup: { options: [{ name: "Color", values: ["Crimson", "Blue"] }] },
        })
        .expect(409);
      expect(res.body.error.code).toBe("VARIANT_REMOVAL_REQUIRES_CONFIRMATION");
      const ok = await admin
        .patch(`/products/${id}`, {
          variant_setup: {
            options: [{ name: "Color", values: ["Crimson", "Blue"] }],
            confirm_removals: true,
          },
        })
        .expect(200);
      expect(ok.body.data.variants).toHaveLength(2);
    });

    it("needs inventory.adjust to set stock from the table", async () => {
      const res = await catalog
        .patch(`/products/${id}`, {
          variant_setup: {
            options: [{ name: "Color", values: ["Crimson", "Blue"] }],
            variants: [{ combination: ["Blue"], on_hand: 50 }],
          },
        })
        .expect(403);
      expect(res.body.error.fields[0].path).toBe("variants");
      await catalog
        .patch(`/products/${id}`, {
          variant_setup: {
            options: [{ name: "Color", values: ["Crimson", "Blue"] }],
            variants: [{ combination: ["Blue"], price_minor: 650 }],
          },
        })
        .expect(200);
    });
  });
});
