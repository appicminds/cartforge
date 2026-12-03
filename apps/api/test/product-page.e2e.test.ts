import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import { lowStock } from "../src/storefront/storefront.service";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN = SEED_STORES.main.id;

describe("product page details and extras", () => {
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const cleanup: (() => Promise<unknown>)[] = [];

  const pub = (path: string) =>
    request(app.getHttpServer()).get(`/api/v1/storefront${path}`).set("X-Store-Id", MAIN);

  beforeAll(async () => {
    app = await createTestApp();
    owner = api(app, await login(app, "owner@cartforge.test"), MAIN);
  });
  afterAll(async () => {
    for (const c of cleanup.reverse()) await c();
    await prisma.$disconnect();
    await app.close();
  });

  it("saves badge, highlights, notes and care, and shows them in the storefront", async () => {
    const p = (
      await owner
        .post("/products", {
          title: `Botanical suit ${RUN}`,
          price_minor: 270000,
          compare_at_minor: 600000,
          status: "active",
          inventory_tracking: false,
          badge: "Bestseller",
          highlights: ["Stitched", "2 pieces: shirt + trouser", "  Cotton cambric "],
          fit_note: "Relaxed fit — between sizes? Size down",
          model_note: "Model is 5′6″ and wears size S",
          care_html: "<p>Hand wash cold</p><script>alert(1)</script>",
        })
        .expect(201)
    ).body.data;
    expect(p).toMatchObject({
      badge: "Bestseller",
      highlights: ["Stitched", "2 pieces: shirt + trouser", "Cotton cambric"],
      fit_note: "Relaxed fit — between sizes? Size down",
      model_note: "Model is 5′6″ and wears size S",
    });
    expect(p.care_html).toContain("Hand wash cold");
    expect(p.care_html).not.toContain("script");

    // Clearing and editing.
    const upd = (
      await owner
        .patch(`/products/${p.id}`, { badge: "", highlights: ["Stitched"], fit_note: null })
        .expect(200)
    ).body.data;
    expect(upd).toMatchObject({ badge: null, highlights: ["Stitched"], fit_note: null });

    const shop = (await pub(`/products/${p.handle}`).expect(200)).body.data;
    expect(shop).toMatchObject({
      badge: null,
      highlights: ["Stitched"],
      model_note: "Model is 5′6″ and wears size S",
    });
    expect(shop.care_html).toContain("Hand wash cold");

    await owner
      .patch(`/products/${p.id}`, { highlights: Array.from({ length: 7 }, (_, i) => `h${i}`) })
      .expect(422);
  });

  it("stores colour swatches and image labels; shows low stock only when it's low", async () => {
    const p = (
      await owner.post("/products", { title: `Swatch suit ${RUN}`, price_minor: 4799 }).expect(201)
    ).body.data;
    const applied = (
      await owner
        .put(`/products/${p.id}/options`, {
          options: [
            { name: "Colour", values: ["Ivory", "Rose"], swatches: { Ivory: "#EFE6D6" } },
            { name: "Size", values: ["S", "M"] },
          ],
        })
        .expect(200)
    ).body.data;
    expect(applied).toBeTruthy();
    await owner
      .put(`/products/${p.id}/options`, {
        options: [{ name: "Colour", values: ["Ivory"], swatches: { Ivory: "ivory" } }],
      })
      .expect(422);

    const detail = (await owner.get(`/products/${p.id}`).expect(200)).body.data;
    const colour = detail.options.find((o: { name: string }) => o.name === "Colour");
    expect(colour.values.map((v: { swatch: string | null }) => v.swatch)).toEqual([
      "#efe6d6",
      null,
    ]);

    // Stock: S/Ivory has 3 (low), M/Ivory has 40 (not shown), the rest 0.
    const byTitle = new Map(
      detail.variants.map((v: { title: string; id: string }) => [v.title, v.id]),
    );
    for (const [title, qty] of [
      ["Ivory / S", 3],
      ["Ivory / M", 40],
    ] as const) {
      await owner
        .post("/inventory/adjustments", {
          variant_id: byTitle.get(title),
          mode: "set",
          quantity: qty,
          reason: "received",
        })
        .expect(201);
    }
    await owner
      .patch(`/products/${p.id}/variants`, {
        variant_ids: detail.variants.map((v: { id: string }) => v.id),
        set: { price_minor: 4799 },
      })
      .expect(200);
    await owner.post(`/products/${p.id}/publish`).expect(200);

    const shop = (await pub(`/products/${p.handle}`).expect(200)).body.data;
    expect(shop.options[0]).toEqual({
      name: "Colour",
      values: ["Ivory", "Rose"],
      swatches: { Ivory: "#efe6d6" },
    });
    expect(shop.options[1]).toEqual({ name: "Size", values: ["S", "M"] });
    const low = Object.fromEntries(
      shop.variants.map((v: { title: string; low_stock: number | null }) => [v.title, v.low_stock]),
    );
    expect(low).toEqual({
      "Ivory / S": 3,
      "Ivory / M": null,
      "Rose / S": null,
      "Rose / M": null,
    });
  });

  it("low stock helper: tracked, in stock and under the threshold only", () => {
    expect(lowStock(false, 2, null)).toBeNull();
    expect(lowStock(true, 0, null)).toBeNull();
    expect(lowStock(true, 10, null)).toBe(10);
    expect(lowStock(true, 11, null)).toBeNull();
    expect(lowStock(true, 4, 3)).toBeNull();
    expect(lowStock(true, 3, 3)).toBe(3);
  });

  it("extras: cheapest delivery, bundle offer for this product, order count hidden below 10", async () => {
    const p = (
      await owner
        .post("/products", {
          title: `Extras suit ${RUN}`,
          price_minor: 270000,
          status: "active",
          inventory_tracking: false,
        })
        .expect(201)
    ).body.data;
    const other = (
      await owner
        .post("/products", {
          title: `Unrelated ${RUN}`,
          price_minor: 1000,
          status: "active",
          inventory_tracking: false,
        })
        .expect(201)
    ).body.data;

    const ship = (
      await owner
        .post("/shipping-methods", {
          name: `Courier ${RUN}`,
          price_minor: 1, // cheapest
          free_over_minor: 300000,
          min_days: 2,
          max_days: 4,
        })
        .expect(201)
    ).body.data;
    cleanup.push(() => owner.delete(`/shipping-methods/${ship.id}`));

    const forOther = (
      await owner
        .post("/discounts", {
          title: `Other bundle ${RUN}`,
          method: "automatic",
          kind: "products",
          value_type: "fixed",
          value: 999_999_999,
          min_quantity: 2,
          target: { all: false, product_ids: [other.id], collection_ids: [] },
        })
        .expect(201)
    ).body.data;
    cleanup.push(() => owner.delete(`/discounts/${forOther.id}`));
    const mine = (
      await owner
        .post("/discounts", {
          title: `Buy 2 save ${RUN}`,
          method: "automatic",
          kind: "products",
          value_type: "fixed",
          value: 99_999_999,
          min_quantity: 2,
          target: { all: false, product_ids: [p.id], collection_ids: [] },
        })
        .expect(201)
    ).body.data;
    cleanup.push(() => owner.delete(`/discounts/${mine.id}`));

    const x = (await pub(`/products/${p.handle}/extras`).expect(200)).body.data;
    expect(x.currency).toBe("USD");
    expect(x.order_count).toBeNull();
    expect(x.delivery).toEqual({
      name: `Courier ${RUN}`,
      price_minor: 1,
      free_over_minor: 300000,
      min_days: 2,
      max_days: 4,
    });
    expect(x.bundle).toEqual({
      title: `Buy 2 save ${RUN}`,
      min_quantity: 2,
      value_type: "fixed",
      value: 99_999_999,
    });

    await pub(`/products/no-such-product-${RUN}/extras`).expect(404);
  });
});
