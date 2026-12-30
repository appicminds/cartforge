import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { ExtensionsService } from "../src/extensions/extensions.service";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN_STORE = "00000000-0000-4000-8000-000000000001";

/**
 * Apps, phase 1 (docs/APPS.md §2): install, settings, uninstall with 30 days of
 * kept data, reinstall, and deletion after that.
 */
describe("apps", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";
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
        .send({ store_name: `Apps Store ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  it("lists the App Store with nothing installed", async () => {
    const list = (await owner.get("/apps").expect(200)).body.data;
    expect(list).toEqual([
      expect.objectContaining({ key: "reviews", name: "Reviews", installed: false }),
      expect.objectContaining({ key: "popups", installed: false }),
      expect.objectContaining({ key: "wishlist", installed: false }),
    ]);
    const detail = (await owner.get("/apps/reviews").expect(200)).body.data;
    expect(detail.settings).toBeNull();
    expect(detail.features.length).toBeGreaterThan(0);
    await owner.get("/apps/nope").expect(404);
  });

  it("only owners and administrators can install", async () => {
    const catalog = api(app, await login(app, "catalog@cartforge.test"), MAIN_STORE);
    await catalog.get("/apps").expect(200);
    await catalog.post("/apps/reviews/install").expect(403);
    await catalog.patch("/apps/reviews/settings", { reminder_enabled: false }).expect(403);
  });

  it("installs with the default settings; installing again changes nothing", async () => {
    const res = (await owner.post("/apps/reviews/install").expect(201)).body.data;
    expect(res.installed).toBe(true);
    expect(res.settings).toMatchObject({
      request_delay_days: 5,
      request_after_shipped_days: 7,
      auto_publish_min_rating: 4,
      storefront_form: "off",
    });
    const again = (await owner.post("/apps/reviews/install").expect(201)).body.data;
    expect(again.installed_at).toBe(res.installed_at);

    const events = await prisma.outboxEvent.findMany({
      where: { store_id: storeId, event_type: "app.installed" },
    });
    expect(events).toHaveLength(1);
  });

  it("is installed in this store only", async () => {
    const other = api(app, await login(app, "owner@cartforge.test"), MAIN_STORE);
    const list = (await other.get("/apps").expect(200)).body.data;
    expect(list.find((a: { key: string }) => a.key === "reviews").installed).toBe(false);
  });

  it("changes only the settings sent, validates them, and records the change", async () => {
    const res = (
      await owner.patch("/apps/reviews/settings", { auto_publish_min_rating: 0 }).expect(200)
    ).body.data;
    expect(res.settings.auto_publish_min_rating).toBe(0);
    expect(res.settings.request_delay_days).toBe(5);

    const bad = await owner
      .patch("/apps/reviews/settings", { auto_publish_min_rating: 9, colour: "red" })
      .expect(422);
    expect(bad.body.error.fields.map((f: { path: string }) => f.path).sort()).toEqual([
      "",
      "auto_publish_min_rating",
    ]);

    const log = await prisma.auditLog.findFirstOrThrow({
      where: { store_id: storeId, action: "app.settings_updated" },
    });
    expect(log.metadata).toMatchObject({
      app_key: "reviews",
      changes: { auto_publish_min_rating: { from: 4, to: 0 } },
    });
  });

  it("uninstalls, keeps the settings for 30 days, and reinstalling restores them", async () => {
    const gone = (await owner.delete("/apps/reviews").expect(200)).body.data;
    expect(gone.installed).toBe(false);
    expect(gone.settings).toBeNull();
    const days = (Date.parse(gone.data_kept_until) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThanOrEqual(30);

    const notInstalled = await owner
      .patch("/apps/reviews/settings", { reminder_enabled: false })
      .expect(404);
    expect(notInstalled.body.error.code).toBe("APP_NOT_INSTALLED");
    await owner.delete("/apps/reviews").expect(404);

    const back = (await owner.post("/apps/reviews/install").expect(201)).body.data;
    expect(back.settings.auto_publish_min_rating).toBe(0);
    expect(back.data_kept_until).toBeNull();
  });

  it("deletes an app's data 30 days after uninstall, unless reinstalled", async () => {
    await owner.delete("/apps/reviews").expect(200);
    const service = app.get(ExtensionsService);

    // 29 days: still kept.
    await prisma.storeApp.updateMany({
      where: { store_id: storeId },
      data: { uninstalled_at: new Date(Date.now() - 29 * 86_400_000) },
    });
    await service.purgeExpired();
    expect(await prisma.storeApp.count({ where: { store_id: storeId } })).toBe(1);

    // 31 days: deleted, and a fresh install starts from the defaults.
    await prisma.storeApp.updateMany({
      where: { store_id: storeId },
      data: { uninstalled_at: new Date(Date.now() - 31 * 86_400_000) },
    });
    expect(await service.purgeExpired()).toBeGreaterThanOrEqual(1);
    expect(await prisma.storeApp.count({ where: { store_id: storeId } })).toBe(0);
    expect(
      await prisma.auditLog.count({ where: { store_id: storeId, action: "app.data_deleted" } }),
    ).toBe(1);
    const fresh = (await owner.post("/apps/reviews/install").expect(201)).body.data;
    expect(fresh.settings.auto_publish_min_rating).toBe(4);
  });

  it("the cron endpoint is hidden without the secret", async () => {
    await http().get("/api/v1/internal/cron/apps").expect(404);
    await http()
      .get("/api/v1/internal/cron/apps")
      .set("Authorization", "Bearer wrong-secret-wrong-secret")
      .expect(404);
  });
});
