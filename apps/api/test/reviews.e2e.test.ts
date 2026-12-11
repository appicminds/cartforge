import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { ExtensionsService } from "../src/extensions/extensions.service";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN_STORE = "00000000-0000-4000-8000-000000000001";

/**
 * Reviews app, step 2 (docs/APPS.md §3): moderation, replies, bulk actions, reviews
 * added by hand, and the star average kept on each product.
 */
describe("reviews", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let owner: ReturnType<typeof api>;
  let catalog: ReturnType<typeof api>;
  let storeId = "";
  let otherStoreProduct = "";
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const http = () => request(app.getHttpServer());
  let lamp = "";
  let chair = "";

  const rating = async (productId: string) => {
    const p = await prisma.product.findUniqueOrThrow({ where: { id: productId } });
    return { avg: Number(p.rating_avg), count: p.rating_count };
  };
  const add = async (body: object) =>
    (await owner.post("/reviews", body).expect(201)).body.data as { id: string; status: string };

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
        .send({ store_name: `Reviews Store ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    const mk = async (title: string) =>
      (await owner.post("/products", { title: `${title} ${RUN}`, price_minor: 1000 }).expect(201))
        .body.data.id as string;
    lamp = await mk("Brass Lamp");
    chair = await mk("Oak Chair");

    // A catalog manager in this store: can read reviews, can't moderate them.
    const user = await prisma.user.findUniqueOrThrow({
      where: { email: "catalog@cartforge.test" },
    });
    const role = await prisma.role.findUniqueOrThrow({
      where: { store_id_key: { store_id: storeId, key: "catalog_manager" } },
    });
    await prisma.storeMembership.create({
      data: { store_id: storeId, user_id: user.id, role_id: role.id, status: "active" },
    });
    catalog = api(app, await login(app, "catalog@cartforge.test"), storeId);

    const mainOwner = api(app, await login(app, "owner@cartforge.test"), MAIN_STORE);
    otherStoreProduct = (
      await mainOwner.post("/products", { title: `Elsewhere ${RUN}`, price_minor: 500 }).expect(201)
    ).body.data.id;
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  it("answers 404 APP_NOT_INSTALLED until Reviews is installed", async () => {
    const res = await owner.get("/reviews").expect(404);
    expect(res.body.error.code).toBe("APP_NOT_INSTALLED");
    await owner.post("/apps/reviews/install").expect(201);
    await owner.get("/reviews").expect(200);
  });

  it("adds reviews by hand: unverified, validated, only for this store's products", async () => {
    const bad = await owner
      .post("/reviews", { product_id: lamp, rating: 6, author_name: " " })
      .expect(422);
    expect(bad.body.error.fields.map((f: { path: string }) => f.path).sort()).toEqual([
      "author_name",
      "rating",
    ]);
    await owner
      .post("/reviews", { product_id: otherStoreProduct, rating: 5, author_name: "Ayesha" })
      .expect(422);

    const r = (
      await owner
        .post("/reviews", {
          product_id: lamp,
          rating: 5,
          title: "Lovely light",
          body: "Warm and bright.",
          author_name: "Ayesha K.",
          author_email: "Ayesha@Example.com",
        })
        .expect(201)
    ).body.data;
    expect(r).toMatchObject({
      status: "published",
      source: "admin",
      verified: false,
      author_email: "ayesha@example.com",
      product: { id: lamp },
    });
    expect(r.published_at).not.toBeNull();
    expect(await rating(lamp)).toEqual({ avg: 5, count: 1 });

    // Pending reviews don't count towards the stars.
    await add({ product_id: lamp, rating: 2, author_name: "Bilal", status: "pending" });
    expect(await rating(lamp)).toEqual({ avg: 5, count: 1 });
  });

  it("only staff with reviews.moderate can change reviews", async () => {
    await catalog.get("/reviews").expect(200);
    await catalog.post("/reviews", { product_id: lamp, rating: 4, author_name: "X" }).expect(403);
    await catalog.post("/reviews/bulk", { ids: [lamp], action: "publish" }).expect(403);
  });

  it("publishes, hides and features a review, and keeps the product's stars up to date", async () => {
    const pending = (await owner.get(`/reviews?status=pending&product_id=${lamp}`).expect(200)).body
      .data[0];
    expect(pending.published_at).toBeNull();

    const published = (
      await owner.patch(`/reviews/${pending.id}`, { status: "published" }).expect(200)
    ).body.data;
    expect(published.published_at).not.toBeNull();
    expect(await rating(lamp)).toEqual({ avg: 3.5, count: 2 });

    await owner.patch(`/reviews/${pending.id}`, { status: "hidden" }).expect(200);
    expect(await rating(lamp)).toEqual({ avg: 5, count: 1 });

    // Publishing again keeps the first publish date.
    const again = (
      await owner
        .patch(`/reviews/${pending.id}`, { status: "published", featured: true })
        .expect(200)
    ).body.data;
    expect(again.published_at).toBe(published.published_at);
    expect(again.featured).toBe(true);

    await owner.patch(`/reviews/${pending.id}`, {}).expect(422);
    await owner.patch(`/reviews/${pending.id}`, { status: "deleted" }).expect(422);
  });

  it("replies in public and removes the reply", async () => {
    const id = (await owner.get(`/reviews?product_id=${lamp}&rating=5`).expect(200)).body.data[0]
      .id;
    const r = (await owner.patch(`/reviews/${id}`, { reply: "  Thank you, Ayesha!  " }).expect(200))
      .body.data;
    expect(r.reply).toMatchObject({ body: "Thank you, Ayesha!" });
    const cleared = (await owner.patch(`/reviews/${id}`, { reply: null }).expect(200)).body.data;
    expect(cleared.reply).toBeNull();
  });

  it("lists by tab with filters, search, sort and pages, and sums up the stars", async () => {
    await add({ product_id: chair, rating: 4, author_name: "Hira M.", body: "Sturdy oak." });
    await add({ product_id: chair, rating: 1, author_name: "Spam Bot", status: "pending" });

    const all = (await owner.get("/reviews?status=all&sort=highest").expect(200)).body;
    expect(all.meta.total).toBe(4);
    expect(all.data.map((r: { rating: number }) => r.rating)).toEqual([5, 4, 2, 1]);

    const search = (await owner.get("/reviews?q=sturdy").expect(200)).body.data;
    expect(search.map((r: { author_name: string }) => r.author_name)).toEqual(["Hira M."]);
    const byProduct = (await owner.get(`/reviews?q=oak%20chair`).expect(200)).body.meta.total;
    expect(byProduct).toBe(2);

    const page2 = (await owner.get("/reviews?page=2&page_size=3").expect(200)).body;
    expect(page2.data).toHaveLength(1);
    expect(page2.meta.total_pages).toBe(2);

    await owner.get("/reviews?status=nope").expect(422);
    await owner.get("/reviews?rating=9").expect(422);

    const stats = (await owner.get("/reviews/stats").expect(200)).body.data;
    expect(stats).toEqual({
      average: 3.67,
      published: 3,
      by_rating: [0, 1, 0, 1, 1],
      counts: { pending: 1, published: 3, hidden: 0, spam: 0 },
    });
    const forChair = (await owner.get(`/reviews/stats?product_id=${chair}`).expect(200)).body.data;
    expect(forChair.published).toBe(1);
  });

  it("bulk actions apply to this store's reviews only", async () => {
    const ids = (await owner.get("/reviews?status=all").expect(200)).body.data.map(
      (r: { id: string }) => r.id,
    );
    const foreign = await prisma.review.create({
      data: {
        store_id: MAIN_STORE,
        product_id: otherStoreProduct,
        rating: 5,
        author_name: "Elsewhere",
        source: "admin",
        status: "pending",
      },
    });

    const res = (
      await owner.post("/reviews/bulk", { ids: [...ids, foreign.id], action: "spam" }).expect(200)
    ).body.data;
    expect(res.updated).toBe(4);
    expect((await prisma.review.findUniqueOrThrow({ where: { id: foreign.id } })).status).toBe(
      "pending",
    );
    expect(await rating(lamp)).toEqual({ avg: 0, count: 0 });

    await owner.post("/reviews/bulk", { ids, action: "publish" }).expect(200);
    expect(await rating(chair)).toEqual({ avg: 2.5, count: 2 });

    const one = ids[0];
    await owner.delete(`/reviews/${one}`).expect(204);
    await owner.get(`/reviews/${one}`).expect(404);
    expect(
      await prisma.auditLog.count({ where: { store_id: storeId, action: "review.deleted" } }),
    ).toBe(1);
    await owner.post("/reviews/bulk", { ids: [], action: "hide" }).expect(422);
    await prisma.review.delete({ where: { id: foreign.id } });
  });

  it("uninstalling hides reviews; 30 days later they're deleted and the stars reset", async () => {
    expect((await rating(chair)).count).toBeGreaterThan(0);
    await owner.delete("/apps/reviews").expect(200);
    await owner.get("/reviews").expect(404);
    expect(await prisma.review.count({ where: { store_id: storeId } })).toBeGreaterThan(0);

    await prisma.storeApp.updateMany({
      where: { store_id: storeId },
      data: { uninstalled_at: new Date(Date.now() - 31 * 86_400_000) },
    });
    await app.get(ExtensionsService).purgeExpired();
    expect(await prisma.review.count({ where: { store_id: storeId } })).toBe(0);
    expect(await rating(chair)).toEqual({ avg: 0, count: 0 });
  });
});
