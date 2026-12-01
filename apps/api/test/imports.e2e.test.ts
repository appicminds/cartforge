import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import { readTable } from "../src/imports/csv";
import { api, createTestApp, login, RUN, type Session } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN = SEED_STORES.main.id;

/** CSV import/export: Shopify files in, Shopify-layout files out, re-import updates. */
describe("CSV import and export", () => {
  let app: INestApplication;
  let ownerSession: Session;
  let owner: ReturnType<typeof api>;
  let catalog: ReturnType<typeof api>;
  let catalogSession: Session;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);

  beforeAll(async () => {
    app = await createTestApp();
    ownerSession = await login(app, "owner@cartforge.test");
    owner = api(app, ownerSession, MAIN);
    catalogSession = await login(app, "catalog@cartforge.test");
    catalog = api(app, catalogSession, MAIN);
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  const upload = (s: Session, kind: string, csv: string, name = `${kind}.csv`) =>
    request(app.getHttpServer())
      .post(`/api/v1/imports/${kind}/preview`)
      .set("Cookie", s.cookies)
      .set("X-Store-Id", MAIN)
      .set("X-CSRF-Token", s.csrf)
      .attach("file", Buffer.from(csv, "utf8"), name);

  /** Start, then step until done (what the admin does). */
  const run = async (id: string, update_existing = false) => {
    let job = (await owner.post(`/imports/${id}/start`, { update_existing }).expect(200)).body.data;
    for (let i = 0; job.status === "running" && i < 50; i++)
      job = (await owner.post(`/imports/${id}/step`).expect(200)).body.data;
    return job;
  };

  const download = async (path: string) => {
    const res = await owner.get(path).expect(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toContain("attachment");
    return res.text;
  };

  const H = `abaya-${RUN}`;
  const SHOPIFY = `Handle,Title,Body (HTML),Vendor,Type,Tags,Published,Option1 Name,Option1 Value,Option2 Name,Option2 Value,Variant SKU,Variant Inventory Tracker,Variant Inventory Qty,Variant Inventory Policy,Variant Price,Variant Compare At Price,Variant Requires Shipping,Variant Taxable,Image Src,Image Position,Image Alt Text,Status,Collection
${H},Dantel Abaya ${RUN},<p>Soft</p>,Silsila,Abaya ${RUN},"new, ${RUN}",true,Size,S,Length,52,${RUN}-S-52,shopify,3,deny,"5,500.00",6000,true,true,http://127.0.0.1/a.jpg,1,Front,active,Imported ${RUN}
${H},,,,,,,,S,,54,${RUN}-S-54,shopify,0,deny,5500,,true,true,,,,,
${H},,,,,,,,M,,52,${RUN}-M-52,shopify,2,continue,5500,,true,true,,,,,
sheila-${RUN},Plain Sheila ${RUN},,Silsila,,,false,Title,Default Title,,,${RUN}-SH,,,deny,25,,true,true,,,,draft,
`;

  it("previews a Shopify product file without saving, then imports it", async () => {
    const before = await prisma.product.count({ where: { store_id: MAIN, handle: H } });
    const preview = (await upload(ownerSession, "products", SHOPIFY).expect(201)).body.data;
    expect(preview).toMatchObject({
      kind: "products",
      format: "shopify",
      total: 2,
      existing: 0,
      variants: 3,
      images: 1,
    });
    expect(preview.sample[0]).toMatchObject({
      title: `Dantel Abaya ${RUN}`,
      detail: expect.stringContaining("3 variants"),
    });
    expect(
      preview.columns.find((c: { header: string }) => c.header === "Variant Price").used_as,
    ).toBe("Price");
    expect(await prisma.product.count({ where: { store_id: MAIN, handle: H } })).toBe(before);

    const job = await run(preview.id);
    expect(job).toMatchObject({ status: "done", created: 2, updated: 0, failed: 0 });
    // A link to a private address is never fetched; it's reported and the product still saved.
    expect(job.issues.some((i: { message: string }) => i.message.includes("private address"))).toBe(
      true,
    );

    const p = await prisma.product.findFirstOrThrow({
      where: { store_id: MAIN, handle: H },
      include: {
        variants: {
          where: { deleted_at: null },
          include: { inventory: true },
          orderBy: { position: "asc" },
        },
        categories: { include: { category: true } },
        collections: { include: { collection: true } },
        tags: { include: { tag: true } },
      },
    });
    expect(p).toMatchObject({ status: "active", vendor: "Silsila", product_type: "variable" });
    expect(p.categories[0]!.category.name).toBe(`Abaya ${RUN}`);
    expect(p.collections[0]!.collection.title).toBe(`Imported ${RUN}`);
    expect(p.tags.map((t) => t.tag.name).sort()).toEqual([RUN, "new"].sort());
    // Only the combinations in the file (M / 54 wasn't listed).
    expect(
      p.variants.map((v) => [
        v.title,
        v.sku,
        Number(v.price_minor),
        v.inventory[0]?.on_hand,
        v.continue_selling,
      ]),
    ).toEqual([
      ["S / 52", `${RUN}-S-52`, 550000, 3, false],
      ["S / 54", `${RUN}-S-54`, 550000, 0, false],
      ["M / 52", `${RUN}-M-52`, 550000, 2, true],
    ]);
    expect(Number(p.variants[0]!.compare_at_minor)).toBe(600000);
    const sheila = await prisma.product.findFirstOrThrow({
      where: { store_id: MAIN, handle: `sheila-${RUN}` },
      include: { variants: true },
    });
    expect(sheila).toMatchObject({ status: "draft", product_type: "simple" });
    expect(Number(sheila.variants[0]!.price_minor)).toBe(2500);
  });

  it("exports products in Shopify's layout and re-imports them as updates", async () => {
    const csv = await download("/exports/products.csv");
    const table = readTable(Buffer.from(csv, "utf8"));
    expect(table.headers.slice(0, 4)).toEqual(["Handle", "Title", "Body (HTML)", "Vendor"]);
    const mine = table.rows.filter((r) => r[0] === H);
    expect(mine).toHaveLength(3);
    expect(mine[0]![table.headers.indexOf("Variant Price")]).toBe("5500.00");
    expect(mine[2]![table.headers.indexOf("Option1 Value")]).toBe("M");

    // Change a price in the exported file and import it back with "update existing".
    const priceCol = table.headers.indexOf("Variant Price");
    const edited = [
      table.headers,
      ...table.rows
        .filter((r) => r[0] === H)
        .map((r, i) => (i === 0 ? r.map((c, k) => (k === priceCol ? "4999" : c)) : r)),
    ]
      .map((r) => r.map((c) => (/[",\n]/.test(c) ? `"${c.replaceAll('"', '""')}"` : c)).join(","))
      .join("\n");
    const skip = (await upload(ownerSession, "products", edited).expect(201)).body.data;
    expect(skip.existing).toBe(1);
    expect(await run(skip.id, false)).toMatchObject({ skipped: 1, updated: 0 });
    const again = (await upload(ownerSession, "products", edited).expect(201)).body.data;
    expect(await run(again.id, true)).toMatchObject({ status: "done", updated: 1, failed: 0 });
    const v = await prisma.productVariant.findFirstOrThrow({
      where: { sku: `${RUN}-S-52`, deleted_at: null },
    });
    expect(Number(v.price_minor)).toBe(499900);
  });

  it("imports customers from a Shopify export and exports them back", async () => {
    const email = `ayesha-${RUN}@example.com`;
    const csv = `First Name,Last Name,Email,Accepts Email Marketing,Default Address Address1,Default Address City,Default Address Province Code,Default Address Country Code,Default Address Zip,Phone,Note,Tags
Ayesha,Khan,${email.toUpperCase()},yes,12 Mall Road,Lahore,PB,PK,54000,+92 300 1112223,VIP,"vip, eid"
,,,no,,,,,,,,`;
    const preview = (await upload(ownerSession, "customers", csv).expect(201)).body.data;
    expect(preview).toMatchObject({ format: "shopify", total: 1, issue_counts: { errors: 1 } });
    expect(await run(preview.id)).toMatchObject({ created: 1 });
    const c = await prisma.customer.findFirstOrThrow({
      where: { store_id: MAIN, email },
      include: { addresses: true },
    });
    expect(c).toMatchObject({
      first_name: "Ayesha",
      accepts_marketing: true,
      tags: ["vip", "eid"],
      note: "VIP",
    });
    expect(c.addresses[0]).toMatchObject({
      is_default: true,
      address: expect.objectContaining({ city: "Lahore", country: "PK" }),
    });

    const out = readTable(Buffer.from(await download("/exports/customers.csv"), "utf8"));
    const row = out.rows.find((r) => r[out.headers.indexOf("Email")] === email)!;
    expect(row[out.headers.indexOf("Default Address City")]).toBe("Lahore");
    expect(row[out.headers.indexOf("Tags")]).toBe("vip, eid");
  });

  it("sets stock from Shopify's inventory file, by SKU or handle + options", async () => {
    const csv = `Handle,Title,Option1 Name,Option1 Value,Option2 Name,Option2 Value,SKU,Location,Available (not editable),On hand (current),On hand (new)
${H},x,Size,S,Length,54,,Shop,0,0,8
,,,,,,${RUN}-M-52,Shop,2,2,5
,,,,,,unknown-${RUN},Shop,0,0,1`;
    const preview = (await upload(ownerSession, "inventory", csv).expect(201)).body.data;
    expect(preview).toMatchObject({ format: "shopify", total: 3, existing: 2 });
    expect(await run(preview.id)).toMatchObject({ updated: 2, skipped: 1 });
    const level = async (sku: string) =>
      (
        await prisma.productVariant.findFirstOrThrow({
          where: { sku },
          include: { inventory: true },
        })
      ).inventory[0]!.on_hand;
    expect(await level(`${RUN}-S-54`)).toBe(8);
    expect(await level(`${RUN}-M-52`)).toBe(5);

    const out = readTable(Buffer.from(await download("/exports/inventory.csv"), "utf8"));
    const row = out.rows.find((r) => r[out.headers.indexOf("SKU")] === `${RUN}-S-54`)!;
    expect(row[out.headers.indexOf("On hand (current)")]).toBe("8");
  });

  it("exports orders one row per item, and checks permissions and bad files", async () => {
    const out = readTable(Buffer.from(await download("/exports/orders.csv"), "utf8"));
    expect(out.headers.slice(0, 3)).toEqual(["Name", "Email", "Financial Status"]);

    // Catalog staff can import products but not customers or stock (no permission).
    await upload(catalogSession, "customers", "Email\na@b.co").expect(403);
    await catalog.get("/exports/orders.csv").expect(403);
    // Excel files and files with no known columns are explained.
    const xlsx = await request(app.getHttpServer())
      .post("/api/v1/imports/products/preview")
      .set("Cookie", ownerSession.cookies)
      .set("X-Store-Id", MAIN)
      .set("X-CSRF-Token", ownerSession.csrf)
      .attach("file", Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]), "p.xlsx")
      .expect(422);
    expect(xlsx.body.error.fields[0].message).toContain("Save As");
    const unknown = (await upload(ownerSession, "products", "Foo,Bar\n1,2").expect(422)).body;
    expect(unknown.error.fields[0].message).toContain("recognised");
  });
});
