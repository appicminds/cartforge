import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import type { ProductDetail } from "@cartforge/types";
import { readTable } from "../src/imports/csv";
import { api, createTestApp, login, RUN, type Session } from "./app";
import { TEST_ENV } from "./test-env";

/** CSV import of weights and customs details, and of stock per location. */
describe("CSV import: weight, customs details and stock per location", () => {
  let app: INestApplication;
  let session: Session;
  let owner: ReturnType<typeof api>;
  let storeId: string;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);

  beforeAll(async () => {
    app = await createTestApp();
    // A store of its own: its locations don't touch other tests.
    session = await login(app, "platform@cartforge.test");
    const created = await api(app, session, SEED_STORES.main.id)
      .post("/stores", { store_name: `Imports ${RUN}`, currency: "USD" })
      .expect(201);
    storeId = created.body.data.store_id;
    owner = api(app, session, storeId);
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  const upload = (kind: string, csv: string) =>
    request(app.getHttpServer())
      .post(`/api/v1/imports/${kind}/preview`)
      .set("Cookie", session.cookies)
      .set("X-Store-Id", storeId)
      .set("X-CSRF-Token", session.csrf)
      .attach("file", Buffer.from(csv, "utf8"), `${kind}.csv`)
      .expect(201)
      .then((r) => r.body.data);

  const run = async (id: string, update_existing = false) => {
    let job = (await owner.post(`/imports/${id}/start`, { update_existing }).expect(200)).body.data;
    for (let i = 0; job.status === "running" && i < 50; i++)
      job = (await owner.post(`/imports/${id}/step`).expect(200)).body.data;
    expect(job.status).toBe("done");
    return job;
  };

  const product = async (handle: string) => {
    const row = await prisma.product.findFirstOrThrow({ where: { store_id: storeId, handle } });
    return (await owner.get(`/products/${row.id}`).expect(200)).body.data as ProductDetail;
  };
  const level = (p: ProductDetail, title: string, location: string) =>
    p.variants.find((v) => v.title === title)!.levels.find((l) => l.location_name === location)
      ?.on_hand;

  const TEE = `tee-${RUN}`;
  const MUG = `mug-${RUN}`;

  it("imports weights (Shopify grams, a weight column) and customs details", async () => {
    const csv = `Handle,Title,Option1 Name,Option1 Value,Variant SKU,Variant Grams,Variant Weight Unit,Variant Price,Variant Inventory Tracker,Variant Inventory Qty,HS Code,Country of Origin
${TEE},Tee ${RUN},Size,S,${RUN}-S,250,kg,10,shopify,4,6109.10,Portugal
${TEE},,,M,${RUN}-M,454,lb,10,shopify,2,6109.10,PT
${TEE},,,L,${RUN}-L,0,kg,10,shopify,0,,`;
    const preview = await upload("products", csv);
    expect(preview.issues).toEqual([]);
    const cols = Object.fromEntries(
      preview.columns.map((c: { header: string; used_as: string | null }) => [c.header, c.used_as]),
    );
    expect(cols).toMatchObject({
      "Variant Grams": "Weight (grams)",
      "Variant Weight Unit": "Weight unit",
      "HS Code": "HS code",
      "Country of Origin": "Country of origin",
    });
    await run(preview.id);

    const tee = await product(TEE);
    const by = (t: string) => tee.variants.find((v) => v.title === t)!;
    expect(by("S")).toMatchObject({
      weight: 0.25,
      weight_unit: "kg",
      hs_code: "610910",
      country_of_origin: "PT",
    });
    expect(by("M")).toMatchObject({ weight: 1.001, weight_unit: "lb" });
    expect(by("L")).toMatchObject({ weight: null, hs_code: null, country_of_origin: null });
    // "Variant Inventory Qty" goes to the main location.
    expect(by("S").inventory.on_hand).toBe(4);

    // A simple product from a sheet: the weight column's unit comes from its name.
    const mug = await upload(
      "products",
      `Handle,Title,Price,Weight (oz),HS code,Made in\n${MUG},Mug ${RUN},8,12.5,6912.00,China`,
    );
    expect(mug.issues).toEqual([]);
    await run(mug.id);
    expect((await product(MUG)).variants[0]).toMatchObject({
      weight: 12.5,
      weight_unit: "oz",
      hs_code: "691200",
      country_of_origin: "CN",
    });

    // Re-importing without those columns leaves them as they are.
    const again = await upload("products", `Handle,Title,Price\n${MUG},Mug ${RUN},9`);
    await run(again.id, true);
    expect((await product(MUG)).variants[0]).toMatchObject({ weight: 12.5, hs_code: "691200" });
  });

  it("with one location, counts from several locations add up there", async () => {
    const preview = await upload(
      "inventory",
      `SKU,Location,On hand (new)\n${RUN}-S,Shop,5\n${RUN}-S,Warehouse,3`,
    );
    expect(preview.total).toBe(1);
    expect(preview.issues.map((i: { message: string }) => i.message)).toEqual([
      'Location "Shop" isn\'t one of yours; its counts go to Main location.',
      'Location "Warehouse" isn\'t one of yours; its counts go to Main location.',
      "Counts from several locations are added together at Main location.",
    ]);
    await run(preview.id);
    expect(level(await product(TEE), "S", "Main location")).toBe(8);
  });

  it("with several locations, sets the count at each named location", async () => {
    await owner.post("/locations", { name: `Warehouse` }).expect(201);
    const csv = `Handle,Title,Option1 Name,Option1 Value,SKU,Location,Available (not editable),On hand (current),On hand (new)
${TEE},Tee,Size,S,${RUN}-S,main location,8,8,6
${TEE},Tee,Size,S,${RUN}-S,Warehouse,0,0,9
${TEE},Tee,Size,M,${RUN}-M,Warehouse,0,0,1
${TEE},Tee,Size,M,${RUN}-M,Nowhere,0,0,7`;
    const preview = await upload("inventory", csv);
    expect(preview.total).toBe(3);
    expect(preview.issues).toEqual([
      expect.objectContaining({
        row: 5,
        level: "error",
        message: expect.stringContaining('No location named "Nowhere"'),
      }),
    ]);
    expect(preview.sample[1].detail).toContain("Warehouse");
    await run(preview.id);

    const tee = await product(TEE);
    expect(level(tee, "S", "Main location")).toBe(6);
    expect(level(tee, "S", "Warehouse")).toBe(9);
    expect(level(tee, "M", "Warehouse")).toBe(1);
    expect(level(tee, "M", "Main location")).toBe(2); // untouched
    expect(tee.variants.find((v) => v.title === "S")!.inventory.on_hand).toBe(15);

    // A row without a location sets the main location.
    const plain = await upload("inventory", `SKU,On hand\n${RUN}-M,4`);
    await run(plain.id);
    expect(level(await product(TEE), "M", "Main location")).toBe(4);
  });

  it("exports one row per item and location, with HS code and origin", async () => {
    const csv = (await owner.get("/exports/inventory.csv").expect(200)).text;
    const t = readTable(Buffer.from(csv, "utf8"));
    const col = (name: string) => t.headers.indexOf(name);
    const rows = t.rows.filter((r) => r[col("SKU")] === `${RUN}-S`);
    expect(
      rows.map((r) => [r[col("Location")], r[col("On hand (new)")] || r[col("On hand (current)")]]),
    ).toEqual([
      ["Main location", "6"],
      ["Warehouse", "9"],
    ]);
    expect(rows[0]![col("HS Code")]).toBe("610910");
    expect(rows[0]![col("COO")]).toBe("PT");

    // The file goes back in unchanged.
    const back = await upload("inventory", csv);
    expect(back.issues).toEqual([]);
  });
});
