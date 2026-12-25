import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/**
 * Reviews app, step 11 (docs/APPS.md §6.4): the store-wide review list the widgets use,
 * Helpful and Report on the storefront, and the Widgets gallery's "Add to theme".
 */
describe("review widgets", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let lampId = "";
  let mugId = "";
  const lamp = `w-lamp-${RUN}`;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const http = () => request(app.getHttpServer());
  const shop = (path: string) => http().get(`/api/v1/storefront${path}`).set("X-Store-Id", storeId);
  const shopPost = (path: string, ip: string, body: object = {}) =>
    http()
      .post(`/api/v1/storefront${path}`)
      .set("X-Store-Id", storeId)
      .set("X-Shopper-IP", ip)
      .send(body);
  const ids: Record<string, string> = {};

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
        .send({ store_name: `Widgets ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    await owner.get("/themes").expect(200);
    lampId = (
      await owner
        .post("/products", { title: "Lamp", handle: lamp, price_minor: 1000, status: "active" })
        .expect(201)
    ).body.data.id;
    mugId = (
      await owner
        .post("/products", { title: "Mug", price_minor: 500, status: "active" })
        .expect(201)
    ).body.data.id;
    await owner.post("/apps/reviews/install").expect(201);
    const day = 86400_000;
    const add = async (
      name: string,
      product: string,
      rating: number,
      daysAgo: number,
      extra = {},
    ) => {
      ids[name] = (
        await owner
          .post("/reviews", {
            product_id: product,
            rating,
            author_name: name,
            author_email: `${name.toLowerCase()}@example.com`,
            body: `${name} wrote this`,
            submitted_at: new Date(Date.now() - daysAgo * day).toISOString(),
            ...extra,
          })
          .expect(201)
      ).body.data.id as string;
    };
    await add("Ana", lampId, 5, 3);
    await add("Bo", lampId, 3, 2);
    await add("Cy", mugId, 4, 1);
    await add("Dee", mugId, 1, 0);
    await add("Waiting", mugId, 5, 0, { status: "pending" });
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  it("lists the whole store's published reviews with a store-wide summary", async () => {
    const r = (await shop("/reviews").expect(200)).body;
    expect(r.summary).toEqual({
      average: 3.25,
      count: 4,
      by_rating: [1, 0, 1, 1, 1],
      with_media: 0,
      verified: 0,
      attributes: [],
    });
    expect(r.data.map((x: { author_name: string }) => x.author_name)).toEqual([
      "Dee",
      "Cy",
      "Bo",
      "Ana",
    ]);
    expect(r.data[0].product).toMatchObject({ title: "Mug" });
    expect(r.data[0]).toMatchObject({ helpful_count: 0 });
    // Never anything private.
    for (const key of ["author_email", "order_id", "customer_id", "submitted_ip_hash"])
      expect(r.data[0]).not.toHaveProperty(key);

    const names = async (qs: string) =>
      (await shop(`/reviews?${qs}`).expect(200)).body.data.map(
        (x: { author_name: string }) => x.author_name,
      );
    expect(await names("sort=oldest")).toEqual(["Ana", "Bo", "Cy", "Dee"]);
    expect(await names("min_rating=4")).toEqual(["Cy", "Ana"]);
    expect(await names("rating=3")).toEqual(["Bo"]);
    expect(await names("media=photo")).toEqual([]);
    expect(await names("page_size=2&page=2")).toEqual(["Bo", "Ana"]);
    await shop("/reviews?media=gif").expect(422);
  });

  it("counts Helpful once per shopper and sorts by it", async () => {
    const vote = (id: string, ip: string) => shopPost(`/reviews/${id}/helpful`, ip);
    expect((await vote(ids.Bo!, "203.0.113.1").expect(200)).body.data).toEqual({
      helpful_count: 1,
    });
    expect((await vote(ids.Bo!, "203.0.113.1").expect(200)).body.data).toEqual({
      helpful_count: 1,
    });
    expect((await vote(ids.Bo!, "203.0.113.2").expect(200)).body.data).toEqual({
      helpful_count: 2,
    });
    await vote(ids.Cy!, "203.0.113.1").expect(200);
    await vote(ids.Waiting!, "203.0.113.1").expect(404);
    await vote("not-a-review", "203.0.113.1").expect(404);

    const sorted = (await shop(`/products/${lamp}/reviews?sort=most_helpful`).expect(200)).body;
    expect(
      sorted.data.map((x: { author_name: string; helpful_count: number }) => [
        x.author_name,
        x.helpful_count,
      ]),
    ).toEqual([
      ["Bo", 2],
      ["Ana", 0],
    ]);
    expect((await shop("/reviews?sort=most_helpful").expect(200)).body.data[0].author_name).toBe(
      "Bo",
    );
    // The raw address is never kept.
    const votes = await prisma.reviewVote.findMany({ where: { review_id: ids.Bo } });
    expect(votes).toHaveLength(2);
    for (const v of votes) expect(v.voter_hash).toMatch(/^[0-9a-f]{64}$/);
  });

  it("lets shoppers report a review once each; the store sees the count", async () => {
    const report = (ip: string, body: object) => shopPost(`/reviews/${ids.Dee}/report`, ip, body);
    expect((await report("198.51.100.7", { reason: "offensive" }).expect(200)).body.data).toEqual({
      reported: true,
    });
    await report("198.51.100.7", { reason: "spam" }).expect(200);
    await report("198.51.100.8", {}).expect(200);
    await report("198.51.100.9", { reason: "boring" }).expect(422);
    const rows = await prisma.reviewReport.findMany({
      where: { review_id: ids.Dee },
      orderBy: { created_at: "asc" },
    });
    expect(rows.map((x) => x.reason)).toEqual(["offensive", "other"]);

    const reported = (await owner.get("/reviews?reported=true").expect(200)).body.data;
    expect(
      reported.map((x: { id: string; report_count: number }) => [x.id, x.report_count]),
    ).toEqual([[ids.Dee, 2]]);
    // Still published: reports don't hide a review on their own, and shoppers never see the count.
    const pub = (await shop("/reviews?rating=1").expect(200)).body.data[0];
    expect(pub.id).toBe(ids.Dee);
    expect(pub).not.toHaveProperty("report_count");
  });

  it("adds widgets to the live theme once, and makes the All reviews page", async () => {
    const view = (await owner.get("/reviews/widgets").expect(200)).body.data;
    expect(view.theme).toMatchObject({ id: expect.any(String) });
    const added = (v: { widgets: { key: string; added: boolean }[] }) =>
      Object.fromEntries(v.widgets.map((w) => [w.key, w.added]));
    expect(added(view)).toEqual({
      product_reviews: true,
      rating: true,
      reviews_carousel: false,
      reviews_photos: false,
      reviews_badge: false,
      reviews_popup: false,
      all_reviews: false,
      review_highlights: false,
    });
    expect(view.page).toBeNull();

    const after = (await owner.post("/reviews/widgets/reviews_carousel").expect(200)).body.data;
    expect(added(after).reviews_carousel).toBe(true);
    await owner.post("/reviews/widgets/reviews_carousel").expect(200);
    const theme = await prisma.theme.findFirstOrThrow({
      where: { store_id: storeId, role: "live" },
    });
    type T = { templates: { home: { type: string }[] }; groups: { footer: { type: string }[] } };
    for (const data of [theme.data, theme.live_data] as T[])
      expect(data.templates.home.filter((s) => s.type === "reviews_carousel")).toHaveLength(1);

    await owner.post("/reviews/widgets/reviews_popup").expect(200);
    const popup = (await prisma.theme.findFirstOrThrow({ where: { id: theme.id } })).live_data as T;
    expect(popup.groups.footer[0]!.type).toBe("reviews_popup");

    // A page of the store's own already uses the "reviews" handle: the new page takes another.
    await owner.post("/pages", { title: "Our reviews policy", handle: "reviews" }).expect(201);
    const withPage = (await owner.post("/reviews/widgets/all_reviews").expect(200)).body.data;
    expect(added(withPage).all_reviews).toBe(true);
    expect(withPage.page).toMatchObject({ handle: "reviews-2", title: "Reviews" });
    await owner.post("/reviews/widgets/all_reviews").expect(200);
    expect(
      await prisma.page.count({ where: { store_id: storeId, template_suffix: "reviews" } }),
    ).toBe(1);

    const store = (await shop("/store").expect(200)).body.data;
    expect(store.review_style.page).toBe("/pages/reviews-2");
    const page = (await shop("/pages/reviews-2").expect(200)).body.data;
    expect(page.template_suffix).toBe("reviews");

    await owner.post("/reviews/widgets/nope").expect(404);
    const audit = await prisma.auditLog.count({
      where: { store_id: storeId, action: "reviews.widget_added" },
    });
    expect(audit).toBeGreaterThanOrEqual(3);
  });
});
