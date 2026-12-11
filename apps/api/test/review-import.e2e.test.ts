import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { readTable } from "../src/imports/csv";
import { api, createTestApp, login, RUN, type Session } from "./app";
import { TEST_ENV } from "./test-env";

/**
 * Reviews app, step 6 (docs/APPS.md §3.1 "Import / export"): reviews from other apps'
 * CSV exports through the store's import jobs, and the reviews export.
 */
describe("review import and export", () => {
  let app: INestApplication;
  let merchant: Session;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let shippingId = "";
  let saved: string | undefined;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const products: Record<string, { id: string; variant_id: string; handle: string }> = {};
  const http = () => request(app.getHttpServer());

  const upload = (csv: string, name = "reviews.csv") =>
    http()
      .post("/api/v1/imports/reviews/preview")
      .set("Cookie", merchant.cookies)
      .set("X-Store-Id", storeId)
      .set("X-CSRF-Token", merchant.csrf)
      .attach("file", Buffer.from(csv, "utf8"), name);
  const run = async (id: string) => {
    let job = (await owner.post(`/imports/${id}/start`, { update_existing: false }).expect(200))
      .body.data;
    for (let i = 0; job.status === "running" && i < 50; i++)
      job = (await owner.post(`/imports/${id}/step`).expect(200)).body.data;
    return job;
  };

  /** A COD order through the storefront checkout (for the verified-buyer match). */
  const place = async (key: string, email: string) => {
    const cart = (
      await http().post("/api/v1/storefront/cart").set("X-Store-Id", storeId).expect(201)
    ).body.data.token as string;
    const c = (m: "post" | "patch", p: string) =>
      http()[m](`/api/v1/storefront${p}`).set("X-Store-Id", storeId).set("X-Cart-Token", cart);
    await c("post", "/cart/lines")
      .send({ variant_id: products[key]!.variant_id, quantity: 1 })
      .expect(201);
    await c("post", "/checkout").expect(200);
    await c("patch", "/checkout")
      .send({
        email,
        shipping_address: {
          first_name: "Ayesha",
          last_name: "Khan",
          address1: "4 Mall Road",
          city: "Lahore",
          postal_code: "54000",
          country: "PK",
        },
        shipping_method_id: shippingId,
        payment_method: "cod",
      })
      .expect(200);
    return (
      await c("post", "/checkout/complete")
        .set("Idempotency-Key", `ri-${RUN}-${Math.random()}`)
        .send({})
        .expect(201)
    ).body.data.order_id as string;
  };

  beforeAll(async () => {
    saved = process.env.CARTFORGE_EDITION;
    process.env.CARTFORGE_EDITION = "saas";
    app = await createTestApp();
    merchant = await login(app, "other@cartforge.test");
    storeId = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Review Import ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    await owner
      .put("/settings/checkout", {
        tax_rate_bps: 0,
        prices_include_tax: false,
        tax_shipping: false,
        phone: "hidden",
        reservation_minutes: 15,
        terms_required: false,
        custom_fields: [],
        cod_enabled: true,
        cod_instructions: "Cash on delivery.",
        bank_transfer_enabled: false,
        bank_transfer_instructions: "",
      })
      .expect(200);
    shippingId = (
      await owner
        .post("/shipping-methods", { name: "Standard", price_minor: 0, countries: [] })
        .expect(201)
    ).body.data.id;
    for (const [k, title] of [
      ["abaya", "Black Abaya"],
      ["throw", "Linen Throw"],
    ] as const) {
      const p = (
        await owner
          .post("/products", {
            title,
            handle: `ri-${k}-${RUN}`,
            price_minor: 5000,
            status: "active",
            inventory_quantity: 50,
            sku: `RI-${k.toUpperCase()}-${RUN}`,
          })
          .expect(201)
      ).body.data;
      products[k] = { id: p.id, variant_id: p.variants[0].id, handle: p.handle };
    }
  });

  afterAll(async () => {
    if (saved === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = saved;
    await prisma.$disconnect();
    await app.close();
  });

  const judgeme = () =>
    "title,body,rating,review_date,source,curated,reviewer_name,reviewer_email,product_id,product_handle,reply,reply_date,picture_urls,ip_address,location\n" +
    `Love it,"Soft, warm.",5,2024-03-05 14:20:00 UTC,web,ok,Ayesha K.,AYESHA-${RUN}@example.com,1,${products.abaya!.handle},Thank you!,2024-03-06 09:00:00 UTC,http://127.0.0.1/a.jpg,1.2.3.4,"Lahore, Pakistan"\n` +
    `,,4,2024-04-01,web,ok,Bilal,,1,${products.abaya!.handle},,,,,\n` +
    `Meh,Not for me,2,2024-04-02,web,not-yet,Omar,,1,${products.abaya!.handle},,,,,\n` +
    `Buy,spam text,1,2024-04-03,web,spam,Bot,,1,${products.abaya!.handle},,,,,\n` +
    `Gone,From an old product,5,2024-04-04,web,ok,Sara,,1,deleted-product-${RUN},,,,,\n`;

  it("needs the app", async () => {
    const res = await upload(judgeme()).expect(404);
    expect(res.body.error.code).toBe("APP_NOT_INSTALLED");
    await owner.post("/apps/reviews/install").expect(201);
  });

  it("imports a Judge.me export: dates, statuses, replies; verified only with an order here", async () => {
    await place("abaya", `ayesha-${RUN}@example.com`);

    const preview = (await upload(judgeme()).expect(201)).body.data;
    expect(preview).toMatchObject({
      kind: "reviews",
      format: "judgeme",
      total: 4,
      existing: 0,
      images: 1,
      issue_counts: { errors: 1 },
    });
    expect(preview.issues[0]).toMatchObject({ row: 6, level: "error" });
    expect(preview.issues[0].message).toContain(`deleted-product-${RUN}`);
    expect(preview.sample[0]).toMatchObject({ title: "Ayesha K. on Black Abaya", exists: false });
    expect(preview.sample[0].detail).toContain("5★");

    const job = await run(preview.id);
    expect(job).toMatchObject({ status: "done", created: 4, skipped: 0, failed: 0 });
    // The photo link points at a private address: skipped with a warning, review kept.
    expect(job.issues.some((i: { message: string }) => i.message.includes("127.0.0.1"))).toBe(true);

    const rows = await prisma.review.findMany({
      where: { store_id: storeId },
      orderBy: { submitted_at: "asc" },
      include: { media: true },
    });
    expect(rows.map((r) => [r.author_name, r.status, r.source])).toEqual([
      ["Ayesha K.", "published", "import"],
      ["Bilal", "published", "import"],
      ["Omar", "pending", "import"],
      ["Bot", "spam", "import"],
    ]);
    const ayesha = rows[0]!;
    expect(ayesha).toMatchObject({
      author_email: `ayesha-${RUN}@example.com`,
      author_country: "PK",
      verified: true,
      reply_body: "Thank you!",
      body: "Soft, warm.",
    });
    expect(ayesha.order_id).not.toBeNull();
    expect(ayesha.submitted_at.toISOString()).toBe("2024-03-05T14:20:00.000Z");
    expect(ayesha.published_at!.toISOString()).toBe("2024-03-05T14:20:00.000Z");
    expect(ayesha.replied_at!.toISOString()).toBe("2024-03-06T09:00:00.000Z");
    expect(ayesha.media).toHaveLength(0);
    expect(rows[1]).toMatchObject({ verified: false, order_id: null, body: "", title: null });

    const p = await prisma.product.findUniqueOrThrow({ where: { id: products.abaya!.id } });
    expect(p.rating_count).toBe(2);
    expect(Number(p.rating_avg)).toBe(4.5);

    // The storefront shows them with their original dates.
    const page = (
      await http()
        .get(`/api/v1/storefront/products/${products.abaya!.handle}/reviews`)
        .set("X-Store-Id", storeId)
        .expect(200)
    ).body;
    expect(page.summary.count).toBe(2);
  });

  it("importing the same file again adds nothing", async () => {
    const preview = (await upload(judgeme()).expect(201)).body.data;
    expect(preview.existing).toBe(4);
    expect(preview.sample[0].exists).toBe(true);
    const job = await run(preview.id);
    expect(job).toMatchObject({ created: 0, skipped: 4 });
    expect(await prisma.review.count({ where: { store_id: storeId } })).toBe(4);
  });

  it("finds products by SKU, product link or name in any sheet", async () => {
    const csv =
      "Product,SKU,Product URL,Stars,Review,Name,Date\n" +
      `,RI-THROW-${RUN},,5,By SKU,A,2023-01-01\n` +
      `,,https://shop.example/products/${products.throw!.handle}?variant=1,4,By link,B,2023-01-02\n` +
      `Linen Throw,,,3,By name,C,2023-01-03\n` +
      `Nothing Like It,,,5,No match,D,2023-01-04\n`;
    const preview = (await upload(csv).expect(201)).body.data;
    expect(preview).toMatchObject({ format: "spreadsheet", total: 3 });
    expect(preview.issues).toEqual([
      expect.objectContaining({
        row: 5,
        level: "error",
        message: 'No product with name "Nothing Like It".',
      }),
    ]);
    const job = await run(preview.id);
    expect(job.created).toBe(3);
    const p = await prisma.product.findUniqueOrThrow({ where: { id: products.throw!.id } });
    expect(p.rating_count).toBe(3);
  });

  it("rejects files without a rating column it can read", async () => {
    const res = await upload("Foo,Bar\n1,2\n").expect(422);
    expect(res.body.error.fields[0].path).toBe("file");
  });

  it("exports every review with emails, and the export imports back as duplicates", async () => {
    const res = await owner.get("/reviews/export.csv").expect(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toMatch(/reviews_export_\d{4}-\d{2}-\d{2}\.csv/);
    const t = readTable(Buffer.from(res.text));
    expect(t.headers.slice(0, 6)).toEqual([
      "product_handle",
      "product_title",
      "rating",
      "title",
      "body",
      "author_name",
    ]);
    expect(t.rows).toHaveLength(7);
    const ayesha = t.rows.find((r) => r[5] === "Ayesha K.")!;
    expect(ayesha[6]).toBe(`ayesha-${RUN}@example.com`);
    expect(ayesha[8]).toBe("published");
    expect(ayesha[9]).toBe("import");
    expect(ayesha[10]).toBe("yes");
    expect(ayesha[12]).toMatch(/^#?\d+/); // order name

    const preview = (await upload(res.text, "reviews_export.csv").expect(201)).body.data;
    expect(preview).toMatchObject({ format: "shopsyard", total: 7, existing: 7 });
  });
});
