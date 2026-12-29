import type { AddressInfo } from "node:net";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { ReviewRequestsService } from "@shopsyard-app/reviews/api";
import { appModeFromEnv } from "../src/app-split/app-mode";
import { ExtensionsService } from "../src/extensions/extensions.service";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const DAY = 86_400_000;

/**
 * Reviews in its own container (plan: "Running apps apart from the main system"), as on the
 * server (compose.yml: `api` with EXTERNAL_APPS=…,reviews, and `app-reviews`). Its storefront
 * routes share `storefront/` with the main system's, route by route.
 */
describe("reviews running apart", () => {
  let main: INestApplication;
  let reviews: INestApplication | undefined;
  let reviewsUrl = "";
  let edition: string | undefined;
  let owner: ReturnType<typeof api>;
  let merchant: Awaited<ReturnType<typeof login>>;
  let storeId = "";
  let productId = "";
  const handle = `apart-lamp-${RUN}`;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const viaMain = () => request(main.getHttpServer());
  const direct = () => request(reviewsUrl);
  const shop = (path: string) =>
    viaMain().get(`/api/v1/storefront${path}`).set("X-Store-Id", storeId);

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    process.env.CARTFORGE_EDITION = "saas";
    reviews = await createTestApp([], appModeFromEnv({ APP_ONLY: "reviews" }));
    await reviews.listen(0, "127.0.0.1");
    reviewsUrl = `http://127.0.0.1:${(reviews.getHttpServer().address() as AddressInfo).port}`;
    main = await createTestApp(
      [],
      appModeFromEnv({ EXTERNAL_APPS: "reviews", REVIEWS_URL: reviewsUrl }),
    );
    merchant = await login(main, "other@cartforge.test");
    storeId = (
      await viaMain()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Apart reviews ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    await prisma.store.update({ where: { id: storeId }, data: { status: "active" } });
    owner = api(main, merchant, storeId);
    productId = (
      await owner
        .post("/products", { title: "Lamp", handle, price_minor: 1000, status: "active" })
        .expect(201)
    ).body.data.id;
    // Installing runs the first-install step (stars and a reviews section in the themes),
    // which stays in the main API.
    await owner.post("/apps/reviews/install").expect(201);
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await reviews?.close();
    await main.close();
  });

  it("reads Reviews' routes: its own prefixes, and its storefront routes one by one", () => {
    const mode = appModeFromEnv({ APP_ONLY: "reviews" });
    if (mode.kind !== "only") throw new Error("expected only");
    expect(mode.prefixes).toContain("reviews");
    expect(mode.prefixes).toContain("storefront/products/:handle/reviews$");
    expect(mode.prefixes).toContain("storefront/reviews/featured$");
    expect(mode.prefixes).not.toContain("storefront");
  });

  it("answers Reviews' admin and storefront routes through the main API", async () => {
    await owner
      .post("/reviews", {
        product_id: productId,
        rating: 5,
        author_name: "Ana",
        author_email: "ana@example.com",
        body: "Lovely light",
      })
      .expect(201);
    expect((await owner.get("/reviews").expect(200)).body.data).toHaveLength(1);
    const list = (await shop(`/products/${handle}/reviews`).expect(200)).body;
    expect(list.data).toHaveLength(1);
    expect(list.summary).toBeTruthy();
    await shop(`/products/${handle}/questions`).expect(200);
    // The main system's own storefront routes, next to Reviews', still answer here.
    const product = (await shop(`/products/${handle}`).expect(200)).body.data;
    expect(product.handle).toBe(handle);
    await shop("/store").expect(200);
  });

  it("lists the app in the main API's health; its container answers only Reviews", async () => {
    const res = await viaMain().get("/api/v1/health").expect(200);
    expect(res.body.apps).toEqual({
      reviews: { status: "ok", commit: null, db_login: expect.any(String) },
    });
    const own = await direct().get("/api/v1/health").expect(200);
    expect(own.body.service).toBe("app-reviews");
    for (const path of [
      `/api/v1/storefront/products/${handle}`,
      "/api/v1/storefront/store",
      "/api/v1/products",
      "/api/v1/internal/cron/reviews",
      "/api/v1/imports/reviews/preview",
    ])
      await direct()
        .get(path)
        .set("Cookie", merchant.cookies)
        .set("X-Store-Id", storeId)
        .expect(404);
  });

  it("keeps imports, timed jobs and the clean-up in the main API", async () => {
    const csv = `product_handle,rating,author,body\n${handle},4,Bo,Good\n`;
    const preview = await viaMain()
      .post("/api/v1/imports/reviews/preview")
      .set("Cookie", merchant.cookies)
      .set("X-Store-Id", storeId)
      .set("X-CSRF-Token", merchant.csrf)
      .attach("file", Buffer.from(csv, "utf8"), "reviews.csv")
      .expect(201);
    expect(preview.body.data.kind).toBe("reviews");
    // The scheduler calls the main API (/internal/cron/reviews), which has these services.
    await main.get(ReviewRequestsService).run();
    await owner.delete("/apps/reviews").expect(200);
    await prisma.storeApp.update({
      where: { store_id_app_key: { store_id: storeId, app_key: "reviews" } },
      data: { uninstalled_at: new Date(Date.now() - 31 * DAY) },
    });
    await main.get(ExtensionsService).purgeExpired();
    expect(await prisma.review.count({ where: { store_id: storeId } })).toBe(0);
  });

  it("returns 503 for Reviews when its container is down; the store keeps working", async () => {
    await reviews!.close();
    reviews = undefined;
    await owner.post("/apps/reviews/install").expect(201);
    for (const res of [await owner.get("/reviews"), await shop(`/products/${handle}/reviews`)]) {
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("APP_UNAVAILABLE");
    }
    await shop(`/products/${handle}`).expect(200);
    const health = await viaMain().get("/api/v1/health").expect(200);
    expect(health.body.apps.reviews).toEqual({ status: "down", commit: null, db_login: null });
  });
});
