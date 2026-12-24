import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { Mailer, type Email } from "../src/mail/mailer";
import { ReviewRequestsService } from "../src/reviews/review-requests.service";
import { api, createTestApp, login, RUN } from "./app";
import { reviewTokenIn } from "./review-link";
import { TEST_ENV } from "./test-env";

const DAY = 86_400_000;

type Q = { id: string; kind: string; question: string; labels: string[]; required: boolean };

/**
 * Reviews app, step 12 (docs/APPS.md §6.11): extra questions on the review form, their
 * answers on each review, and "% recommend" and scale averages on the product page.
 */
describe("review attributes", () => {
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let shippingId = "";
  let edition: string | undefined;
  const sent: Email[] = [];
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const products: Record<string, { id: string; variant_id: string; handle: string }> = {};
  const q: Record<string, string> = {};
  const http = () => request(app.getHttpServer());
  const sf = (m: "get" | "post", path: string) =>
    http()[m](`/api/v1/storefront${path}`).set("X-Store-Id", storeId);
  const write = (key: string, n: number, fields: Record<string, string> = {}) => {
    let r = sf("post", `/products/${products[key]!.handle}/reviews`).set(
      "X-Shopper-IP",
      `10.12.0.${n}`,
    );
    const all = {
      rating: "5",
      author_name: `Shopper ${n}`,
      author_email: `attr-${n}-${RUN}@example.com`,
      body: "Lovely.",
      elapsed_ms: "9000",
      ...fields,
    };
    for (const [k, v] of Object.entries(all)) r = r.field(k, v);
    return r;
  };

  const place = async (key: string, email: string) => {
    const cart = (await sf("post", "/cart").expect(201)).body.data.token as string;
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
          first_name: "Iqra",
          last_name: "Ali",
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
        .set("Idempotency-Key", `ra-${RUN}-${Math.random()}`)
        .send({})
        .expect(201)
    ).body.data.order_id as string;
  };

  beforeAll(async () => {
    edition = process.env.CARTFORGE_EDITION;
    process.env.CARTFORGE_EDITION = "saas";
    app = await createTestApp([
      {
        provide: Mailer,
        useValue: { enabled: true, send: async (e: Email) => (sent.push(e), true) },
      },
    ]);
    const merchant = await login(app, "other@cartforge.test");
    storeId = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Attributes ${RUN}`, currency: "PKR" })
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
    for (const k of ["shirt", "mug"]) {
      const p = (
        await owner
          .post("/products", {
            title: k[0]!.toUpperCase() + k.slice(1),
            handle: `ra-${k}-${RUN}`,
            price_minor: 5000,
            status: "active",
            inventory_quantity: 50,
          })
          .expect(201)
      ).body.data;
      products[k] = { id: p.id, variant_id: p.variants[0].id, handle: p.handle };
    }
    await owner.post("/apps/reviews/install").expect(201);
    await owner
      .patch("/apps/reviews/settings", { storefront_form: "anyone", auto_publish_min_rating: 1 })
      .expect(200);
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  it("adds, checks, changes, orders and deletes the store's questions", async () => {
    expect((await owner.get("/reviews/attributes").expect(200)).body.data).toEqual([]);
    const add = (body: object, status = 201) =>
      owner.post("/reviews/attributes", body).expect(status);

    let list = (
      await add({ kind: "recommend", question: "Would you recommend this product?", labels: ["x"] })
    ).body.data;
    q.recommend = list[0].id;
    expect(list[0]).toMatchObject({
      kind: "recommend",
      labels: [],
      required: false,
      enabled: true,
      products: [],
      answer_count: 0,
    });
    // One yes-or-no per store.
    expect((await add({ kind: "recommend", question: "Again?" }, 409)).body.error.message).toBe(
      "You already ask whether they'd recommend it.",
    );
    // A scale names all five points; a choice has two or more different options.
    await add({ kind: "scale", question: "Fit?", labels: ["Small", "Big"] }, 422);
    await add({ kind: "choice", question: "Colour?", labels: ["Red", "red"] }, 422);
    await add({ kind: "choice", question: "Colour?", labels: ["Red"] }, 422);
    await add({ kind: "choice", question: "Who?", product_ids: [crypto.randomUUID()] }, 422);

    list = (
      await add({
        kind: "scale",
        question: "How does it fit?",
        labels: ["Runs small", "A little small", "True to size", "A little big", "Runs big"],
        required: true,
        product_ids: [products.shirt!.id],
      })
    ).body.data;
    q.fit = list[1].id;
    expect(list[1].products).toEqual([{ id: products.shirt!.id, title: "Shirt" }]);
    list = (
      await add({
        kind: "choice",
        question: "Who is it for?",
        labels: ["Me", "A gift"],
      })
    ).body.data;
    q.who = list[2].id;

    // A scale's labels still need five; the kind can't change.
    await owner.patch(`/reviews/attributes/${q.fit}`, { labels: ["One"] }).expect(422);
    await owner.patch(`/reviews/attributes/${q.fit}`, { kind: "choice" }).expect(422);
    await owner.patch(`/reviews/attributes/${crypto.randomUUID()}`, { required: true }).expect(404);
    await owner.patch("/reviews/attributes/nope", { required: true }).expect(404);

    // Order: every question once.
    await owner.post("/reviews/attributes/order", { ids: [q.who] }).expect(422);
    list = (
      await owner
        .post("/reviews/attributes/order", { ids: [q.fit, q.recommend, q.who] })
        .expect(200)
    ).body.data;
    expect(list.map((x: { id: string }) => x.id)).toEqual([q.fit, q.recommend, q.who]);

    const audit = await prisma.auditLog.findMany({
      where: { store_id: storeId, action: { startsWith: "reviews.question_" } },
    });
    expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(["reviews.question_added"]));

    // A throwaway one, deleted.
    const temp = (await add({ kind: "choice", question: "Temp?", labels: ["A", "B"] })).body.data;
    list = (await owner.delete(`/reviews/attributes/${temp[3].id}`).expect(200)).body.data;
    expect(list).toHaveLength(3);
  });

  it("asks each product its questions and keeps the answers", async () => {
    const shirt = (await sf("get", `/products/${products.shirt!.handle}/reviews`).expect(200)).body;
    expect(shirt.questions.map((x: Q) => x.question)).toEqual([
      "How does it fit?",
      "Would you recommend this product?",
      "Who is it for?",
    ]);
    expect(shirt.questions[0]).toMatchObject({ kind: "scale", required: true });
    const mug = (await sf("get", `/products/${products.mug!.handle}/reviews`).expect(200)).body;
    expect(mug.questions.map((x: Q) => x.id)).toEqual([q.recommend, q.who]);

    // Required, and only real answers.
    const missing = await write("shirt", 1).expect(422);
    expect(missing.body.error.fields).toEqual([
      expect.objectContaining({ path: `answers.${q.fit}`, message: "Please answer this question" }),
    ]);
    const bad = await write("shirt", 1, {
      answers: JSON.stringify({ [q.fit!]: "7", [q.recommend!]: "maybe", [q.who!]: "Neighbour" }),
    }).expect(422);
    expect(bad.body.error.fields.map((d: { path: string }) => d.path).sort()).toEqual(
      [`answers.${q.fit}`, `answers.${q.recommend}`, `answers.${q.who}`].sort(),
    );
    await write("shirt", 1, { answers: "not json" }).expect(422);

    await write("shirt", 1, {
      answers: JSON.stringify({ [q.fit!]: "3", [q.recommend!]: "yes", [q.who!]: "A gift" }),
    }).expect(201);
    await write("shirt", 2, {
      rating: "4",
      answers: JSON.stringify({ [q.fit!]: "4", [q.recommend!]: "yes" }),
    }).expect(201);
    await write("shirt", 3, {
      rating: "2",
      answers: JSON.stringify({ [q.fit!]: "1", [q.recommend!]: "no" }),
    }).expect(201);
    // The mug isn't asked about fit: that answer is ignored.
    await write("mug", 4, { answers: JSON.stringify({ [q.fit!]: "5" }) }).expect(201);
    expect(
      await prisma.reviewAttributeValue.count({
        where: { store_id: storeId, attribute_id: q.fit },
      }),
    ).toBe(3);

    const page = (await sf("get", `/products/${products.shirt!.handle}/reviews`).expect(200)).body;
    expect(page.summary.attributes).toEqual([
      {
        question_id: q.fit,
        kind: "scale",
        question: "How does it fit?",
        count: 3,
        value: 2.7,
        labels: ["Runs small", "A little small", "True to size", "A little big", "Runs big"],
      },
      {
        question_id: q.recommend,
        kind: "recommend",
        question: "Would you recommend this product?",
        count: 3,
        value: 67,
        labels: [],
      },
    ]);
    const first = page.data.find((r: { author_name: string }) => r.author_name === "Shopper 1");
    expect(first.answers).toEqual([
      expect.objectContaining({ question_id: q.fit, value: 3, text: "True to size" }),
      expect.objectContaining({ question_id: q.recommend, value: 1, text: "Yes" }),
      expect.objectContaining({ question_id: q.who, kind: "choice", value: null, text: "A gift" }),
    ]);

    // Staff see the answers too, and how many reviews answered each question.
    const staff = (await owner.get(`/reviews?status=all&q=Shopper 1`).expect(200)).body.data;
    expect(staff[0].answers).toHaveLength(3);
    const list = (await owner.get("/reviews/attributes").expect(200)).body.data;
    expect(list.find((x: { id: string }) => x.id === q.fit).answer_count).toBe(3);

    // Changing a choice's options leaves earlier answers as they were.
    await owner
      .patch(`/reviews/attributes/${q.who}`, { labels: ["Myself", "Someone else"] })
      .expect(200);
    const after = (await sf("get", `/products/${products.shirt!.handle}/reviews`).expect(200)).body;
    expect(
      after.data
        .find((r: { author_name: string }) => r.author_name === "Shopper 1")
        .answers.find((a: { question_id: string }) => a.question_id === q.who).text,
    ).toBe("A gift");

    // Turned off: not asked, not shown, not in the summary (kept for when it's back on).
    await owner.patch(`/reviews/attributes/${q.recommend}`, { enabled: false }).expect(200);
    const off = (await sf("get", `/products/${products.shirt!.handle}/reviews`).expect(200)).body;
    expect(off.questions.map((x: Q) => x.id)).not.toContain(q.recommend);
    expect(off.summary.attributes.map((a: { question_id: string }) => a.question_id)).toEqual([
      q.fit,
    ]);
    expect(off.data[0].answers.map((a: { question_id: string }) => a.question_id)).not.toContain(
      q.recommend,
    );
    await owner.patch(`/reviews/attributes/${q.recommend}`, { enabled: true }).expect(200);

    // Store-wide lists have no per-product summary.
    expect((await sf("get", "/reviews").expect(200)).body.summary.attributes).toEqual([]);
  });

  it("asks through the review link too, and keeps answers when the review is rewritten", async () => {
    const email = `attr-link-${RUN}@example.com`;
    const orderId = await place("shirt", email);
    await owner.post(`/orders/${orderId}/fulfillments`, { notify_customer: false }).expect(201);
    const requests = app.get(ReviewRequestsService);
    sent.length = 0;
    await requests.run(new Date(), storeId);
    await requests.run(new Date(Date.now() + 8 * DAY), storeId);
    const token = reviewTokenIn(sent.find((e) => e.to === email)!.text)!;

    const view = (await sf("get", `/review-requests/${token}`).expect(200)).body.data;
    expect(view.products[0].questions.map((x: Q) => x.id)).toEqual([q.fit, q.recommend, q.who]);
    const post = (answers: object) =>
      sf("post", `/review-requests/${token}/reviews`)
        .field("product_id", products.shirt!.id)
        .field("rating", "5")
        .field("author_name", "Iqra")
        .field("answers", JSON.stringify(answers));
    await post({ [q.recommend!]: "yes" }).expect(422);
    const own = (await post({ [q.fit!]: "5", [q.recommend!]: "yes" }).expect(200)).body.data.review;
    expect(own.answers).toEqual({ [q.fit!]: "5", [q.recommend!]: "yes" });

    const again = (await post({ [q.fit!]: "4", [q.who!]: "Myself" }).expect(200)).body.data.review;
    expect(again.answers).toEqual({ [q.fit!]: "4", [q.who!]: "Myself" });
    const reread = (await sf("get", `/review-requests/${token}`).expect(200)).body.data;
    expect(reread.products[0].review.answers).toEqual({ [q.fit!]: "4", [q.who!]: "Myself" });

    // Deleting a question takes its answers off every review.
    await owner.delete(`/reviews/attributes/${q.who}`).expect(200);
    expect(
      await prisma.reviewAttributeValue.count({
        where: { store_id: storeId, attribute_id: q.who },
      }),
    ).toBe(0);
  });

  it("stops at ten questions", async () => {
    const have = (await owner.get("/reviews/attributes").expect(200)).body.data.length as number;
    for (let i = have; i < 10; i++)
      await owner
        .post("/reviews/attributes", { kind: "choice", question: `Q${i}?`, labels: ["A", "B"] })
        .expect(201);
    const full = await owner
      .post("/reviews/attributes", { kind: "choice", question: "Eleven?", labels: ["A", "B"] })
      .expect(409);
    expect(full.body.error.message).toMatch(/up to 10/);
  });
});
