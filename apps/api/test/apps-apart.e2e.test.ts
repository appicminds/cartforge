import type { AddressInfo } from "node:net";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { appModeFromEnv } from "../src/app-split/app-mode";
import { ExtensionsService } from "../src/extensions/extensions.service";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const DAY = 86_400_000;

describe("app mode settings", () => {
  it("is every app with neither setting", () => {
    expect(appModeFromEnv({})).toEqual({ kind: "all" });
    expect(appModeFromEnv({ EXTERNAL_APPS: " , " })).toEqual({ kind: "all" });
  });

  it("reads Popups' routes from its controllers", () => {
    expect(appModeFromEnv({ APP_ONLY: "popups" })).toEqual({
      kind: "only",
      key: "popups",
      prefixes: ["popups", "storefront/popups"],
    });
    expect(
      appModeFromEnv({ EXTERNAL_APPS: "popups", POPUPS_URL: "http://app-popups:4000/" }),
    ).toEqual({
      kind: "main",
      external: [
        { key: "popups", url: "http://app-popups:4000", prefixes: ["popups", "storefront/popups"] },
      ],
    });
  });

  it("stops the start on a wrong setting", () => {
    expect(() => appModeFromEnv({ APP_ONLY: "popups", EXTERNAL_APPS: "popups" })).toThrow(
      /not both/,
    );
    expect(() => appModeFromEnv({ APP_ONLY: "nope" })).toThrow(/unknown app/);
    expect(() => appModeFromEnv({ APP_ONLY: "reviews" })).toThrow(/can't run apart/);
    expect(() => appModeFromEnv({ EXTERNAL_APPS: "popups" })).toThrow(/POPUPS_URL/);
    expect(() => appModeFromEnv({ EXTERNAL_APPS: "popups", POPUPS_URL: "app-popups" })).toThrow(
      /not a URL/,
    );
  });
});

/**
 * Popups in its own container (plan: "Running apps apart from the main system", step 3): the
 * main API (EXTERNAL_APPS=popups) forwards Popups' routes to an API started with
 * APP_ONLY=popups, as on the server (compose.yml: `api` and `app-popups`).
 */
describe("popups running apart", () => {
  let main: INestApplication;
  let popups: INestApplication | undefined;
  let popupsUrl = "";
  let edition: string | undefined;
  let preview: string | undefined;
  let owner: ReturnType<typeof api>;
  let merchant: Awaited<ReturnType<typeof login>>;
  let storeId = "";
  let formId = "";
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const viaMain = () => request(main.getHttpServer());
  const direct = () => request(popupsUrl);

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    preview = process.env.CARTFORGE_PREVIEW_APPS;
    process.env.CARTFORGE_EDITION = "saas";
    process.env.CARTFORGE_PREVIEW_APPS = "popups";
    popups = await createTestApp([], appModeFromEnv({ APP_ONLY: "popups" }));
    await popups.listen(0, "127.0.0.1");
    popupsUrl = `http://127.0.0.1:${(popups.getHttpServer().address() as AddressInfo).port}`;
    main = await createTestApp(
      [],
      appModeFromEnv({ EXTERNAL_APPS: "popups", POPUPS_URL: popupsUrl }),
    );

    merchant = await login(main, "other@cartforge.test");
    storeId = (
      await viaMain()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Apart shop ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    await prisma.store.update({ where: { id: storeId }, data: { status: "active" } });
    owner = api(main, merchant, storeId);
    await owner.post("/apps/popups/install").expect(201);
    await owner.post("/apps/reviews/install").expect(201);
    await owner.patch("/apps/popups/settings", { double_opt_in: "never" }).expect(200);
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    if (preview === undefined) delete process.env.CARTFORGE_PREVIEW_APPS;
    else process.env.CARTFORGE_PREVIEW_APPS = preview;
    await prisma.$disconnect();
    await popups?.close();
    await main.close();
  });

  it("answers Popups' admin routes through the main API", async () => {
    const created = await owner
      .post("/popups/forms", { layout: "classic_split" })
      .set("X-Request-Id", `apart-${RUN}`)
      .expect(201);
    expect(created.headers["x-request-id"]).toBe(`apart-${RUN}`);
    formId = created.body.data.id;
    // Session, CSRF and store scope work as before: without the CSRF header it's refused.
    await viaMain()
      .post("/api/v1/popups/forms")
      .set("Cookie", merchant.cookies)
      .set("X-Store-Id", storeId)
      .send({ layout: "classic_split" })
      .expect(403);
    await viaMain().get("/api/v1/popups/forms").set("X-Store-Id", storeId).expect(401);

    const list = await owner.get("/popups/forms").expect(200);
    expect(list.body.data.map((f: { id: string }) => f.id)).toContain(formId);
    await owner
      .patch(`/popups/forms/${formId}`, {
        offer: { type: "percent", value: 10, codes: "unique", expires_days: 10 },
      })
      .expect(200);
    await owner.post(`/popups/forms/${formId}/status`, { status: "on" }).expect(200);
    await owner.get("/popups/dashboard").expect(200);
  });

  it("answers Popups' storefront routes through the main API", async () => {
    const shop = (method: "get" | "post", path: string) => {
      const agent = viaMain();
      return agent[method](`/api/v1/storefront/popups${path}`)
        .set("X-Store-Id", storeId)
        .set("X-Shopper-Ip", "203.0.113.77");
    };
    const forms = await shop("get", "/forms").expect(200);
    expect(forms.headers["cache-control"]).toBe("no-store");
    expect(forms.body.data.forms.map((f: { id: string }) => f.id)).toContain(formId);
    const signup = await shop("post", `/forms/${formId}/signup`)
      .send({ email: `apart-${RUN}@example.com`, elapsed_ms: 4000 })
      .expect(200);
    expect(signup.body.data.status).toBe("subscribed");

    const csv = await owner.get(`/popups/subscribers.csv?form_id=${formId}`).expect(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    expect(csv.text).toContain(`apart-${RUN}@example.com`);
  });

  it("lists the app and the commit it runs in the main API's health", async () => {
    // Both test servers run this checkout: no image, so no commit.
    const res = await viaMain().get("/api/v1/health").expect(200);
    expect(res.body.service).toBe("api");
    expect(res.body.apps).toEqual({ popups: { status: "ok", commit: null } });
  });

  it("keeps the main system and other apps in the main API only", async () => {
    // The app's container answers only its own routes and /health.
    const own = await direct().get("/api/v1/health").expect(200);
    expect(own.body.service).toBe("app-popups");
    expect(own.body.apps).toBeUndefined();
    await direct()
      .get("/api/v1/popups/forms")
      .set("Cookie", merchant.cookies)
      .set("X-Store-Id", storeId)
      .expect(200);
    for (const path of [
      "/api/v1/reviews",
      "/api/v1/storefront/wishlist/config",
      "/api/v1/products",
      "/api/v1/auth/me",
      "/api/v1/internal/cron/apps",
      "/api/v1/popupsx",
      "/api/docs",
    ]) {
      const res = await direct()
        .get(path)
        .set("Cookie", merchant.cookies)
        .set("X-Store-Id", storeId)
        .expect(404);
      expect(res.body.error.code).toBe("NOT_FOUND");
      expect(res.body.request_id).toBeTruthy();
    }
    // The main API still has them.
    await owner.get("/reviews").expect(200);
    await viaMain().get("/api/v1/auth/me").set("Cookie", merchant.cookies).expect(200);
  });

  it("still deletes Popups' data 30 days after uninstall, in the main API", async () => {
    const other = (
      await viaMain()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Apart purge ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id as string;
    const shop = api(main, merchant, other);
    await shop.post("/apps/popups/install").expect(201);
    await shop.post("/popups/forms", { layout: "classic_split" }).expect(201);
    await shop.delete("/apps/popups").expect(200);
    await prisma.storeApp.update({
      where: { store_id_app_key: { store_id: other, app_key: "popups" } },
      data: { uninstalled_at: new Date(Date.now() - 31 * DAY) },
    });
    await main.get(ExtensionsService).purgeExpired();
    expect(await prisma.signupForm.count({ where: { store_id: other } })).toBe(0);
  });

  it("returns 503 for Popups when its container is down; the rest keeps working", async () => {
    await popups!.close();
    popups = undefined;
    for (const res of [
      await owner.get("/popups/forms"),
      await owner.post(`/popups/forms/${formId}/duplicate`),
      await viaMain().get("/api/v1/storefront/popups/forms").set("X-Store-Id", storeId),
    ]) {
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe("APP_UNAVAILABLE");
      expect(res.body.request_id).toBeTruthy();
    }
    await viaMain().get("/api/v1/health/ready").expect(200);
    const health = await viaMain().get("/api/v1/health").expect(200);
    expect(health.body.apps.popups).toEqual({ status: "down", commit: null });
    await viaMain().get("/api/v1/auth/me").set("Cookie", merchant.cookies).expect(200);
    await owner.get("/reviews").expect(200);
    await owner.get("/apps").expect(200);
  });
});
