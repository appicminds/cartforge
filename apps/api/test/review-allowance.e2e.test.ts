import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { reviewRequestAllowance } from "@cartforge/types";
import { Mailer, type Email } from "../src/mail/mailer";
import { ReviewRequestsService } from "../src/reviews/review-requests.service";
import { allowanceMonth, allowanceResetsAt } from "../src/reviews/review-allowance";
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
 * Reviews app, step 9 (docs/APPS.md §6.3): the monthly review-request allowance from the
 * store's plan, requests held until next month or an upgrade, and Send now / Cancel on
 * the order page.
 */
describe("review request allowance", () => {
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
  /**
   * The cron runs below happen 8 days ahead, which can be next month: fill and read the
   * allowance of that month, not today's, so the test passes on any day.
   */
  const AHEAD = () => new Date(Date.now() + 8 * DAY);
  const usageAhead = () => requests.usage(storeId, AHEAD());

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
      .set("Idempotency-Key", `ra-${RUN}-${Math.random()}`)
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
        .send({ store_name: `Review Allowance ${RUN}`, currency: "PKR" })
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
      const handle = `ra-${k}-${RUN}`;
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

  /** Fills the allowance of `at`'s month (8 days ahead) with sent requests, leaving `left` free. */
  const fill = async (left: number, at = AHEAD()) => {
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    const month = allowanceMonth(at, store.timezone);
    const used = await prisma.reviewRequest.count({
      where: { store_id: storeId, counted_month: month },
    });
    const n = reviewRequestAllowance(store.plan) - left - used;
    if (n <= 0) return;
    await prisma.reviewRequest.createMany({
      data: Array.from({ length: n }, () => ({
        store_id: storeId,
        order_id: crypto.randomUUID(),
        email: "filler@example.test",
        status: "sent" as const,
        trigger: "shipped",
        due_at: new Date(),
        sent_at: new Date(),
        counted_month: month,
      })),
    });
  };
  const setPlan = (plan: string) => prisma.store.update({ where: { id: storeId }, data: { plan } });

  it("starts at 0 of the plan's allowance", async () => {
    await owner.post("/apps/reviews/install").expect(201);
    const u = (await owner.get("/reviews/usage").expect(200)).body.data;
    expect(u).toMatchObject({ plan: "trial", limit: 10, used: 0, waiting: 0, level: "ok" });
    expect(u.month).toMatch(/^\d{4}-\d{2}$/);
    expect(Date.parse(u.resets_at)).toBeGreaterThan(Date.now());
  });

  let held = "";
  it("holds requests as waiting once the month's allowance is used", async () => {
    await fill(1);
    expect((await usageAhead()).level).toBe("near");
    const first = await place(["lamp"]);
    await ship(first);
    held = await place(["mug"]);
    await ship(held);
    sent.length = 0;
    expect(await run(8)).toMatchObject({ sent: 1, waiting: 1 });
    expect(sent).toHaveLength(1);
    expect(await requestOf(first)).toMatchObject({ status: "sent" });
    expect(await requestOf(held)).toMatchObject({ status: "waiting", sent_at: null });
    expect(await run(8)).toMatchObject({ sent: 0 });
    expect(await usageAhead()).toMatchObject({ used: 10, limit: 10, waiting: 1, level: "reached" });
  });

  it("sends held requests as soon as the store upgrades", async () => {
    await setPlan("growth");
    sent.length = 0;
    expect(await run(8)).toMatchObject({ sent: 1, waiting: 0 });
    expect(sent[0]!.text).toContain("Mug");
    const r = await requestOf(held);
    expect(r.status).toBe("sent");
    expect(r.expires_at!.getTime()).toBeGreaterThan(Date.now() + 80 * DAY);
    expect(await usageAhead()).toMatchObject({
      plan: "growth",
      limit: 500,
      used: 11,
      level: "ok",
    });
    await setPlan("trial");
  });

  it("sends held requests when the allowance resets next month", async () => {
    const id = await place(["vase"]);
    await ship(id);
    await run(8);
    expect(await requestOf(id)).toMatchObject({ status: "waiting" });
    const store = await prisma.store.findUniqueOrThrow({ where: { id: storeId } });
    const reset = allowanceResetsAt(new Date(Date.now() + 8 * DAY), store.timezone);
    sent.length = 0;
    const out = await requests.run(new Date(reset.getTime() + 60_000), storeId);
    expect(out).toMatchObject({ sent: 1, waiting: 0 });
    const r = await requestOf(id);
    expect(r.counted_month).toBe(
      allowanceMonth(new Date(reset.getTime() + 60_000), store.timezone),
    );
  });

  let manualId = "";
  it("Send now from the order page asks about the products chosen", async () => {
    await setPlan("growth");
    const id = await place(["lamp", "mug", "vase"]);
    const card = (await owner.get(`/reviews/requests/order/${id}`).expect(200)).body.data;
    expect(card).toMatchObject({ request: null, blocked: null });
    expect(card.products.map((p: { title: string }) => p.title)).toEqual(["Lamp", "Mug", "Vase"]);
    expect(card.usage.limit).toBe(500);

    await owner
      .post("/reviews/requests", { order_id: id, product_ids: [products.other!.id] })
      .expect(422);
    sent.length = 0;
    const after = (
      await owner
        .post("/reviews/requests", {
          order_id: id,
          product_ids: [products.lamp!.id, products.vase!.id],
        })
        .expect(200)
    ).body.data;
    expect(after.request).toMatchObject({ status: "sent", manual: true });
    expect(after.blocked).toBe("already_sent");
    expect(sent).toHaveLength(1);
    expect(sent[0]!.text).toContain("Lamp");
    expect(sent[0]!.text).toContain("Vase");
    expect(sent[0]!.text).not.toContain("Mug");
    expect((await requestOf(id)).counted_month).not.toBeNull();
    await owner.post("/reviews/requests", { order_id: id }).expect(409);

    // Shipping later doesn't create a second request or move this one.
    await ship(id);
    await run(1);
    expect(await prisma.reviewRequest.count({ where: { order_id: id } })).toBe(1);
    expect(sent).toHaveLength(1);
    manualId = (await requestOf(id)).id;
  });

  it("Send now at the limit waits for next month", async () => {
    await setPlan("trial");
    // Send now runs today.
    await fill(0, new Date());
    const id = await place(["mug"]);
    sent.length = 0;
    const card = (await owner.post("/reviews/requests", { order_id: id }).expect(200)).body.data;
    expect(card.request).toMatchObject({ status: "waiting", manual: true });
    expect(sent).toHaveLength(0);
  });

  it("Cancel stops a request, or the reminder of a sent one", async () => {
    const id = await place(["lamp"]);
    await ship(id);
    await run(0);
    const r = await requestOf(id);
    const card = (await owner.post(`/reviews/requests/${r.id}/cancel`).expect(200)).body.data;
    expect(card.request).toMatchObject({ status: "skipped", skip_reason: "canceled" });
    await owner.post(`/reviews/requests/${r.id}/cancel`).expect(409);

    // A sent request with its reminder still to come: Cancel drops the reminder only.
    const c2 = (await owner.post(`/reviews/requests/${manualId}/cancel`).expect(200)).body.data;
    expect(c2.request).toMatchObject({ status: "sent", reminder_due_at: null });
    await owner.post(`/reviews/requests/${manualId}/cancel`).expect(409);

    await setPlan("growth");
    sent.length = 0;
    await run(30);
    expect(await requestOf(id)).toMatchObject({ status: "skipped" });
    expect(
      (await prisma.reviewRequest.findUniqueOrThrow({ where: { id: manualId } })).reminder_sent_at,
    ).toBeNull();
  });

  it("asks past customers once, within the allowance", async () => {
    // An order shipped before the store asked: forget its request, as if shipped before install.
    const id = await place(["vase"]);
    await ship(id);
    await run(0);
    await prisma.reviewRequest.delete({ where: { order_id: id } });
    const r = (await owner.post("/reviews/requests/past-orders", { days: 30 }).expect(200)).body
      .data;
    expect(r.scheduled).toBe(1);
    expect(await requestOf(id)).toMatchObject({ status: "scheduled", trigger: "past_order" });
    const app = (await owner.get("/apps/reviews").expect(200)).body.data;
    expect(app.settings.past_orders_asked_at).toEqual(expect.any(String));
    await owner.post("/reviews/requests/past-orders", { days: 30 }).expect(409);
    await owner.post("/reviews/requests/past-orders", { days: 45 }).expect(422);
    sent.length = 0;
    await run(0);
    expect(await requestOf(id)).toMatchObject({ status: "sent" });
  });

  it("is staff-only and needs the app", async () => {
    await http()
      .get("/api/v1/reviews/usage")
      .set("X-Store-Id", storeId)
      .expect((res) => expect([401, 403]).toContain(res.status));
    await owner.get(`/reviews/requests/order/not-a-uuid`).expect(404);
    await owner.delete("/apps/reviews").expect(200);
    await owner
      .get("/reviews/usage")
      .expect((res) => expect(res.status).toBeGreaterThanOrEqual(400));
  });
});
