import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/**
 * Reviews app, step 14 (docs/APPS.md §6.13): highlights picked from a review's text, and
 * the product page's Review highlights block data.
 */
describe("review highlights", () => {
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let edition: string | undefined;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const product = { id: "", handle: "" };
  const http = () => request(app.getHttpServer());
  const page = (limit?: number) =>
    http()
      .get(
        `/api/v1/storefront/products/${product.handle}/highlights${limit ? `?limit=${limit}` : ""}`,
      )
      .set("X-Store-Id", storeId);
  const review = async (body: string, status = "published", name = "Hina S.") =>
    (
      await owner
        .post("/reviews", {
          product_id: product.id,
          rating: 5,
          body,
          author_name: name,
          author_email: `hl-${RUN}-${Math.random()}@example.com`,
          status,
        })
        .expect(201)
    ).body.data as { id: string };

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
        .send({ store_name: `Highlights ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    const p = (
      await owner
        .post("/products", {
          title: "Pillow",
          handle: `hl-pillow-${RUN}`,
          price_minor: 3000,
          status: "active",
          inventory_quantity: 9,
        })
        .expect(201)
    ).body.data;
    Object.assign(product, { id: p.id, handle: p.handle });
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  it("is not there until the app is installed", async () => {
    await page().expect(404);
    await owner.post("/apps/reviews/install").expect(201);
    expect((await page().expect(200)).body.data).toEqual([]);
  });

  it("adds words from the review itself, up to three, once each", async () => {
    const r = await review("Soft and cool all night.  I didn't expect to sleep this well!\nGreat.");
    const add = (text: string, status = 201) =>
      owner.post(`/reviews/${r.id}/highlights`, { text }).expect(status);

    // Line breaks and double spaces don't matter.
    const one = (await add("Soft and cool all night. I didn't expect to sleep this well!")).body
      .data;
    expect(one.highlights).toEqual([
      {
        id: expect.any(String),
        text: "Soft and cool all night. I didn't expect to sleep this well!",
        created_at: expect.any(String),
      },
    ]);
    const bad = await add("Words that are not there", 422);
    expect(bad.body.error.fields[0]).toMatchObject({
      path: "text",
      message: "Choose words from the review itself",
    });
    await add("short", 422);
    await add("Soft and cool all night. I didn't expect to sleep this well!", 409);
    await add("I didn't expect to sleep this well!");
    await add("Soft and cool all night.");
    const full = await add("cool all night", 409);
    expect(full.body.error.message).toMatch(/up to 3 highlights/);

    await owner
      .post(`/reviews/${crypto.randomUUID()}/highlights`, { text: "Soft and cool" })
      .expect(404);
    await owner.post("/reviews/not-a-uuid/highlights", { text: "Soft and cool" }).expect(404);
    // The review list carries them.
    const listed = (await owner.get("/reviews?status=all").expect(200)).body.data[0];
    expect(listed.highlights).toHaveLength(3);
  });

  it("shows the newest of published reviews on the product page, public data only", async () => {
    const hidden = await review("Arrived squashed but it fluffed up after a day.", "pending");
    await owner
      .post(`/reviews/${hidden.id}/highlights`, { text: "it fluffed up after a day" })
      .expect(201);

    const shown = (await page().expect(200)).body.data;
    expect(shown).toHaveLength(3);
    expect(shown[0]).toEqual({
      id: expect.any(String),
      text: "Soft and cool all night.",
      author_name: "Hina S.",
      rating: 5,
      verified: false,
    });
    expect(JSON.stringify(shown)).not.toMatch(/@example\.com|review_id|store_id/);
    expect((await page(1).expect(200)).body.data).toHaveLength(1);
    await page(11).expect(422);

    // Published: its highlight shows, newest first.
    await owner.patch(`/reviews/${hidden.id}`, { status: "published" }).expect(200);
    expect((await page().expect(200)).body.data[0].text).toBe("it fluffed up after a day");

    // Words no longer in the review (rewritten) aren't shown.
    await prisma.review.update({ where: { id: hidden.id }, data: { body: "Fine." } });
    expect((await page().expect(200)).body.data[0].text).toBe("Soft and cool all night.");
  });

  it("removes a highlight, and keeps stores apart", async () => {
    const r = (await owner.get("/reviews?status=all&sort=oldest").expect(200)).body.data[0];
    const h = r.highlights[0];
    const after = (await owner.delete(`/reviews/${r.id}/highlights/${h.id}`).expect(200)).body.data;
    expect(after.highlights).toHaveLength(2);
    await owner.delete(`/reviews/${r.id}/highlights/${h.id}`).expect(404);

    const audit = await prisma.auditLog.findMany({
      where: { store_id: storeId, action: { startsWith: "reviews.highlight_" } },
      select: { action: true },
    });
    expect(audit.filter((a) => a.action === "reviews.highlight_removed")).toHaveLength(1);

    const nw = await login(app, "owner@cartforge.test");
    const northwind = await prisma.store.findFirstOrThrow({ where: { name: "Northwind Goods" } });
    const other = api(app, nw, northwind.id);
    // Reviews on in the other store too, so the 404 is about the review, not the app. Put the
    // store back as it was afterwards: other tests expect Reviews off in Northwind.
    const before = await prisma.storeApp.findUnique({
      where: { store_id_app_key: { store_id: northwind.id, app_key: "reviews" } },
    });
    await other.post("/apps/reviews/install");
    try {
      await other
        .post(`/reviews/${r.id}/highlights`, { text: "Soft and cool all night." })
        .expect(404);
      await other.delete(`/reviews/${r.id}/highlights/${after.highlights[0].id}`).expect(404);
    } finally {
      if (before?.status !== "installed") await other.delete("/apps/reviews").expect(200);
    }
  });
});
