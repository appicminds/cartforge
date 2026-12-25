import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/** Coming-soon mode: settings, the password form's passes, staff links and "Notify me". */
describe("coming soon", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let storefrontUrl: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let handle = "";
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const http = () => request(app.getHttpServer());
  const sfPost = (path: string, body: unknown, ip = "203.0.113.7") =>
    http()
      .post(`/api/v1/storefront${path}`)
      .set("X-Store-Id", storeId)
      .set("X-Shopper-IP", ip)
      .send(body as object);

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    process.env.CARTFORGE_EDITION = "saas";
    // Staff links need a storefront address: this store has no domain, so the shared preview.
    storefrontUrl = process.env.STOREFRONT_URL;
    process.env.STOREFRONT_URL = "https://shop.example.test";
    app = await createTestApp();
    const merchant = await login(app, "other@cartforge.test");
    const created = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Soon ${RUN}`, currency: "AED" })
        .expect(201)
    ).body.data;
    storeId = created.store_id;
    owner = api(app, merchant, storeId);
    handle = (await owner.get("/store").expect(200)).body.data.handle;
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    if (storefrontUrl === undefined) delete process.env.STOREFRONT_URL;
    else process.env.STOREFRONT_URL = storefrontUrl;
    await prisma.$disconnect();
    await app.close();
  });

  it("is off for new stores and reported by the store lookup", async () => {
    expect((await owner.get("/store").expect(200)).body.data.coming_soon).toEqual({
      enabled: false,
      password: null,
      launch_at: null,
    });
    const r = await http().get(`/api/v1/storefront/resolve?handle=${handle}`).expect(200);
    expect(r.body.data).toMatchObject({ store_id: storeId, coming_soon: false });
  });

  it("turns on with a password and opening date; checks the input", async () => {
    await owner.put("/store/coming-soon", { enabled: true, password: "ab" }).expect(422);
    await owner.put("/store/coming-soon", { enabled: true, launch_at: "next week" }).expect(422);
    const launch = new Date(Date.now() + 5 * 86400e3).toISOString();
    const on = (
      await owner
        .put("/store/coming-soon", { enabled: true, password: "open sesame", launch_at: launch })
        .expect(200)
    ).body.data.coming_soon;
    expect(on).toEqual({ enabled: true, password: "open sesame", launch_at: launch });

    expect(
      (await http().get(`/api/v1/storefront/resolve?handle=${handle}`).expect(200)).body.data
        .coming_soon,
    ).toBe(true);
    expect(
      (await http().get(`/api/v1/storefront/resolve?id=${storeId}`).expect(200)).body.data
        .coming_soon,
    ).toBe(true);
    const store = (await http().get("/api/v1/storefront/store").set("X-Store-Id", storeId)).body
      .data;
    // Shoppers learn there is a password, never what it is.
    expect(store).toMatchObject({
      coming_soon: true,
      launch_at: launch,
      coming_soon_password: true,
    });
    expect(JSON.stringify(store)).not.toContain("open sesame");
  });

  it("the password gives a pass; a wrong one doesn't; changing it ends old passes", async () => {
    await sfPost("/access", { password: "nope" }).expect(422);
    const pass = (await sfPost("/access", { password: "open sesame" }).expect(200)).body.data;
    expect(pass.token).toMatch(/^[\w-]+\.[\w-]+$/);
    const check = async (token: string, id = storeId) =>
      (
        await http()
          .post("/api/v1/storefront/access/check")
          .set("X-Store-Id", id)
          .send({ token })
          .expect(200)
      ).body.data.allowed;
    expect(await check(pass.token)).toBe(true);
    expect(await check(`${pass.token.split(".")[0]}.${"A".repeat(43)}`)).toBe(false);
    // A pass is for one store only.
    expect(await check(pass.token, "00000000-0000-4000-8000-000000000001")).toBe(false);

    await owner.put("/store/coming-soon", { enabled: true, password: "new secret" }).expect(200);
    expect(await check(pass.token)).toBe(false);

    const staff = (await owner.post("/store/coming-soon/staff-link").expect(200)).body.data;
    const token = new URL(staff.url).searchParams.get("access")!;
    expect(staff.url).toMatch(/^https:\/\/shop\.example\.test\/\?store=/);
    expect(await check(token)).toBe(true);
  });

  it("limits password guesses", async () => {
    const ip = "198.51.100.9";
    for (let i = 0; i < 10; i++) await sfPost("/access", { password: "guess" }, ip).expect(422);
    await sfPost("/access", { password: "new secret" }, ip).expect(429);
  });

  it("Notify me adds a marketing subscriber, once, without touching other details", async () => {
    await sfPost("/subscribe", { email: "not-an-email" }).expect(422);
    await sfPost("/subscribe", { email: "Fan@Example.com" }).expect(204);
    await sfPost("/subscribe", { email: "fan@example.com" }).expect(204);
    const rows = await prisma.customer.findMany({
      where: { store_id: storeId, email: "fan@example.com" },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ accepts_marketing: true, tags: ["coming-soon"] });
  });

  it("the theme popup's signups are tagged popup; existing customers keep their tags", async () => {
    await sfPost("/subscribe", { email: "fan@example.com", source: "popup" }).expect(204);
    await sfPost("/subscribe", { email: "new@example.com", source: "popup" }).expect(204);
    await sfPost("/subscribe", { email: "x@example.com", source: "other" }).expect(422);
    const rows = await prisma.customer.findMany({
      where: { store_id: storeId, email: { in: ["fan@example.com", "new@example.com"] } },
      orderBy: { email: "asc" },
    });
    expect(rows.map((r) => r.tags)).toEqual([["coming-soon", "popup"], ["popup"]]);
  });

  it("only staff who may change settings can turn it off", async () => {
    const off = (await owner.put("/store/coming-soon", { enabled: false }).expect(200)).body.data
      .coming_soon;
    expect(off).toEqual({ enabled: false, password: null, launch_at: null });
    await http()
      .put("/api/v1/store/coming-soon")
      .set("X-Store-Id", storeId)
      .send({ enabled: true })
      .expect((r) => expect([401, 403]).toContain(r.status));
  });
});
