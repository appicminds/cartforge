import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { api, createTestApp, login, RUN } from "./app";

/** Product categories (Shopify's Standard Product Taxonomy) and option suggestions. */
describe("product taxonomy", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";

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
        .send({ store_name: `Taxonomy Store ${RUN}`, currency: "AED" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
  });

  afterAll(async () => {
    process.env.CARTFORGE_EDITION = edition;
    await app.close();
  });

  it("guesses the category from the title, searches, and lists what fits", async () => {
    const guess = (await owner.get("/taxonomy/suggest?text=C%202845-05%20Premium%20Black%20Abaya"))
      .body.data;
    expect(guess[0]).toEqual({
      id: "aa-1-23-9",
      name: "Abayas & Jilbabs",
      full_name:
        "Apparel & Accessories > Clothing > Traditional & Ceremonial Clothing > Abayas & Jilbabs",
    });
    expect((await owner.get("/taxonomy/suggest?text=Standard").expect(200)).body.data).toEqual([]);

    const found = (await owner.get("/taxonomy/categories?q=kaftan").expect(200)).body;
    expect(found.data.map((c: { name: string }) => c.name)).toContain("Kaftans");
    expect(found.version).toBeTruthy();

    const abayas = (await owner.get("/taxonomy/categories/aa-1-23-9").expect(200)).body.data;
    const names = abayas.attributes.map((a: { name: string }) => a.name);
    expect(names).toEqual(expect.arrayContaining(["Color", "Size", "Fabric", "Neckline"]));
    const color = abayas.attributes.find((a: { handle: string }) => a.handle === "color");
    expect(color.values).toEqual(expect.arrayContaining(["Black", "Beige", "Navy"]));
    await owner.get("/taxonomy/categories/zz-9999").expect(404);
    await owner.get("/taxonomy/categories/not%20an%20id").expect(404);
  });

  it("keeps a product's category, refuses unknown ones, and suggests values already used", async () => {
    const p = (
      await owner
        .post("/products", {
          title: `Amira Abaya ${RUN}`,
          price_minor: 44000,
          taxonomy_category: "aa-1-23-9",
        })
        .expect(201)
    ).body.data;
    expect(p.taxonomy_category).toMatchObject({ id: "aa-1-23-9", name: "Abayas & Jilbabs" });
    await owner.patch(`/products/${p.id}`, { taxonomy_category: "zz-1" }).expect(422);
    await owner.patch(`/products/${p.id}`, { taxonomy_category: "Abayas" }).expect(422);
    const cleared = (
      await owner.patch(`/products/${p.id}`, { taxonomy_category: null }).expect(200)
    ).body.data;
    expect(cleared.taxonomy_category).toBeNull();

    await owner
      .put(`/products/${p.id}/options`, {
        options: [
          { name: "Size", values: ["M", "L"] },
          { name: "Length", values: ["54", "56", "58"] },
        ],
      })
      .expect(200);
    const other = (
      await owner.post("/products", { title: `Rose Abaya ${RUN}`, price_minor: 52000 }).expect(201)
    ).body.data;
    await owner
      .put(`/products/${other.id}/options`, { options: [{ name: "size", values: ["L", "XL"] }] })
      .expect(200);
    // Across products, any letter case; the most used first.
    const sizes = (await owner.get("/taxonomy/option-values?name=SIZE").expect(200)).body.data;
    expect(sizes[0]).toBe("L");
    expect(sizes).toEqual(expect.arrayContaining(["M", "L", "XL"]));
    expect((await owner.get("/taxonomy/option-values?name=Length").expect(200)).body.data).toEqual([
      "54",
      "56",
      "58",
    ]);
    await owner.get("/taxonomy/option-values").expect(422);
  });
});
