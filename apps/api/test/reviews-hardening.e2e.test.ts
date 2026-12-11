import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { MediaService } from "../src/media/media.service";
import { ReviewRequestsService } from "../src/reviews/review-requests.service";
import { api, createTestApp, login, RUN } from "./app";
import { uniqueImage } from "./fixtures";
import { TEST_ENV } from "./test-env";

/**
 * Reviews app, step 7 (docs/APPS.md §3.6): what shoppers' browsers can see never
 * carries reviewers' emails, IP hashes, order or customer ids (the write-a-review
 * page is checked in review-requests.e2e); double submits make one review.
 */
describe("reviews hardening", () => {
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  let merchant: Awaited<ReturnType<typeof login>>;
  let storeId = "";
  let saved: string | undefined;
  let product = { id: "", handle: "" };
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const http = () => request(app.getHttpServer());
  const sf = (m: "get" | "post", path: string) =>
    http()[m](`/api/v1/storefront${path}`).set("X-Store-Id", storeId);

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
        .send({ store_name: `Review Hardening ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, merchant, storeId);
    const p = (
      await owner
        .post("/products", {
          title: "Clay Planter",
          handle: `rh-planter-${RUN}`,
          price_minor: 3000,
          status: "active",
          inventory_quantity: 5,
        })
        .expect(201)
    ).body.data;
    product = { id: p.id, handle: p.handle };
    await owner.post("/apps/reviews/install").expect(201);
    await owner.patch("/apps/reviews/settings", { storefront_form: "anyone" }).expect(200);
  });

  afterAll(async () => {
    if (saved === undefined) delete process.env.CARTFORGE_EDITION;
    else process.env.CARTFORGE_EDITION = saved;
    await prisma.$disconnect();
    await app.close();
  });

  it("a double submit makes one review", async () => {
    const send = () =>
      sf("post", `/products/${product.handle}/reviews`)
        .set("X-Shopper-IP", "10.9.0.1")
        .field("rating", "5")
        .field("author_name", "Nida")
        .field("author_email", `nida-${RUN}@example.com`)
        .field("body", "Thick clay, drains well.")
        .field("elapsed_ms", "8000");
    const codes = (await Promise.all([send(), send(), send()])).map((r) => r.status).sort();
    expect(codes).toEqual([201, 409, 409]);
    expect(
      await prisma.review.count({
        where: { store_id: storeId, author_email: `nida-${RUN}@example.com` },
      }),
    ).toBe(1);
  });

  it("public answers carry no private details", async () => {
    const review = await prisma.review.findFirstOrThrow({ where: { store_id: storeId } });
    await prisma.review.update({
      where: { id: review.id },
      data: { featured: true, author_country: "PK" },
    });

    const answers = [
      (await sf("get", `/products/${product.handle}/reviews`).expect(200)).text,
      (await sf("get", "/reviews/featured").expect(200)).text,
      (await sf("get", `/products/${product.handle}`).expect(200)).text,
      (await sf("get", `/products?q=Clay`).expect(200)).text,
    ];
    const ip = review.submitted_ip_hash!;
    expect(ip).toHaveLength(64);
    for (const text of answers) {
      expect(text).not.toContain(`nida-${RUN}@example.com`);
      expect(text).not.toContain(ip);
      expect(text).not.toMatch(/"(author_email|submitted_ip_hash|customer_id|order_id)"/);
    }
    expect(answers[0]).toContain("Thick clay, drains well.");
    expect(answers[1]).toContain("Thick clay, drains well.");
  });

  it("the same file imported twice at once adds each review once", async () => {
    const csv =
      "product_handle,rating,body,author_name,submitted_at\n" +
      Array.from(
        { length: 12 },
        (_, i) =>
          `${product.handle},4,Import ${i},Buyer ${i},2024-01-${String(i + 1).padStart(2, "0")}`,
      ).join("\n");
    const preview = async () =>
      (
        await http()
          .post("/api/v1/imports/reviews/preview")
          .set("Cookie", merchant.cookies)
          .set("X-Store-Id", storeId)
          .set("X-CSRF-Token", merchant.csrf)
          .attach("file", Buffer.from(csv), "r.csv")
          .expect(201)
      ).body.data.id as string;
    const run = async (id: string) => {
      let job = (await owner.post(`/imports/${id}/start`, { update_existing: false }).expect(200))
        .body.data;
      for (let i = 0; job.status === "running" && i < 50; i++)
        job = (await owner.post(`/imports/${id}/step`).expect(200)).body.data;
      return job;
    };
    const [a, b] = await Promise.all([preview(), preview()]);
    const jobs = await Promise.all([run(a), run(b)]);
    expect(jobs[0].created + jobs[1].created).toBe(12);
    expect(jobs[0].skipped + jobs[1].skipped).toBe(12);
    expect(
      await prisma.review.count({ where: { store_id: storeId, body: { startsWith: "Import " } } }),
    ).toBe(12);
  });

  it("removes review photos nothing uses any more, a day later", async () => {
    const post = async (name: string) =>
      sf("post", `/products/${product.handle}/reviews`)
        .set("X-Shopper-IP", `10.9.1.${name.length}`)
        .field("rating", "5")
        .field("author_name", name)
        .field("author_email", `${name.toLowerCase()}-${RUN}@example.com`)
        .field("elapsed_ms", "8000")
        .attach("photos", await uniqueImage(), "p.png")
        .expect(201);
    await post("Keep");
    await post("Gone");
    const photoOf = async (name: string) =>
      (
        await prisma.review.findFirstOrThrow({
          where: { store_id: storeId, author_name: name },
          include: { media: true },
        })
      ).media[0]!.media_asset_id;
    const kept = await photoOf("Keep");
    const gone = await photoOf("Gone");
    const goneReview = await prisma.review.findFirstOrThrow({
      where: { store_id: storeId, author_name: "Gone" },
    });
    await owner.delete(`/reviews/${goneReview.id}`).expect(204);

    // Not on the same day: a review being written keeps its photos.
    const run = () => app.get(ReviewRequestsService).run(new Date(), storeId);
    await run();
    expect(
      (await prisma.mediaAsset.findUniqueOrThrow({ where: { id: gone } })).deleted_at,
    ).toBeNull();

    await prisma.mediaAsset.updateMany({
      where: { id: { in: [kept, gone] } },
      data: { created_at: new Date(Date.now() - 2 * 86_400_000) },
    });
    const result = await run();
    expect(result.photos_removed).toBeGreaterThanOrEqual(1);
    expect(
      (await prisma.mediaAsset.findUniqueOrThrow({ where: { id: gone } })).deleted_at,
    ).not.toBeNull();
    expect(
      (await prisma.mediaAsset.findUniqueOrThrow({ where: { id: kept } })).deleted_at,
    ).toBeNull();

    // A picture staff also put in Files is theirs: never swept.
    const lib = await app
      .get(MediaService)
      .upload({ buffer: await uniqueImage(), originalname: "x.png" } as never, null, {
        store_id: storeId,
        user_id: null,
      });
    await prisma.mediaAsset.update({
      where: { id: lib.id },
      data: { created_at: new Date(Date.now() - 2 * 86_400_000) },
    });
    await run();
    expect(
      (await prisma.mediaAsset.findUniqueOrThrow({ where: { id: lib.id } })).deleted_at,
    ).toBeNull();
  });
});
