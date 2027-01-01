import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { ExtensionsService } from "../src/extensions/extensions.service";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const SECRETS = {
  APP_POPUPS_API_SECRET: "p".repeat(64),
  APP_WISHLIST_API_SECRET: "w".repeat(64),
};

/**
 * The app contract, release 1 (docs/APPS.md §9): an app swaps its app secret for a one-hour
 * token for one store, only while installed there; the token does only what the app's scopes
 * allow, ends on uninstall, and never sees another store or a secret field.
 */
describe("app API", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let owner: ReturnType<typeof api>;
  let other: ReturnType<typeof api>;
  let storeId = "";
  let otherStoreId = "";
  let dress: { id: string; variants: { id: string; title: string }[] };
  const saved: Record<string, string | undefined> = {};
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const http = () => request(app.getHttpServer());

  const swap = (appKey: string, store: string, secret: string) =>
    http()
      .post("/api/v1/app-api/token")
      .set("Authorization", `Bearer ${secret}`)
      .send({ app_key: appKey, store_id: store });
  const call = (path: string, token: string) =>
    http().get(`/api/v1/app-api${path}`).set("Authorization", `Bearer ${token}`);
  const tokenFor = async (appKey: "popups" | "wishlist", store = storeId) =>
    (
      await swap(
        appKey,
        store,
        SECRETS[`APP_${appKey.toUpperCase()}_API_SECRET` as keyof typeof SECRETS],
      ).expect(200)
    ).body.data.token as string;

  async function newStore(name: string, email: string) {
    const merchant = await login(app, email);
    const id = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `${name} ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id as string;
    await prisma.store.update({ where: { id }, data: { status: "active" } });
    return { id, owner: api(app, merchant, id) };
  }

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    process.env.CARTFORGE_EDITION = "saas";
    for (const [k, v] of Object.entries(SECRETS)) {
      saved[k] = process.env[k];
      process.env[k] = v;
    }
    app = await createTestApp();
    ({ id: storeId, owner } = await newStore("App API shop", "other@cartforge.test"));
    ({ id: otherStoreId, owner: other } = await newStore(
      "App API other",
      "catalog@cartforge.test",
    ));
    const p = (
      await owner
        .post("/products", { title: `Linen dress ${RUN}`, status: "active", price_minor: 8000 })
        .expect(201)
    ).body.data;
    await owner
      .put(`/products/${p.id}/options`, {
        options: [{ name: "Size", values: ["S", "M"] }],
        confirm_removals: true,
      })
      .expect(200);
    const detail = (await owner.get(`/products/${p.id}`).expect(200)).body.data;
    await owner
      .patch(`/products/${p.id}/variants`, {
        variant_ids: detail.variants.map((v: { id: string }) => v.id),
        set: { price_minor: 8000, inventory_tracking: true, cost_minor: 3000 },
      })
      .expect(200);
    const small = (detail.variants as { id: string; title: string }[]).find((v) =>
      v.title.endsWith("S"),
    )!;
    await owner
      .post("/inventory/adjustments", {
        variant_id: small.id,
        mode: "set",
        quantity: 4,
        reason: "received",
      })
      .expect(201);
    dress = { id: p.id, variants: detail.variants };
    await prisma.customer.create({
      data: {
        store_id: storeId,
        email: `ayesha.${RUN}@example.com`,
        first_name: "Ayesha",
        password_hash: "not-for-apps",
        note: "staff only",
      },
    });
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await prisma.$disconnect();
    await app.close();
  });

  it("gives no token without the right secret, or before the app is installed", async () => {
    await swap("popups", storeId, "wrong".repeat(13)).expect(401);
    await swap("popups", storeId, SECRETS.APP_WISHLIST_API_SECRET).expect(401);
    await swap("nope", storeId, SECRETS.APP_POPUPS_API_SECRET).expect(401);
    // Reviews has no secret in this test: it can't get a token at all.
    await swap("reviews", storeId, "r".repeat(64)).expect(401);
    await swap("popups", storeId, SECRETS.APP_POPUPS_API_SECRET).expect(404);
    await owner.post("/apps/popups/install").expect(201);
    await owner.post("/apps/wishlist/install").expect(201);
  });

  it("swaps the secret for a one-hour token with the app's scopes, stored only as a hash", async () => {
    const r = (await swap("popups", storeId, SECRETS.APP_POPUPS_API_SECRET).expect(200)).body.data;
    expect(r.token).toMatch(/^sya_[A-Za-z0-9_-]{43}$/);
    expect(r.scopes).toEqual(expect.arrayContaining(["store:read", "customers:write"]));
    expect(r.scopes).not.toContain("inventory:read");
    const ms = Date.parse(r.expires_at) - Date.now();
    expect(ms).toBeGreaterThan(59 * 60_000);
    expect(ms).toBeLessThanOrEqual(60 * 60_000);
    const rows = await prisma.appApiToken.findMany({ where: { store_id: storeId } });
    expect(rows.length).toBeGreaterThan(0);
    expect(JSON.stringify(rows)).not.toContain(r.token);
  });

  it("reads the store and products for the token's store only, without secret fields", async () => {
    const token = await tokenFor("popups");
    const store = (await call("/store", token).expect(200)).body.data;
    expect(store).toMatchObject({ id: storeId, currency: "PKR" });
    const one = (await call(`/products/${dress.id}`, token).expect(200)).body.data;
    expect(one).toMatchObject({ id: dress.id, status: "active" });
    expect(one.variants).toHaveLength(2);
    expect(one.variants[0]).toMatchObject({ price_minor: 8000 });
    // Popups has no inventory:read, so stock is left out; costs never show.
    expect(one.variants[0]).not.toHaveProperty("available");
    expect(JSON.stringify(one)).not.toContain("cost");
    const page = (await call("/products?limit=1", token).expect(200)).body;
    expect(page.data).toHaveLength(1);
    // Another store's product looks missing, never forbidden.
    const theirs = (
      await other
        .post("/products", { title: `Their coat ${RUN}`, status: "active", price_minor: 9000 })
        .expect(201)
    ).body.data;
    await call(`/products/${theirs.id}`, token).expect(404);
    const byIds = (await call(`/products?ids=${theirs.id},${dress.id}`, token).expect(200)).body;
    expect(byIds.data.map((p: { id: string }) => p.id)).toEqual([dress.id]);
  });

  it("reads customers without their password, notes or tags", async () => {
    const token = await tokenFor("popups");
    const c = (await call(`/customers?email=AYESHA.${RUN}@example.com`, token).expect(200)).body
      .data;
    expect(c).toMatchObject({ first_name: "Ayesha", accepts_marketing: false });
    expect(Object.keys(c).sort()).toEqual(
      ["accepts_marketing", "created_at", "email", "first_name", "id", "last_name"].sort(),
    );
    await call(`/customers/${c.id}`, token).expect(200);
    await call(`/customers?email=nobody.${RUN}@example.com`, token).expect(404);
  });

  it("checks scopes: stock needs inventory:read", async () => {
    const popups = await tokenFor("popups");
    const ids = dress.variants.map((v) => v.id).join(",");
    await call(`/inventory?variant_ids=${ids}`, popups).expect(403);
    const wishlist = await tokenFor("wishlist");
    const stock = (await call(`/inventory?variant_ids=${ids}`, wishlist).expect(200)).body.data;
    const bySize = Object.fromEntries(
      stock.map((s: { variant_id: string; available: number }) => [
        dress.variants.find((v) => v.id === s.variant_id)!.title.slice(-1),
        s.available,
      ]),
    );
    expect(bySize).toEqual({ S: 4, M: 0 });
    const one = (await call(`/products/${dress.id}`, wishlist).expect(200)).body.data;
    expect(one.variants.map((v: { available: number }) => v.available).sort()).toEqual([0, 4]);
  });

  it("refuses missing, made-up and other stores' tokens", async () => {
    await http().get("/api/v1/app-api/store").expect(401);
    await call("/store", "sya_madeup").expect(401);
    await call("/store", "not-a-token").expect(401);
    await swap("popups", otherStoreId, SECRETS.APP_POPUPS_API_SECRET).expect(404);
  });

  it("ends the store's tokens on uninstall, and expired ones stop working", async () => {
    const token = await tokenFor("popups");
    await call("/store", token).expect(200);
    await owner.delete("/apps/popups").expect(200);
    await call("/store", token).expect(401);
    const row = await prisma.appApiToken.findFirst({
      where: { store_id: storeId, app_key: "popups", revoked_at: null },
    });
    expect(row).toBeNull();
    // A reinstall doesn't bring the old token back; the app asks for a new one.
    await owner.post("/apps/popups/install").expect(201);
    await call("/store", token).expect(401);
    const fresh = await tokenFor("popups");
    await call("/store", fresh).expect(200);
    await prisma.appApiToken.updateMany({
      where: { store_id: storeId, app_key: "popups" },
      data: { expires_at: new Date(Date.now() - 1000) },
    });
    await call("/store", fresh).expect(401);
  });

  it("the daily clean-up deletes tokens a day past their end", async () => {
    await prisma.appApiToken.updateMany({
      where: { store_id: storeId, app_key: "popups" },
      data: { expires_at: new Date(Date.now() - 2 * 86_400_000) },
    });
    await app.get(ExtensionsService).purgeExpired();
    expect(
      await prisma.appApiToken.count({ where: { store_id: storeId, app_key: "popups" } }),
    ).toBe(0);
    expect(
      await prisma.appApiToken.count({ where: { store_id: storeId, app_key: "wishlist" } }),
    ).toBeGreaterThan(0);
  });
});
