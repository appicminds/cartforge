import type { AddressInfo } from "node:net";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { appModeFromEnv } from "../src/app-split/app-mode";
import { WishlistEmailsService } from "@shopsyard-app/wishlist/api";
import { ExtensionsService } from "../src/extensions/extensions.service";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const DAY = 86_400_000;

/**
 * Wishlist in its own container (plan: "Running apps apart from the main system"), as on the
 * server (compose.yml: `api` with EXTERNAL_APPS=popups,wishlist, and `app-wishlist`).
 */
describe("wishlist running apart", () => {
  let main: INestApplication;
  let wishlist: INestApplication | undefined;
  let wishlistUrl = "";
  let edition: string | undefined;
  let preview: string | undefined;
  let owner: ReturnType<typeof api>;
  let merchant: Awaited<ReturnType<typeof login>>;
  let storeId = "";
  let productId = "";
  let soldOut = "";
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const viaMain = () => request(main.getHttpServer());
  const direct = () => request(wishlistUrl);
  const key = `apart_${RUN}_${"k".repeat(24)}`.slice(0, 48);
  let ip = 0;
  const shop = (method: "get" | "post" | "delete", path: string) => {
    const agent = viaMain();
    return agent[method](`/api/v1/storefront/wishlist${path}`)
      .set("X-Store-Id", storeId)
      .set("X-Shopper-Ip", `198.51.100.${(ip += 1) % 250}`)
      .set("X-Wishlist-Key", key);
  };

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    preview = process.env.CARTFORGE_PREVIEW_APPS;
    process.env.CARTFORGE_EDITION = "saas";
    // Released: in every store's App Store without the preview list.
    delete process.env.CARTFORGE_PREVIEW_APPS;
    wishlist = await createTestApp([], appModeFromEnv({ APP_ONLY: "wishlist" }));
    await wishlist.listen(0, "127.0.0.1");
    wishlistUrl = `http://127.0.0.1:${(wishlist.getHttpServer().address() as AddressInfo).port}`;
    main = await createTestApp(
      [],
      appModeFromEnv({ EXTERNAL_APPS: "wishlist", WISHLIST_URL: wishlistUrl }),
    );

    merchant = await login(main, "other@cartforge.test");
    storeId = (
      await viaMain()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Apart wishlist ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    await prisma.store.update({ where: { id: storeId }, data: { status: "active" } });
    owner = api(main, merchant, storeId);
    const p = (
      await owner
        .post("/products", { title: `Apart dress ${RUN}`, status: "active", price_minor: 5000 })
        .expect(201)
    ).body.data;
    productId = p.id;
    const detail = (await owner.get(`/products/${p.id}`).expect(200)).body.data;
    soldOut = detail.variants[0].id;
    await owner
      .patch(`/products/${p.id}/variants`, {
        variant_ids: [soldOut],
        set: { inventory_tracking: true },
      })
      .expect(200);
    await owner.post("/apps/wishlist/install").expect(201);
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    if (preview === undefined) delete process.env.CARTFORGE_PREVIEW_APPS;
    else process.env.CARTFORGE_PREVIEW_APPS = preview;
    await prisma.$disconnect();
    await wishlist?.close();
    await main.close();
  });

  it("reads Wishlist's routes from its controllers", () => {
    expect(appModeFromEnv({ APP_ONLY: "wishlist" })).toEqual({
      kind: "only",
      key: "wishlist",
      prefixes: ["wishlist", "storefront/wishlist"],
    });
  });

  it("answers Wishlist's storefront and admin routes through the main API", async () => {
    const cfg = (await shop("get", "/config").expect(200)).body.data;
    expect(cfg).toBeTruthy();
    const list = (await shop("post", "/items").send({ product_id: productId }).expect(200)).body
      .data;
    expect(list.product_ids).toEqual([productId]);
    const notify = await shop("post", "/notify").send({
      variant_id: soldOut,
      email: `apart_${RUN}@example.com`,
    });
    expect(notify.status).toBe(200);
    expect(
      await prisma.stockAlert.count({ where: { store_id: storeId, variant_id: soldOut } }),
    ).toBe(1);
    await owner.get("/wishlist/dashboard").expect(200);
    await owner.get("/apps/wishlist").expect(200);
  });

  it("lists the app in the main API's health; its container answers only Wishlist", async () => {
    const res = await viaMain().get("/api/v1/health").expect(200);
    expect(res.body.apps).toEqual({
      wishlist: { status: "ok", commit: null, db_login: expect.any(String) },
    });
    const own = await direct().get("/api/v1/health").expect(200);
    expect(own.body.service).toBe("app-wishlist");
    for (const path of [
      "/api/v1/popups/forms",
      "/api/v1/products",
      "/api/v1/internal/cron/wishlist",
    ])
      await direct()
        .get(path)
        .set("Cookie", merchant.cookies)
        .set("X-Store-Id", storeId)
        .expect(404);
  });

  it("still runs the timed emails and the clean-up in the main API", async () => {
    // The scheduler calls the main API (/internal/cron/wishlist), which has the email service.
    await main.get(WishlistEmailsService).run();
    await owner.delete("/apps/wishlist").expect(200);
    await prisma.storeApp.update({
      where: { store_id_app_key: { store_id: storeId, app_key: "wishlist" } },
      data: { uninstalled_at: new Date(Date.now() - 31 * DAY) },
    });
    await main.get(ExtensionsService).purgeExpired();
    expect(await prisma.wishlist.count({ where: { store_id: storeId } })).toBe(0);
  });

  it("returns 503 for Wishlist when its container is down; the rest keeps working", async () => {
    await wishlist!.close();
    wishlist = undefined;
    await owner.post("/apps/wishlist/install").expect(201);
    for (const res of [await owner.get("/wishlist/dashboard"), await shop("get", "/config")]) {
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("APP_UNAVAILABLE");
    }
    const health = await viaMain().get("/api/v1/health").expect(200);
    expect(health.body.apps.wishlist).toEqual({ status: "down", commit: null, db_login: null });
    await owner.get(`/products/${productId}`).expect(200);
  });
});
