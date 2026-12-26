import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { reviewEmailBrand } from "../src/reviews/review-brand";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const DAY = 86_400_000;
const day = (offset: number) => new Date(Date.now() + offset * DAY).toISOString().slice(0, 10);

/**
 * Reviews app, step 8 (docs/APPS.md §6): the Dashboard's counts for a period, the
 * getting-started checklist, and Branding reaching the storefront and the emails.
 */
describe("reviews dashboard and branding", () => {
  let app: INestApplication;
  let edition: string | undefined;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let lamp = "";
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const http = () => request(app.getHttpServer());
  const dashboard = async (query = "") =>
    (await owner.get(`/reviews/dashboard${query}`).expect(200)).body.data;
  const stepState = (d: { setup: { steps: { key: string; state: string }[] } }, key: string) =>
    d.setup.steps.find((s) => s.key === key)?.state;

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
        .send({ store_name: `Dashboard Store ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    lamp = (
      await owner.post("/products", { title: `Dash Lamp ${RUN}`, price_minor: 1000 }).expect(201)
    ).body.data.id;
    await owner.post("/apps/reviews/install").expect(201);
  });

  afterAll(async () => {
    if (edition === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = edition;
    await prisma.$disconnect();
    await app.close();
  });

  it("counts requests and reviews in the period, and leaves imports out", async () => {
    const empty = await dashboard();
    expect(empty.requests).toEqual({
      sent: 0,
      reminders: 0,
      completed: 0,
      response_rate: null,
      scheduled: 0,
    });
    expect(empty.reviews.collected).toBe(0);

    const now = new Date();
    const old = new Date(Date.now() - 60 * DAY);
    const req = (data: object) =>
      prisma.reviewRequest.create({
        data: {
          store_id: storeId,
          order_id: randomUUID(),
          email: "a@example.test",
          trigger: "delivered",
          due_at: now,
          ...data,
        },
      });
    await req({ status: "sent", sent_at: now, reminder_sent_at: now });
    await req({ status: "completed", sent_at: now, completed_at: now });
    await req({ status: "sent", sent_at: old });
    await req({ status: "scheduled" });

    await owner
      .post("/reviews", { product_id: lamp, rating: 5, author_name: "Ayesha K." })
      .expect(201);
    await owner
      .post("/reviews", { product_id: lamp, rating: 2, author_name: "Bilal R." })
      .expect(201);
    await prisma.review.create({
      data: {
        store_id: storeId,
        product_id: lamp,
        rating: 4,
        author_name: "Imported",
        source: "import",
        status: "published",
      },
    });

    const d = await dashboard();
    expect(d.requests).toEqual({
      sent: 2,
      reminders: 1,
      completed: 1,
      response_rate: 0.5,
      scheduled: 1,
    });
    expect(d.reviews).toEqual({ collected: 2, with_media: 0, text_only: 2, verified: 0 });
    expect(d.stats.published).toBeGreaterThanOrEqual(1);

    // At a glance: the same totals, a value per day of the period, and the week.
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    expect(d.metrics.requests_sent.value).toBe(2);
    expect(d.metrics.requests_sent.daily).toHaveLength(30);
    expect(sum(d.metrics.requests_sent.daily)).toBe(2);
    expect(d.metrics.collected.value).toBe(2);
    expect(d.metrics.with_media.value).toBe(0);
    expect(d.metrics.response_rate.value).toBe(50);
    expect(d.metrics.sales_minor.value).toBe(0);
    expect(d.week).toHaveLength(7);

    // 90 days back takes in the older request too.
    const wide = await dashboard(`?from=${day(-89)}&to=${day(0)}`);
    expect(wide.requests.sent).toBe(3);
    // A period before any of it.
    const before = await dashboard(`?from=${day(-200)}&to=${day(-100)}`);
    expect(before.requests.sent).toBe(0);
    expect(before.reviews.collected).toBe(0);
  });

  it("checks the period", async () => {
    await owner.get(`/reviews/dashboard?from=${day(0)}&to=${day(-5)}`).expect(422);
    await owner.get(`/reviews/dashboard?from=${day(-400)}&to=${day(0)}`).expect(422);
    await owner.get("/reviews/dashboard?from=yesterday").expect(422);
  });

  it("ticks checklist steps from the store's data and the merchant's choices", async () => {
    const d = await dashboard();
    expect(d.setup.hidden).toBe(false);
    expect(d.setup.steps.map((s: { key: string }) => s.key)).toEqual([
      "branding",
      "requests",
      "product_page",
      "photo_discount",
      "import",
    ]);
    expect(stepState(d, "branding")).toBe("todo");
    // Install put the reviews section in the live theme; an import was made above.
    const live = await prisma.theme.findFirst({ where: { store_id: storeId, role: "live" } });
    expect(stepState(d, "product_page")).toBe(live ? "done" : "todo");
    expect(stepState(d, "import")).toBe("done");

    await owner.patch("/apps/reviews/settings", { setup_skipped: ["photo_discount"] }).expect(200);
    await owner.patch("/apps/reviews/settings", { setup_done: ["requests"] }).expect(200);
    await owner.patch("/apps/reviews/settings", { star_color: "#E11D48" }).expect(200);
    const after = await dashboard();
    expect(stepState(after, "branding")).toBe("done");
    expect(stepState(after, "requests")).toBe("done");
    expect(stepState(after, "photo_discount")).toBe("skipped");

    await owner.patch("/apps/reviews/settings", { setup_hidden: true }).expect(200);
    expect((await dashboard()).setup.hidden).toBe(true);
  });

  it("validates branding and sends it to the storefront", async () => {
    await owner.patch("/apps/reviews/settings", { star_color: "red" }).expect(422);
    await owner.patch("/apps/reviews/settings", { widget_font: "comic" }).expect(422);
    await owner
      .patch("/apps/reviews/settings", { star_color: "#e11d48", widget_font: "heading" })
      .expect(200);
    const store = (
      await http().get("/api/v1/storefront/store").set("X-Store-Id", storeId).expect(200)
    ).body.data;
    expect(store.review_style).toEqual({
      star_color: "#e11d48",
      font: "heading",
      star_icon: "star",
      date_format: "date",
      name_format: "full",
      page: null,
    });

    // Back to "Use theme".
    await owner.patch("/apps/reviews/settings", { star_color: null }).expect(200);
    const again = (
      await http().get("/api/v1/storefront/store").set("X-Store-Id", storeId).expect(200)
    ).body.data;
    expect(again.review_style.star_color).toBeNull();
  });

  it("uses the email button colour over the theme's, with readable text", () => {
    const theme = { kind: "store" as const, name: "Shop", color: "#111111", colorText: "#ffffff" };
    expect(reviewEmailBrand(theme, { brand_color: null })).toBe(theme);
    expect(reviewEmailBrand(theme, { brand_color: "#fde047" })).toMatchObject({
      color: "#fde047",
      colorText: "#111111",
    });
    expect(reviewEmailBrand(theme, { brand_color: "#1e3a8a" }).colorText).toBe("#ffffff");
  });
});
