import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { Mailer, type Email } from "../src/mail/mailer";
import { ReviewRequestsService } from "../src/reviews/review-requests.service";
import { reviewRequestToken } from "../src/reviews/review-token";
import { api, createTestApp, login, RUN } from "./app";
import { uniqueImage } from "./fixtures";
import { reviewTokenIn } from "./review-link";
import { TEST_ENV } from "./test-env";

const DAY = 86_400_000;
const ADDRESS = {
  first_name: "Ayesha",
  last_name: "khan",
  address1: "12 Garden Road",
  city: "Lahore",
  postal_code: "54000",
  country: "PK",
};

/**
 * Reviews app, step 4 (docs/APPS.md §3.3): review-request emails after delivery
 * (or shipping), one reminder, the signed write-a-review link with photos, and
 * unsubscribing.
 */
describe("review requests", () => {
  let app: INestApplication;
  let requests: ReviewRequestsService;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let shippingId = "";
  let saved: Record<string, string | undefined> = {};
  const sent: Email[] = [];
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const buyer = `Buyer-${RUN}@Example.com`;
  const products: Record<string, { id: string; variant_id: string; handle: string }> = {};
  const http = () => request(app.getHttpServer());
  const sf = (m: "get" | "post", path: string) =>
    http()[m](`/api/v1/storefront${path}`).set("X-Store-Id", storeId);
  const run = (days: number) => requests.run(new Date(Date.now() + days * DAY), storeId);
  const tokenIn = (e: Email) => reviewTokenIn(e.text);

  /** Places an order through the real storefront checkout; returns its id. */
  const place = async (keys: string[]) => {
    const cart = await sf("post", "/cart").expect(201);
    const token = cart.body.data.token as string;
    const c = (m: "post" | "patch", p: string) =>
      http()[m](`/api/v1/storefront${p}`).set("X-Store-Id", storeId).set("X-Cart-Token", token);
    for (const k of keys)
      await c("post", "/cart/lines")
        .send({ variant_id: products[k]!.variant_id, quantity: 1 })
        .expect(201);
    await c("post", "/checkout").expect(200);
    await c("patch", "/checkout")
      .send({
        email: buyer,
        shipping_address: ADDRESS,
        shipping_method_id: shippingId,
        payment_method: "cod",
      })
      .expect(200);
    const done = await c("post", "/checkout/complete")
      .set("Idempotency-Key", `rr-${RUN}-${Math.random()}`)
      .send({})
      .expect(201);
    return done.body.data.order_id as string;
  };
  const ship = async (orderId: string) =>
    (await owner.post(`/orders/${orderId}/fulfillments`, { notify_customer: false }).expect(201))
      .body.data.fulfillments[0].id as string;
  const requestOf = (orderId: string) =>
    prisma.reviewRequest.findUniqueOrThrow({ where: { order_id: orderId } });

  beforeAll(async () => {
    saved = {
      CARTFORGE_EDITION: process.env.CARTFORGE_EDITION,
      STOREFRONT_URL: process.env.STOREFRONT_URL,
    };
    process.env.CARTFORGE_EDITION = "saas";
    process.env.STOREFRONT_URL = "https://shop.example.test";
    app = await createTestApp([
      {
        provide: Mailer,
        useValue: { enabled: true, send: async (e: Email) => (sent.push(e), true) },
      },
    ]);
    requests = app.get(ReviewRequestsService);
    const merchant = await login(app, "other@cartforge.test");
    storeId = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Review Requests ${RUN}`, currency: "PKR" })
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
    for (const k of ["lamp", "mug", "vase", "other"]) {
      const handle = `rr-${k}-${RUN}`;
      const p = (
        await owner
          .post("/products", {
            title: k[0]!.toUpperCase() + k.slice(1),
            handle,
            price_minor: 1000,
            status: "active",
            inventory_quantity: 50,
          })
          .expect(201)
      ).body.data;
      products[k] = { id: p.id, variant_id: p.variants[0].id, handle };
    }
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(saved))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    await prisma.$disconnect();
    await app.close();
  });

  it("asks nothing while Reviews isn't installed", async () => {
    const id = await place(["lamp"]);
    await ship(id);
    expect(await run(30)).toMatchObject({ scheduled: 0, sent: 0, reminded: 0, skipped: 0 });
    expect(await prisma.reviewRequest.count({ where: { order_id: id } })).toBe(0);
    await owner.post("/apps/reviews/install").expect(201);
  });

  let orderA = "";
  let tokenA = "";
  it("emails a request 7 days after shipping when no delivery is marked", async () => {
    orderA = await place(["lamp", "mug"]);
    await run(0);
    expect(await prisma.reviewRequest.count({ where: { order_id: orderA } })).toBe(0);

    await ship(orderA);
    expect(await run(0)).toMatchObject({ scheduled: 1, sent: 0 });
    const r = await requestOf(orderA);
    expect(r).toMatchObject({
      status: "scheduled",
      trigger: "shipped",
      email: buyer.toLowerCase(),
    });
    expect(Math.round((r.due_at.getTime() - Date.now()) / DAY)).toBe(7);

    expect(await run(6)).toMatchObject({ sent: 0 });
    sent.length = 0;
    expect(await run(8)).toMatchObject({ sent: 1 });
    expect(await run(8)).toMatchObject({ sent: 0 }); // never twice
    expect(sent).toHaveLength(1);
    const e = sent[0]!;
    expect(e.to).toBe(buyer.toLowerCase());
    expect(e.subject).toBe(`How was your order from Review Requests ${RUN}?`);
    expect(e.text).toContain("Hi Ayesha,");
    expect(e.text).toContain("Lamp");
    expect(e.text).toContain("Mug");
    expect(e.html).toContain("Unsubscribe from review emails");
    expect(e.headers?.["List-Unsubscribe"]).toMatch(
      /^<https:\/\/shop\.example\.test\/reviews\/unsubscribe\/[\w-]+\.[\w-]+\?store=/,
    );
    tokenA = tokenIn(e)!;
    expect(tokenA).toBe(reviewRequestToken(TEST_ENV.SESSION_SECRET!, r.id));
    expect(await requestOf(orderA)).toMatchObject({ status: "sent" });
    const events = await prisma.orderEvent.findMany({ where: { order_id: orderA, type: "email" } });
    expect(events.map((x) => x.message)).toContain(
      `Review request email sent to ${buyer.toLowerCase()}`,
    );
  });

  it("waits 5 days after delivery once a shipment is marked delivered", async () => {
    const id = await place(["vase"]);
    const fid = await ship(id);
    await run(0);
    expect(await requestOf(id)).toMatchObject({ trigger: "shipped" });
    await owner.post(`/orders/${id}/fulfillments/${fid}/delivered`).expect(200);
    await run(0);
    const r = await requestOf(id);
    expect(r.trigger).toBe("delivered");
    expect(Math.round((r.due_at.getTime() - Date.now()) / DAY)).toBe(5);
  });

  it("opens the write-a-review page only with a valid, sent link", async () => {
    const view = (await sf("get", `/review-requests/${tokenA}`).expect(200)).body.data;
    expect(view).toMatchObject({
      first_name: "Ayesha",
      author_name: "Ayesha K.",
      unsubscribed: false,
      products: [
        { product_id: products.lamp!.id, title: "Lamp", review: null },
        { product_id: products.mug!.id, title: "Mug", review: null },
      ],
    });
    expect(JSON.stringify(view)).not.toContain(buyer.toLowerCase());
    // Forged, malformed, other store, not yet sent.
    const forged = `${tokenA.split(".")[0]}.${"A".repeat(22)}`;
    await sf("get", `/review-requests/${forged}`).expect(404);
    await sf("get", "/review-requests/nope").expect(404);
    await http()
      .get(`/api/v1/storefront/review-requests/${tokenA}`)
      .set("X-Store-Id", "00000000-0000-4000-8000-000000000001")
      .expect(404);
    const scheduled = await prisma.reviewRequest.findFirstOrThrow({
      where: { store_id: storeId, status: "scheduled" },
    });
    await sf(
      "get",
      `/review-requests/${reviewRequestToken(TEST_ENV.SESSION_SECRET!, scheduled.id)}`,
    ).expect(404);
  });

  let lampReviewPhotos: string[] = [];
  it("publishes a verified 5★ review with photos, and holds a 2★ one for approval", async () => {
    const post = () => sf("post", `/review-requests/${tokenA}/reviews`);
    const res = await post()
      .field("product_id", products.lamp!.id)
      .field("rating", "5")
      .field("title", "Lovely lamp")
      .field("body", "Warm light, well made.")
      .field("author_name", "Ayesha K.")
      .attach("photos", await uniqueImage("jpeg"), "one.jpg")
      .attach("photos", await uniqueImage("png"), "two.png")
      .expect(200);
    const review = res.body.data.review;
    expect(review).toMatchObject({ rating: 5, status: "published", title: "Lovely lamp" });
    expect(review.media).toHaveLength(2);
    lampReviewPhotos = review.media.map((m: { id: string }) => m.id);

    const row = await prisma.review.findUniqueOrThrow({ where: { id: review.id } });
    expect(row).toMatchObject({
      source: "email_request",
      verified: true,
      order_id: orderA,
      author_email: buyer.toLowerCase(),
    });
    expect(await requestOf(orderA)).toMatchObject({ status: "completed" });

    // Shown on the product page, without private fields.
    const pub = (await sf("get", `/products/${products.lamp!.handle}/reviews`).expect(200)).body;
    expect(pub.summary).toMatchObject({ count: 1, average: 5 });
    expect(pub.data[0]).toMatchObject({ verified: true, author_name: "Ayesha K." });
    expect(pub.data[0].media).toHaveLength(2);
    expect(JSON.stringify(pub)).not.toContain(buyer.toLowerCase());

    // Customer photos stay out of the store's media library.
    const library = (await owner.get("/media?page_size=100").expect(200)).body.data as {
      id: string;
    }[];
    expect(library.some((m) => lampReviewPhotos.includes(m.id))).toBe(false);

    const low = await post()
      .field("product_id", products.mug!.id)
      .field("rating", "2")
      .field("author_name", "Ayesha K.")
      .expect(200);
    expect(low.body.data.review.status).toBe("pending");
    const mug = await prisma.product.findUniqueOrThrow({ where: { id: products.mug!.id } });
    expect(mug.rating_count).toBe(0);
  });

  it("rewrites the review through the same link and checks the input", async () => {
    const post = () => sf("post", `/review-requests/${tokenA}/reviews`);
    const res = await post()
      .field("product_id", products.lamp!.id)
      .field("rating", "3")
      .field("body", "Changed my mind a little.")
      .field("author_name", "Ayesha")
      .field("keep_media_ids", lampReviewPhotos[0]!)
      .expect(200);
    expect(res.body.data.review).toMatchObject({ rating: 3, status: "pending", title: null });
    expect(res.body.data.review.media.map((m: { id: string }) => m.id)).toEqual([
      lampReviewPhotos[0],
    ]);
    expect(await prisma.review.count({ where: { order_id: orderA } })).toBe(2);
    const lamp = await prisma.product.findUniqueOrThrow({ where: { id: products.lamp!.id } });
    expect(lamp.rating_count).toBe(0);

    const view = (await sf("get", `/review-requests/${tokenA}`).expect(200)).body.data;
    expect(view.author_name).toBe("Ayesha");
    expect(view.products[0].review).toMatchObject({ rating: 3, status: "pending" });

    // Not in the order · no stars · too many photos · not an image.
    let bad = await post()
      .field("product_id", products.other!.id)
      .field("rating", "5")
      .field("author_name", "A")
      .expect(422);
    expect(bad.body.error.fields[0].path).toBe("product_id");
    bad = await post().field("product_id", products.lamp!.id).field("author_name", "A").expect(422);
    expect(bad.body.error.fields[0].path).toBe("rating");
    let six = post()
      .field("product_id", products.lamp!.id)
      .field("rating", "5")
      .field("author_name", "A");
    for (let i = 0; i < 6; i++) six = six.attach("photos", await uniqueImage(), `p${i}.png`);
    await six.expect(422);
    let five = post()
      .field("product_id", products.lamp!.id)
      .field("rating", "5")
      .field("author_name", "A")
      .field("keep_media_ids", lampReviewPhotos[0]!);
    for (let i = 0; i < 5; i++) five = five.attach("photos", await uniqueImage(), `q${i}.png`);
    expect((await five.expect(422)).body.error.fields[0].path).toBe("photos");
    await post()
      .field("product_id", products.lamp!.id)
      .field("rating", "5")
      .field("author_name", "A")
      .attach("photos", Buffer.from("not an image"), {
        filename: "x.png",
        contentType: "image/png",
      })
      .expect(422);
  });

  it("keeps a review the store hid hidden when it is rewritten", async () => {
    const row = await prisma.review.findFirstOrThrow({
      where: { order_id: orderA, product_id: products.mug!.id },
    });
    await owner.patch(`/reviews/${row.id}`, { status: "hidden" }).expect(200);
    await sf("post", `/review-requests/${tokenA}/reviews`)
      .field("product_id", products.mug!.id)
      .field("rating", "5")
      .field("author_name", "Ayesha K.")
      .expect(200);
    expect((await prisma.review.findUniqueOrThrow({ where: { id: row.id } })).status).toBe(
      "hidden",
    );
  });

  it("sends one reminder when nothing was written, never for completed requests", async () => {
    const id = await place(["mug"]);
    await ship(id);
    await run(0);
    sent.length = 0;
    // This order's request, and the delivered vase order's from earlier.
    expect(await run(8)).toMatchObject({ sent: 2, reminded: 0 });
    expect(await run(12)).toMatchObject({ reminded: 0 });
    expect(await run(14)).toMatchObject({ reminded: 2 });
    expect(await run(20)).toMatchObject({ reminded: 0 });
    const r = await requestOf(id);
    const mine = sent.filter(
      (e) => tokenIn(e) === reviewRequestToken(TEST_ENV.SESSION_SECRET!, r.id),
    );
    expect(mine.map((e) => e.subject)).toEqual([
      `How was your order from Review Requests ${RUN}?`,
      `A quick reminder from Review Requests ${RUN}`,
    ]);
    expect(r.reminder_sent_at).not.toBeNull();
    expect((await requestOf(orderA)).reminder_sent_at).toBeNull();
  });

  it("leaves excluded products out of automatic requests", async () => {
    await owner
      .patch("/apps/reviews/settings", { request_excluded_product_ids: [products.other!.id] })
      .expect(200);
    const only = await place(["other"]);
    const mixed = await place(["other", "vase"]);
    await ship(only);
    await ship(mixed);
    await run(0);
    sent.length = 0;
    await run(8);
    expect(await requestOf(only)).toMatchObject({
      status: "skipped",
      skip_reason: "nothing_to_review",
      counted_month: null,
    });
    const r = await requestOf(mixed);
    expect(r.status).toBe("sent");
    const mail = sent.find(
      (e) => tokenIn(e) === reviewRequestToken(TEST_ENV.SESSION_SECRET!, r.id),
    );
    expect(mail?.text).toContain("Vase");
    expect(mail?.text).not.toContain("Other");
    await owner.patch("/apps/reviews/settings", { request_excluded_product_ids: [] }).expect(200);
  });

  it("unsubscribing stops every later email to that address", async () => {
    const id = await place(["lamp"]);
    await ship(id);
    await run(0);
    await sf("post", `/review-unsubscribe/${tokenA}`).expect(204);
    await sf("post", `/review-unsubscribe/${tokenA}`).expect(204);
    expect((await sf("get", `/review-requests/${tokenA}`).expect(200)).body.data.unsubscribed).toBe(
      true,
    );
    expect(await requestOf(id)).toMatchObject({ status: "skipped", skip_reason: "unsubscribed" });
    sent.length = 0;
    await run(30);
    expect(sent).toHaveLength(0);
  });

  it("the cron endpoint is hidden without the secret", async () => {
    await http().get("/api/v1/internal/cron/reviews").expect(404);
    await http()
      .get("/api/v1/internal/cron/reviews")
      .set("Authorization", "Bearer wrong-secret-wrong-secret")
      .expect(404);
  });

  it("links stop working once the app is uninstalled", async () => {
    await owner.delete("/apps/reviews").expect(200);
    await sf("get", `/review-requests/${tokenA}`).expect(404);
  });
});
