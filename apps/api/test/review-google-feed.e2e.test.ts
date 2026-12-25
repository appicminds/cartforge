import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

/**
 * Reviews app, step 15 (docs/APPS.md §6.14): the Google Shopping feed, reviewer name format
 * and the Look settings in the store's identity.
 */
describe("review Google feed and Look", () => {
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let edition: string | undefined;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const product = { id: "", handle: "" };
  let shopperId = "";
  const http = () => request(app.getHttpServer());
  const feed = () =>
    http().get("/api/v1/storefront/reviews/google-feed.xml").set("X-Store-Id", storeId);
  const settings = (body: Record<string, unknown>) =>
    owner.patch("/apps/reviews/settings", body).expect(200);
  const review = (over: Record<string, unknown>) =>
    prisma.review.create({
      data: {
        store_id: storeId,
        product_id: product.id,
        rating: 5,
        body: "Soft and warm",
        author_name: "Maya Lopez",
        author_email: `feed-${RUN}-${Math.random()}@example.com`,
        source: "storefront",
        status: "published",
        ...over,
      },
    });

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
        .send({ store_name: `Feed & Co ${RUN}`, currency: "USD" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    const p = (
      await owner
        .post("/products", {
          title: "Dog Bed",
          vendor: "Pawfect",
          handle: `feed-bed-${RUN}`,
          price_minor: 3000,
          status: "active",
          inventory_quantity: 9,
          sku: `BED-${RUN}`,
          barcode: "4006381333931",
        })
        .expect(201)
    ).body.data;
    Object.assign(product, { id: p.id, handle: p.handle });
    await owner.post("/apps/reviews/install").expect(201);
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  it("is off until the merchant turns it on, and lists only reviews Google may show", async () => {
    await feed().expect(404);
    const shopper = await review({ title: "Best <bed>", source: "email_request" });
    shopperId = shopper.id;
    await review({ body: "", author_name: "No Text" });
    await review({ status: "pending", author_name: "Waiting" });
    await review({ source: "admin", author_name: "Store Wrote" });

    const off = (await owner.get("/reviews/google-feed").expect(200)).body.data;
    expect(off).toMatchObject({ enabled: false, review_count: 1 });
    expect(off.url).toMatch(/\/reviews\/google-shopping\.xml/);
    expect(off.last_updated).toEqual(expect.any(String));

    await settings({ google_feed_enabled: true, google_feed_id_prefix: "US_" });
    const res = await feed().expect(200);
    expect(res.headers["content-type"]).toMatch(/application\/xml/);
    const xml = res.text;
    expect(xml).toContain("<version>2.3</version>");
    expect(xml).toContain(`<name>Feed &amp; Co ${RUN}</name>`);
    expect(xml.match(/<review>/g)).toHaveLength(1);
    expect(xml).toContain(`<review_id>${shopper.id}</review_id>`);
    expect(xml).toContain("<title>Best &lt;bed&gt;</title>");
    expect(xml).toContain(`<skus><sku>US_BED-${RUN}</sku></skus>`);
    expect(xml).toContain("<brands><brand>Pawfect</brand></brands>");
    expect(xml).toContain("<collection_method>post_fulfillment</collection_method>");
    expect(xml).toMatch(
      new RegExp(`<product_url>[^<]*/products/${product.handle}(\\?[^<]*)?</product_url>`),
    );
    for (const hidden of ["No Text", "Waiting", "Store Wrote", "@example.com"])
      expect(xml).not.toContain(hidden);
  });

  it("matches products by barcode, ID or nothing, and rejects a bad prefix", async () => {
    await settings({ google_feed_id_source: "barcode" });
    let xml = (await feed().expect(200)).text;
    expect(xml).toContain("<gtins><gtin>4006381333931</gtin></gtins>");
    expect(xml).not.toContain("<skus>");
    await settings({ google_feed_id_source: "id", google_feed_id_prefix: "" });
    xml = (await feed().expect(200)).text;
    expect(xml).toContain(`<skus><sku>${product.id}</sku></skus>`);
    await settings({ google_feed_id_source: "none" });
    xml = (await feed().expect(200)).text;
    expect(xml).not.toContain("<gtins>");
    expect(xml).not.toContain("<skus>");
    await owner.patch("/apps/reviews/settings", { google_feed_id_prefix: "US <x>" }).expect(422);
  });

  it("shows reviewers' names as the store chose, everywhere shoppers see them", async () => {
    const names = async () => {
      const page = (
        await http()
          .get(`/api/v1/storefront/products/${product.handle}/reviews`)
          .set("X-Store-Id", storeId)
          .expect(200)
      ).body;
      const xml = (await feed().expect(200)).text;
      const mine = page.data.find((r: { id: string }) => r.id === shopperId);
      return { list: mine.author_name as string, xml };
    };
    expect((await names()).list).toBe("Maya Lopez");
    await settings({ name_format: "first_initial" });
    let n = await names();
    expect(n.list).toBe("Maya L.");
    expect(n.xml).toContain('<name is_anonymous="false">Maya L.</name>');
    expect(n.xml).not.toContain("Lopez");
    await settings({ name_format: "initials" });
    n = await names();
    expect(n.list).toBe("M. L.");
    // The admin still sees the full name.
    const admin = (await owner.get(`/reviews?product_id=${product.id}`).expect(200)).body.data;
    expect(admin.map((r: { author_name: string }) => r.author_name)).toContain("Maya Lopez");
  });

  it("gives the storefront the rating icon and date format", async () => {
    await settings({ star_icon: "paw", date_format: "relative" });
    const store = (
      await http().get("/api/v1/storefront/store").set("X-Store-Id", storeId).expect(200)
    ).body.data;
    expect(store.review_style).toMatchObject({ star_icon: "paw", date_format: "relative" });
    await owner.patch("/apps/reviews/settings", { star_icon: "unicorn" }).expect(422);
  });

  it("lists the products left out of review requests by title", async () => {
    expect((await owner.get("/reviews/requests/excluded-products").expect(200)).body.data).toEqual(
      [],
    );
    await settings({
      request_excluded_product_ids: [product.id, "00000000-0000-4000-8000-00000000dead"],
    });
    expect((await owner.get("/reviews/requests/excluded-products").expect(200)).body.data).toEqual([
      { id: product.id, title: "Dog Bed", thumbnail_url: null },
    ]);
    await owner
      .patch("/apps/reviews/settings", { request_excluded_product_ids: ["nope"] })
      .expect(422);
  });
});
