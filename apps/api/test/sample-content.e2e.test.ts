import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/** "Add sample products" for the Noor theme: collections, products, pictures, banners. */
describe("theme sample content", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let themeId = "";
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    process.env.CARTFORGE_EDITION = "saas";
    app = await createTestApp();
    const merchant = await login(app, "other@cartforge.test");
    storeId = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Samples ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    themeId = (await owner.post("/themes", { preset: "noor" }).expect(201)).body.data.id;
  }, 60_000);

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  it("adds the collections, products and banner pictures, in steps, and only once", async () => {
    const before = (await owner.get(`/themes/${themeId}/sample-content`).expect(200)).body.data;
    expect(before).toMatchObject({ done: false, products_added: 0, products_total: 51 });

    let progress = before;
    for (let i = 0; i < 40 && !progress.done; i++)
      progress = (await owner.post(`/themes/${themeId}/sample-content`, {}).expect(200)).body.data;
    expect(progress).toMatchObject({ done: true, products_added: 51 });

    const products = await prisma.product.findMany({
      where: { store_id: storeId, deleted_at: null },
      include: { variants: { where: { deleted_at: null } }, media: true },
    });
    expect(products).toHaveLength(51);
    const dantel = products.find((p) => p.handle === "c-3007-black-dantel-abaya")!;
    expect(dantel).toMatchObject({
      status: "active",
      product_type: "variable",
      title: "C 3007 Black Dantel Abaya",
    });
    expect(dantel.variants).toHaveLength(5); // Sizes 52" to 60", in inches only.
    // AED 550 in rupees.
    expect(dantel.variants.every((v) => v.price_minor === 41_800n && !v.inventory_tracking)).toBe(
      true,
    );
    expect(dantel.media).toHaveLength(1);
    // Sold out in the design: stock is tracked and there is none.
    const soldOut = products.find((p) => p.handle === "c-2812-royal-berry-tweed-abaya")!;
    expect(soldOut.variants.every((v) => v.inventory_tracking)).toBe(true);

    const best = await prisma.collection.findFirstOrThrow({
      where: { store_id: storeId, handle: "best-sellers" },
      include: { products: true },
    });
    expect(best.status).toBe("active");
    expect(best.products).toHaveLength(12);
    expect(best.image_asset_id).toBeTruthy();

    // Banners and column pictures went into the theme's empty picture slots.
    const theme = (await owner.get(`/themes/${themeId}`).expect(200)).body.data;
    const home = theme.data.templates.home;
    const find = (type: string) => home.find((s: { type: string }) => s.type === type);
    expect(find("hero_products").settings.image).toBeTruthy();
    expect(find("image_with_text").settings.image).toBeTruthy();
    expect(
      find("multicolumn").blocks.every(
        (b: { settings: { image: string | null } }) => b.settings.image,
      ),
    ).toBe(true);

    // The storefront shows them, sold-out ones as unavailable.
    const listed = await http()
      .get("/api/v1/storefront/products?collection=best-sellers&page_size=24")
      .set("X-Store-Id", storeId)
      .expect(200);
    expect(JSON.stringify(listed.body)).toContain("C 2895 Black Sequins Tweed Abaya");
    // Sample labels: best sellers are "Most desired", and everything is new.
    const card = listed.body.data.find(
      (p: { title: string }) => p.title === "C 2895 Black Sequins Tweed Abaya",
    );
    expect(card.labels.map((l: { key: string }) => l.key)).toEqual(["new", "most_desired"]);
    const berry = await http()
      .get("/api/v1/storefront/products/c-2812-royal-berry-tweed-abaya")
      .set("X-Store-Id", storeId)
      .expect(200);
    expect(berry.body.data.available).toBe(false);
    // The sample Sheila add-on: included standard, customized for AED 50 (in rupees).
    expect(berry.body.data.addons).toHaveLength(1);
    expect(
      berry.body.data.addons[0].options.map((o: { label: string; price_minor: number }) => [
        o.label,
        o.price_minor,
      ]),
    ).toEqual([
      ["Standard sheila", 0],
      ["Customized sheila", 3800],
    ]);

    // Running it again changes nothing.
    const again = (await owner.post(`/themes/${themeId}/sample-content`, {}).expect(200)).body.data;
    expect(again).toMatchObject({ done: true, products_added: 51 });
    expect(await prisma.product.count({ where: { store_id: storeId, deleted_at: null } })).toBe(51);
  }, 600_000);

  it("is only offered by themes that have sample content", async () => {
    const minimal = (await owner.post("/themes", { preset: "minimal" }).expect(201)).body.data.id;
    await owner.post(`/themes/${minimal}/sample-content`, {}).expect(422);
  });
});
