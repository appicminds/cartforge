import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { Mailer, type Email } from "../src/mail/mailer";
import { ReviewRequestsService } from "../src/reviews/review-requests.service";
import { ReviewNotificationsService } from "../src/reviews/review-notifications.service";
import { reviewTokenIn } from "./review-link";
import { api, createTestApp, login, RUN } from "./app";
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
 * Reviews app, step 10 (docs/APPS.md §6.2): emails built from the store's words and blocks,
 * preview and test send, opens/clicks and sales from review emails, the reply email, the
 * store's new-review email and the weekly summary.
 */
describe("review emails", () => {
  let app: INestApplication;
  let requests: ReviewRequestsService;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let shippingId = "";
  let saved: Record<string, string | undefined> = {};
  const sent: Email[] = [];
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const buyer = `Mail-Buyer-${RUN}@Example.com`;
  const products: Record<string, { id: string; variant_id: string; handle: string }> = {};
  const http = () => request(app.getHttpServer());
  const sf = (m: "get" | "post", path: string) =>
    http()[m](`/api/v1/storefront${path}`).set("X-Store-Id", storeId);
  const run = (days: number) => requests.run(new Date(Date.now() + days * DAY), storeId);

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
      .set("Idempotency-Key", `re-${RUN}-${Math.random()}`)
      .send({})
      .expect(201);
    return done.body.data.order_id as string;
  };
  const ship = async (orderId: string) =>
    (await owner.post(`/orders/${orderId}/fulfillments`, { notify_customer: false }).expect(201))
      .body.data.fulfillments[0].id as string;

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
        .send({ store_name: `Review Emails ${RUN}`, currency: "PKR" })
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
      const handle = `re-${k}-${RUN}`;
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

  const settings = (patch: object) => owner.patch("/apps/reviews/settings", patch).expect(200);
  const store = () => prisma.store.findUniqueOrThrow({ where: { id: storeId } });
  const days = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
  const trackIn = (text: string, kind: "c" | "o") =>
    new RegExp(`/e/${kind}/([\\w-]+\\.[\\w-]+)`).exec(text)?.[1];
  const htmlTrack = (html: string, kind: "c" | "o") =>
    new RegExp(`/e/${kind}/([\\w-]+\\.[\\w-]+)`).exec(html)?.[1];
  let orderId = "";
  let requestEmail: Email;

  it("lists every email with its default words, and saves changed words and blocks", async () => {
    await owner.post("/apps/reviews/install").expect(201);
    const list = (await owner.get("/reviews/emails").expect(200)).body.data;
    expect(list.map((e: { key: string }) => e.key)).toEqual([
      "request",
      "reminder",
      "reward",
      "reply",
      "question_answered",
      "new_review",
      "new_question",
      "weekly_summary",
    ]);
    expect(list[0]).toMatchObject({
      words: { subject: "How was your order from {store_name}?", button: "Write a review" },
      blocks: { products: true, reward: true },
      edited: false,
    });
    await settings({
      thank_you_enabled: true,
      emails: {
        request: {
          subject: "{first_name}, a minute for {store_name}?",
          heading: "Tell us about order {order_number}",
          blocks: { products: false },
        },
      },
    });
    const after = (await owner.get("/reviews/emails").expect(200)).body.data[0];
    expect(after).toMatchObject({
      words: { subject: "{first_name}, a minute for {store_name}?" },
      blocks: { products: false, reward: true },
      edited: true,
    });
    // Unknown fields and over-long words are refused.
    await owner
      .patch("/apps/reviews/settings", { emails: { request: { subject: "x".repeat(151) } } })
      .expect(422);
    await owner.patch("/apps/reviews/settings", { emails: { nope: {} } }).expect(422);
  });

  it("sends the request with those words, a tracked button and an open pixel", async () => {
    orderId = await place(["lamp"]);
    await ship(orderId);
    sent.length = 0;
    await run(8);
    requestEmail = sent.find((e) => e.to === buyer.toLowerCase())!;
    expect(requestEmail.subject).toBe(`Ayesha, a minute for Review Emails ${RUN}?`);
    expect(requestEmail.html).toContain("Tell us about order #");
    expect(requestEmail.text).not.toContain("Lamp"); // products block off
    expect(requestEmail.text).toContain("Add a photo or video and get 10% off your next order.");
    expect(trackIn(requestEmail.text, "c")).toBeTruthy();
    expect(htmlTrack(requestEmail.html, "o")).toBeTruthy();
    expect(requestEmail.text).toContain("https://shop.example.test/e/c/");
    const r = await prisma.reviewRequest.findUniqueOrThrow({ where: { order_id: orderId } });
    expect(
      await prisma.reviewEmailEvent.count({ where: { request_id: r.id, kind: "delivered" } }),
    ).toBe(1);
  });

  it("records opens once and every click, and only for this store's real emails", async () => {
    const r = await prisma.reviewRequest.findUniqueOrThrow({ where: { order_id: orderId } });
    const open = htmlTrack(requestEmail.html, "o")!;
    const click = trackIn(requestEmail.text, "c")!;
    const event = (token: string, kind: string) =>
      sf("post", "/review-email-events").send({ token, kind });
    expect((await event(open, "open").expect(200)).body.data).toEqual({ path: null });
    await event(open, "open").expect(200);
    const c = (await event(click, "click").expect(200)).body.data;
    expect(c.path).toBe(`/reviews/write/${reviewTokenIn(requestEmail.text)}`);
    await event(click, "click").expect(200);
    const counts = await prisma.reviewEmailEvent.groupBy({
      by: ["kind"],
      where: { request_id: r.id },
      _count: true,
    });
    expect(Object.fromEntries(counts.map((x) => [x.kind, x._count]))).toEqual({
      delivered: 1,
      opened: 1,
      clicked: 2,
    });
    // Forged, malformed or another store's: nothing recorded, nowhere to go.
    const forged = `${click.slice(0, -2)}AA`;
    expect((await event(forged, "click").expect(200)).body.data).toEqual({ path: null });
    await event("not-a-token", "click").expect(422);
    await http()
      .post("/api/v1/storefront/review-email-events")
      .set("X-Store-Id", "00000000-0000-4000-8000-000000000001")
      .send({ token: click, kind: "click" })
      .expect(200)
      .expect(({ body }) => expect(body.data).toEqual({ path: null }));
  });

  it("counts opens, clicks and sales from review emails on the Dashboard", async () => {
    // The customer clicked, then ordered again: that order counts as a sale.
    const again = await place(["mug"]);
    const d = (await owner.get(`/reviews/dashboard?from=${days(-1)}&to=${days(9)}`).expect(200))
      .body.data;
    const order = await prisma.order.findUniqueOrThrow({ where: { id: again } });
    expect(d.emails).toMatchObject({ opened: 1, clicked: 1 });
    expect(d.emails.open_rate).toBeGreaterThan(0);
    // The first order came before the click, so only the new one counts.
    expect(d.emails.sales).toEqual({
      orders: 1,
      amount_minor: Number(order.total_minor),
      currency: "PKR",
    });
    expect(Number(order.total_minor)).toBeGreaterThan(0);
  });

  it("previews unsaved words with sample content, escaped", async () => {
    const p = (
      await owner
        .post("/reviews/emails/reward/preview", {
          heading: "Thanks <b>so</b> much",
          body: "Here is {discount} off, {first_name}.",
          blocks: { shop_button: false },
        })
        .expect(200)
    ).body.data;
    expect(p.subject).toBe(`A thank-you from Review Emails ${RUN}: 10% off your next order`);
    expect(p.html).toContain("Thanks &lt;b&gt;so&lt;/b&gt; much");
    expect(p.html).toContain("Here is 10% off, Ayesha.");
    expect(p.html).toContain("THANKS-SAMPLE");
    expect(p.html).not.toContain("Shop now");
    await owner.post("/reviews/emails/nope/preview", {}).expect(404);
    await owner.post("/reviews/emails/reward/preview", { body: "" }).expect(422);
  });

  it("sends a test to the signed-in staff member", async () => {
    sent.length = 0;
    const r = (
      await owner.post("/reviews/emails/new_review/test", { subject: "New: {product}" }).expect(200)
    ).body.data;
    expect(r.to).toBe("other@cartforge.test");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.subject).toMatch(/^\[Test\] New: /);
    expect(sent[0]!.html).toContain("Publish");
  });

  it("emails the reviewer when the store first replies publicly, not on edits", async () => {
    const review = (
      await owner
        .post("/reviews", {
          product_id: products.vase!.id,
          rating: 5,
          body: "Gorgeous colour.",
          author_name: "Hina Malik",
          author_email: `hina-${RUN}@example.com`,
        })
        .expect(201)
    ).body.data;
    sent.length = 0;
    await owner.patch(`/reviews/${review.id}`, { reply: "Thank you, Hina!" }).expect(200);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: `hina-${RUN}@example.com`,
      subject: `Review Emails ${RUN} replied to your review`,
    });
    expect(sent[0]!.text).toContain("Hi Hina, thank you for reviewing Vase.");
    expect(sent[0]!.text).toContain("Thank you, Hina!");
    expect(sent[0]!.text).toContain("Your review: “Gorgeous colour.”");
    expect(sent[0]!.text).toContain(
      `https://shop.example.test/products/${products.vase!.handle}#reviews`,
    );
    await owner.patch(`/reviews/${review.id}`, { reply: "Thank you so much, Hina!" }).expect(200);
    expect(sent).toHaveLength(1);
  });

  it("tells the store about each new shopper review, to the chosen addresses", async () => {
    await settings({
      storefront_form: "anyone",
      notify_emails: [`owner-${RUN}@example.com`, `team-${RUN}@example.com`],
    });
    sent.length = 0;
    await sf("post", `/products/${products.other!.handle}/reviews`)
      .set("X-Shopper-IP", "10.9.0.1")
      .field("rating", "2")
      .field("author_name", "Bilal A.")
      .field("author_email", `bilal-${RUN}@example.com`)
      .field("title", "Too small")
      .field("body", "Smaller than it looks.")
      .field("elapsed_ms", "9000")
      .expect(201);
    expect(sent.map((e) => e.to).sort()).toEqual(
      [`owner-${RUN}@example.com`, `team-${RUN}@example.com`].sort(),
    );
    const alert = sent[0]!;
    expect(alert.subject).toBe("New 2-star review of Other");
    expect(alert.text).toContain("Bilal A. gave Other 2 stars.");
    expect(alert.text).toContain("Waiting for your approval.");
    expect(alert.text).toMatch(
      /Publish: http\S+\/admin\/apps\/reviews\/reviews\?review=[\w-]+&publish=1/,
    );

    await settings({ new_review_digest: false });
    sent.length = 0;
    await sf("post", `/products/${products.other!.handle}/reviews`)
      .set("X-Shopper-IP", "10.9.0.2")
      .field("rating", "5")
      .field("author_name", "Zara")
      .field("author_email", `zara-${RUN}@example.com`)
      .field("elapsed_ms", "9000")
      .expect(201);
    expect(sent).toHaveLength(0);
  });

  it("sends the weekly summary once a week", async () => {
    const notifications = app.get(ReviewNotificationsService);
    sent.length = 0;
    expect(await notifications.weekly(new Date(), storeId)).toBe(2);
    expect(sent[0]!.subject).toBe(`Your reviews this week at Review Emails ${RUN}`);
    expect(sent[0]!.text).toMatch(/New reviews: \d+/);
    expect(sent[0]!.text).toMatch(/waiting for your approval/);
    expect(await notifications.weekly(new Date(), storeId)).toBe(0);
    // Next week it goes again (the request above went out "8 days from now"); turned off, never.
    expect(await notifications.weekly(new Date(Date.now() + 9 * DAY), storeId)).toBe(2);
    await settings({ weekly_summary: false });
    expect(await notifications.weekly(new Date(Date.now() + 16 * DAY), storeId)).toBe(0);
    expect((await store()).id).toBe(storeId);
  });
});
