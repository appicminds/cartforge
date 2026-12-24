import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/**
 * Reviews app, step 3 (docs/APPS.md §3.3): what shoppers see. Published reviews
 * only, no private fields, nothing at all while the app isn't installed.
 */
describe("reviews on the storefront", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let lampId = "";
  const lamp = `sf-lamp-${RUN}`;
  const draft = `sf-draft-${RUN}`;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const shop = (path: string) =>
    request(app.getHttpServer()).get(`/api/v1/storefront${path}`).set("X-Store-Id", storeId);

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    process.env.CARTFORGE_EDITION = "saas";
    app = await createTestApp();
    const merchant = await login(app, "other@cartforge.test");
    storeId = (
      await request(app.getHttpServer())
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Storefront Reviews ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    lampId = (
      await owner
        .post("/products", { title: "Lamp", handle: lamp, price_minor: 1000, status: "active" })
        .expect(201)
    ).body.data.id;
    await owner
      .post("/products", { title: "Draft", handle: draft, price_minor: 1000, status: "draft" })
      .expect(201);
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  it("shows nothing while Reviews isn't installed", async () => {
    expect((await shop("/store").expect(200)).body.data.apps).toEqual([]);
    expect((await shop(`/products/${lamp}/reviews`).expect(404)).body.error.code).toBe(
      "APP_NOT_INSTALLED",
    );
    await shop("/reviews/featured").expect(404);
    expect((await shop(`/products/${lamp}`).expect(200)).body.data.rating).toBeNull();
  });

  it("lists published reviews with a summary, pages, sorts and a stars filter", async () => {
    // A theme made before the Reviews app existed (today's presets already carry its pieces).
    await owner.get("/themes").expect(200);
    type Data = { templates: { product: { type: string; blocks: { type: string }[] }[] } };
    for (const t of await prisma.theme.findMany({ where: { store_id: storeId } })) {
      const strip = (d: unknown) => {
        const data = structuredClone(d) as Data;
        data.templates.product = data.templates.product
          .filter((x) => x.type !== "product_reviews")
          .map((x) => ({ ...x, blocks: x.blocks.filter((b) => b.type !== "rating") }));
        return data as object;
      };
      await prisma.theme.update({
        where: { id: t.id },
        data: { data: strip(t.data), live_data: t.live_data ? strip(t.live_data) : undefined },
      });
    }
    const before = await prisma.theme.count({ where: { store_id: storeId } });
    await owner.post("/apps/reviews/install").expect(201);
    expect((await shop("/store").expect(200)).body.data.apps).toEqual(["reviews"]);

    // First install puts stars under the title and the reviews section in every theme.
    const themes = await prisma.theme.findMany({ where: { store_id: storeId } });
    expect(themes.length).toBe(before);
    expect(themes.length).toBeGreaterThan(0);
    for (const t of themes)
      for (const data of [t.data, t.live_data].filter(Boolean)) {
        const product = (data as Data).templates.product;
        const main = product.findIndex((x) => x.type === "main_product");
        expect(product[main + 1]?.type).toBe("product_reviews");
        expect(product[main]!.blocks.some((b) => b.type === "rating")).toBe(true);
      }

    const add = async (rating: number, author_name: string, extra: object = {}) =>
      (
        await owner
          .post("/reviews", {
            product_id: lampId,
            rating,
            author_name,
            author_email: `${author_name.toLowerCase()}@example.com`,
            body: `${author_name} wrote this`,
            ...extra,
          })
          .expect(201)
      ).body.data.id as string;
    const old = new Date(Date.now() - 86400_000).toISOString();
    await add(5, "Ana", { submitted_at: old });
    const bo = await add(4, "Bo");
    await add(1, "Cy", { submitted_at: new Date(Date.now() - 2 * 86400_000).toISOString() });
    await add(2, "Waiting", { status: "pending" });
    const hidden = await add(5, "Hidden");
    await owner.patch(`/reviews/${hidden}`, { status: "hidden" }).expect(200);
    await owner.patch(`/reviews/${bo}`, { reply: "Thanks Bo" }).expect(200);

    const res = await shop(`/products/${lamp}/reviews`).expect(200);
    expect(res.body.summary).toEqual({
      average: 3.33,
      count: 3,
      by_rating: [1, 0, 0, 1, 1],
      with_media: 0,
      verified: 0,
      attributes: [],
    });
    expect(res.body.meta).toMatchObject({ page: 1, page_size: 5, total: 3 });
    expect(res.body.data.map((r: { author_name: string }) => r.author_name)).toEqual([
      "Bo",
      "Ana",
      "Cy",
    ]);
    const first = res.body.data[0];
    expect(first.reply.body).toBe("Thanks Bo");
    // Nothing private leaves the API.
    for (const key of ["author_email", "order_id", "customer_id", "status", "source"])
      expect(first).not.toHaveProperty(key);
    expect(JSON.stringify(res.body)).not.toContain("@example.com");
    // Reviews the store added itself are left out of Google's data.
    expect(res.body.rich_results).toBeNull();

    const lowest = await shop(`/products/${lamp}/reviews?sort=lowest&page_size=2`).expect(200);
    expect(lowest.body.data.map((r: { rating: number }) => r.rating)).toEqual([1, 4]);
    expect(lowest.body.meta.total_pages).toBe(2);
    const page2 = await shop(`/products/${lamp}/reviews?sort=lowest&page_size=2&page=2`);
    expect(page2.body.data.map((r: { rating: number }) => r.rating)).toEqual([5]);
    const fives = await shop(`/products/${lamp}/reviews?rating=5`).expect(200);
    expect(fives.body.meta.total).toBe(1);
    expect(fives.body.summary.count).toBe(3);

    // "With photos" and "Verified buyers" filters, with counts for the chips.
    const ana = res.body.data.find((r: { author_name: string }) => r.author_name === "Ana").id;
    const cy = res.body.data.find((r: { author_name: string }) => r.author_name === "Cy").id;
    const asset = await prisma.mediaAsset.create({
      data: {
        store_id: storeId,
        storage_driver: "local",
        storage_key: `reviews/${RUN}.jpg`,
        url: `https://cdn.example.test/${RUN}.jpg`,
        mime_type: "image/jpeg",
        size_bytes: 10,
        checksum_sha256: "0".repeat(64),
        origin: "review",
      },
    });
    await prisma.reviewMedia.create({
      data: { store_id: storeId, review_id: ana, media_asset_id: asset.id },
    });
    await prisma.review.update({ where: { id: cy }, data: { verified: true } });
    const counted = (await shop(`/products/${lamp}/reviews`).expect(200)).body.summary;
    expect(counted).toMatchObject({ count: 3, with_media: 1, verified: 1 });
    const withPhotos = await shop(`/products/${lamp}/reviews?media=with`).expect(200);
    expect(withPhotos.body.data.map((r: { id: string }) => r.id)).toEqual([ana]);
    const buyers = await shop(`/products/${lamp}/reviews?verified=true`).expect(200);
    expect(buyers.body.data.map((r: { id: string }) => r.id)).toEqual([cy]);
    // Filters add up; the summary always counts every published review.
    const both = await shop(`/products/${lamp}/reviews?media=with&verified=true`).expect(200);
    expect(both.body.meta.total).toBe(0);
    expect(both.body.summary.count).toBe(3);
    const store = await shop(`/reviews?media=with`).expect(200);
    expect(store.body.data.map((r: { id: string }) => r.id)).toEqual([ana]);
    expect(store.body.summary).toMatchObject({ with_media: 1, verified: 1 });
    await shop(`/products/${lamp}/reviews?verified=yes`).expect(422);

    await shop(`/products/${lamp}/reviews?page_size=50`).expect(422);
    await shop(`/products/${draft}/reviews`).expect(404);
    await shop(`/products/nope-${RUN}/reviews`).expect(404);
  });

  it("puts featured reviews first and counts customers' reviews for Google", async () => {
    const cy = await prisma.review.findFirstOrThrow({
      where: { store_id: storeId, author_name: "Cy" },
    });
    await owner.patch(`/reviews/${cy.id}`, { featured: true }).expect(200);
    await prisma.review.create({
      data: {
        store_id: storeId,
        product_id: lampId,
        rating: 4,
        author_name: "Dee",
        status: "published",
        source: "email_request",
        verified: true,
        published_at: new Date(),
      },
    });
    const res = await shop(`/products/${lamp}/reviews`).expect(200);
    expect(res.body.data[0].author_name).toBe("Cy");
    expect(res.body.data[0].featured).toBe(true);
    expect(res.body.rich_results).toMatchObject({ average: 4, count: 1 });
    expect(
      res.body.rich_results.reviews.map((r: { author_name: string }) => r.author_name),
    ).toEqual(["Dee"]);
  });

  it("has a featured list for the carousel and stars on product data", async () => {
    const res = await shop("/reviews/featured?limit=3").expect(200);
    const names = res.body.data.map((r: { author_name: string }) => r.author_name);
    // Featured first (even below 4★), then the newest 4★ and up.
    expect(names[0]).toBe("Cy");
    expect(names).toHaveLength(3);
    expect(names).not.toContain("Hidden");
    expect(res.body.data[0].product).toMatchObject({ handle: lamp, title: "Lamp" });

    // The product's cached rating isn't refreshed by the direct insert above: 3 reviews.
    const product = (await shop(`/products/${lamp}`).expect(200)).body.data;
    expect(product.rating).toEqual({ average: 3.33, count: 3 });
    const list = (await shop(`/products?q=Lamp`).expect(200)).body.data;
    expect(list[0].rating).toEqual({ average: 3.33, count: 3 });
  });

  it("hides everything again after uninstall", async () => {
    await owner.delete("/apps/reviews").expect(200);
    expect((await shop("/store").expect(200)).body.data.apps).toEqual([]);
    await shop(`/products/${lamp}/reviews`).expect(404);
    expect((await shop(`/products/${lamp}`).expect(200)).body.data.rating).toBeNull();
  });
});
