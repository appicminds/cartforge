import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/**
 * Foundry product page data: low-stock counts, delivery estimate, live offers,
 * the store's WhatsApp number and "Notify me when it's back".
 */
describe("Product page extras", () => {
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  let storeId: string;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const pub = () => request(app.getHttpServer());
  let product: { id: string; handle: string; variants: { id: string; title: string }[] };

  beforeAll(async () => {
    app = await createTestApp();
    // A store of its own, so shipping rates and discounts don't touch other tests.
    const s = await login(app, "platform@cartforge.test");
    const created = await api(app, s, SEED_STORES.main.id)
      .post("/stores", { store_name: `Page Extras ${RUN}`, currency: "PKR" })
      .expect(201);
    storeId = created.body.data.store_id;
    owner = api(app, s, storeId);

    const p = (
      await owner
        .post("/products", { title: `Lawn Suit ${RUN}`, status: "active", price_minor: 2700 })
        .expect(201)
    ).body.data;
    await owner
      .put(`/products/${p.id}/options`, {
        options: [
          { name: "Colour", values: ["Ivory"] },
          { name: "Size", values: ["S", "M", "XL"] },
        ],
        confirm_removals: true,
      })
      .expect(200);
    const detail = (await owner.get(`/products/${p.id}`).expect(200)).body.data;
    await owner
      .patch(`/products/${p.id}/variants`, {
        variant_ids: detail.variants.map((v: { id: string }) => v.id),
        set: { price_minor: 2700, compare_at_minor: 6000, inventory_tracking: true },
      })
      .expect(200);
    for (const v of detail.variants as { id: string; title: string }[]) {
      const qty = v.title.endsWith("/ S") ? 9 : v.title.endsWith("/ M") ? 40 : 0;
      if (qty)
        await owner
          .post("/inventory/adjustments", {
            variant_id: v.id,
            mode: "set",
            quantity: qty,
            reason: "received",
          })
          .expect(201);
    }
    product = { id: p.id, handle: detail.handle, variants: detail.variants };
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  const variant = (size: string) => product.variants.find((v) => v.title.endsWith(`/ ${size}`))!;

  it("shows only small stock counts, and the store's WhatsApp number", async () => {
    const res = await pub()
      .get(`/api/v1/storefront/products/${product.handle}`)
      .set("X-Store-Id", storeId)
      .expect(200);
    const left = Object.fromEntries(
      res.body.data.variants.map((v: { title: string; stock_left: number | null }) => [
        v.title,
        v.stock_left,
      ]),
    );
    expect(left).toEqual({ "Ivory / S": 9, "Ivory / M": null, "Ivory / XL": null });

    const store = (await owner.get("/store").expect(200)).body.data;
    await owner
      .put("/store", {
        name: store.name,
        timezone: "Asia/Karachi",
        unit_system: "metric",
        weight_unit: "kg",
        order_prefix: "#",
        order_suffix: "",
        address: null,
        business_country: "PK",
        whatsapp: "+92 300 1234567",
      })
      .expect(200);
    const sf = await pub().get("/api/v1/storefront/store").set("X-Store-Id", storeId).expect(200);
    expect(sf.body.data.whatsapp).toBe("923001234567");
    // Leaving it out of a later save keeps it.
    await owner
      .put("/store", {
        name: store.name,
        timezone: "Asia/Karachi",
        unit_system: "metric",
        weight_unit: "kg",
        order_prefix: "#",
        order_suffix: "",
        address: null,
      })
      .expect(200);
    expect((await owner.get("/store").expect(200)).body.data.whatsapp).toBe("923001234567");
  });

  it("estimates delivery and lists live offers for the product", async () => {
    const extras = () =>
      pub()
        .get(`/api/v1/storefront/products/${product.id}/extras`)
        .set("X-Store-Id", storeId)
        .expect(200)
        .then((r) => r.body.data);
    expect(await extras()).toEqual({ delivery: null, offers: [], order_count: null });

    await owner
      .post("/shipping-methods", {
        name: "Express",
        price_minor: 400,
        countries: ["PK"],
        min_days: 1,
        max_days: 2,
      })
      .expect(201);
    await owner
      .post("/shipping-methods", {
        name: "Standard",
        price_minor: 150,
        free_over_minor: 3000,
        countries: ["PK"],
        min_days: 2,
        max_days: 4,
      })
      .expect(201);
    const bundle = (
      await owner
        .post("/discounts", {
          title: "Buy 2, save 500",
          method: "automatic",
          kind: "order",
          value_type: "fixed",
          value: 500,
          min_quantity: 2,
        })
        .expect(201)
    ).body.data;
    // Codes and offers for other products aren't shown.
    await owner
      .post("/discounts", {
        title: "Code",
        method: "code",
        code: `X${RUN}`,
        kind: "order",
        value: 1000,
      })
      .expect(201);
    await owner
      .post("/discounts", {
        title: "Other products",
        method: "automatic",
        kind: "products",
        value: 1000,
        target: { all: false, product_ids: [bundle.id], collection_ids: [] },
      })
      .expect(201);

    const data = await extras();
    expect(data.delivery).toEqual({
      country: "PK",
      price_minor: 150,
      free_over_minor: 3000,
      min_days: 2,
      max_days: 4,
    });
    expect(data.offers).toEqual([
      expect.objectContaining({
        id: bundle.id,
        kind: "order",
        value_type: "fixed",
        value: 500,
        min_quantity: 2,
      }),
    ]);
  });

  it("saves back-in-stock requests and emails them once on restock", async () => {
    const xl = variant("XL");
    const ask = (email: string, variant_id = xl.id) =>
      pub()
        .post("/api/v1/storefront/stock-alerts")
        .set("X-Store-Id", storeId)
        .send({ variant_id, email });
    await ask(`Shopper-${RUN}@Example.com`).expect(201);
    await ask(`shopper-${RUN}@example.com`).expect(201); // same person, merged
    await ask("not-an-email").expect(422);
    await ask(`a-${RUN}@example.com`, "00000000-0000-4000-8000-00000000ffff").expect(404);

    let list = (await owner.get("/inventory/stock-alerts").expect(200)).body.data;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      email: `shopper-${RUN}@example.com`,
      variant_title: "Ivory / XL",
      notified_at: null,
    });

    await owner
      .post("/inventory/adjustments", {
        variant_id: xl.id,
        mode: "set",
        quantity: 3,
        reason: "received",
      })
      .expect(201);
    // The email goes out in the background after the stock change.
    for (let i = 0; i < 20 && !list[0].notified_at; i++) {
      await new Promise((r) => setTimeout(r, 100));
      list = (await owner.get("/inventory/stock-alerts").expect(200)).body.data;
    }
    expect(list[0].notified_at).not.toBeNull();
    expect(await prisma.stockAlert.count({ where: { store_id: storeId, notified_at: null } })).toBe(
      0,
    );
  });
});
