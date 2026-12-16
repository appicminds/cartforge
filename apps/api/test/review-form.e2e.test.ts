import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { Mailer, type Email } from "../src/mail/mailer";
import { ReviewRequestsService } from "../src/reviews/review-requests.service";
import { api, createTestApp, login, RUN } from "./app";
import { createHash, randomBytes } from "node:crypto";
import sharp from "sharp";
import { uniqueImage } from "./fixtures";
import { reviewTokenIn } from "./review-link";
import { TEST_ENV } from "./test-env";

const DAY = 86_400_000;

/**
 * Reviews app, step 5 (docs/APPS.md §3.1, §3.6): the product page's "Write a review"
 * form, its spam rules, and the thank-you discount for photo reviews.
 */
describe("review form and thank-you discount", () => {
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  let storeId = "";
  let shippingId = "";
  let saved: Record<string, string | undefined> = {};
  const sent: Email[] = [];
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const products: Record<string, { id: string; variant_id: string; handle: string }> = {};
  const http = () => request(app.getHttpServer());
  const sf = (m: "get" | "post", path: string) =>
    http()[m](`/api/v1/storefront${path}`).set("X-Store-Id", storeId);
  /** A form post as the storefront server sends it: the shopper's IP, time spent on the form. */
  const write = (key: string, ip: string, fields: Record<string, string> = {}) => {
    let r = sf("post", `/products/${products[key]!.handle}/reviews`).set("X-Shopper-IP", ip);
    const all = {
      rating: "5",
      author_name: "Sam R.",
      author_email: `sam-${RUN}@example.com`,
      body: "Really well made.",
      elapsed_ms: "9000",
      ...fields,
    };
    for (const [k, v] of Object.entries(all)) if (v !== "") r = r.field(k, v);
    return r;
  };
  const settings = (patch: object) => owner.patch("/apps/reviews/settings", patch).expect(200);

  const place = async (key: string, email: string, customerToken?: string) => {
    const cart = (await sf("post", "/cart").expect(201)).body.data.token as string;
    const c = (m: "post" | "patch", p: string) => {
      const agent = http();
      const r = agent[m](`/api/v1/storefront${p}`)
        .set("X-Store-Id", storeId)
        .set("X-Cart-Token", cart);
      return customerToken ? r.set("X-Customer-Token", customerToken) : r;
    };
    await c("post", "/cart/lines")
      .send({ variant_id: products[key]!.variant_id, quantity: 1 })
      .expect(201);
    await c("post", "/checkout").expect(200);
    await c("patch", "/checkout")
      .send({
        email,
        shipping_address: {
          first_name: "Zara",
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
        .set("Idempotency-Key", `rf-${RUN}-${Math.random()}`)
        .send({})
        .expect(201)
    ).body.data.order_id as string;
  };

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
    const merchant = await login(app, "other@cartforge.test");
    storeId = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", merchant.cookies)
        .set("X-CSRF-Token", merchant.csrf)
        .send({ store_name: `Review Form ${RUN}`, currency: "PKR" })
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
    for (const k of ["shawl", "kettle", "rug", "bowl"]) {
      const p = (
        await owner
          .post("/products", {
            title: k[0]!.toUpperCase() + k.slice(1),
            handle: `rf-${k}-${RUN}`,
            price_minor: 5000,
            status: "active",
            inventory_quantity: 50,
          })
          .expect(201)
      ).body.data;
      products[k] = { id: p.id, variant_id: p.variants[0].id, handle: p.handle };
    }
    await owner.post("/apps/reviews/install").expect(201);
  });

  afterAll(async () => {
    for (const [k, v] of Object.entries(saved))
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    await prisma.$disconnect();
    await app.close();
  });

  it("is closed until the store turns it on", async () => {
    const page = (await sf("get", `/products/${products.shawl!.handle}/reviews`).expect(200)).body;
    expect(page.form).toBe("off");
    await write("shawl", "10.1.0.1").expect(404);
    await settings({ storefront_form: "anyone" });
    expect(
      (await sf("get", `/products/${products.shawl!.handle}/reviews`).expect(200)).body.form,
    ).toBe("anyone");
  });

  it("takes a review from anyone: unverified, published by the auto-publish rule", async () => {
    let res = await write("shawl", "10.1.0.2", { author_email: "" }).expect(422);
    expect(res.body.error.fields[0].path).toBe("author_email");
    res = await write("shawl", "10.1.0.2", { title: "So soft" }).expect(201);
    expect(res.body.data).toEqual({ status: "published", verified: false });

    const row = await prisma.review.findFirstOrThrow({
      where: { store_id: storeId, product_id: products.shawl!.id },
    });
    expect(row).toMatchObject({ source: "storefront", verified: false, order_id: null });
    expect(row.submitted_ip_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row.submitted_ip_hash).not.toContain("10.1.0.2");

    const pub = (await sf("get", `/products/${products.shawl!.handle}/reviews`).expect(200)).body;
    expect(pub.data[0]).toMatchObject({ title: "So soft", verified: false });
    expect(JSON.stringify(pub)).not.toContain(`sam-${RUN}`);
    // Store-written-style reviews stay in rich results; shopper reviews count there.
    expect(pub.rich_results.count).toBe(1);

    // One review per product per email.
    res = await write("shawl", "10.1.0.3").expect(409);
    expect(res.body.error.message).toBe("You've already reviewed this product.");
  });

  it("holds suspicious reviews for approval and quietly drops bots", async () => {
    const pending = async (ip: string, fields: Record<string, string>) => {
      const r = await write("kettle", ip, fields).expect(201);
      expect(r.body.data.status).toBe("pending");
    };
    await pending("10.2.0.1", { author_email: `fast-${RUN}@example.com`, elapsed_ms: "800" });
    await pending("10.2.0.2", {
      author_email: `links-${RUN}@example.com`,
      body: "Buy at https://cheap.example and https://cheaper.example",
    });
    await pending("10.2.0.3", { author_email: `rude-${RUN}@example.com`, title: "Sh1t kettle" });
    // Below the auto-publish rating.
    await pending("10.2.0.4", { author_email: `low-${RUN}@example.com`, rating: "3" });
    // The store's own blocked words (Collecting → More options).
    await settings({ blocked_words: ["Acme Lamps"] });
    await pending("10.2.0.6", {
      author_email: `own-${RUN}@example.com`,
      body: "Better than acme lamps, honestly.",
    });
    await settings({ blocked_words: [] });

    // Honeypot filled: answered like the others, filed as spam.
    await pending("10.2.0.5", { author_email: `bot-${RUN}@example.com`, website: "http://x" });
    const bot = await prisma.review.findFirstOrThrow({
      where: { store_id: storeId, author_email: `bot-${RUN}@example.com` },
    });
    expect(bot.status).toBe("spam");
    const kettle = await prisma.product.findUniqueOrThrow({ where: { id: products.kettle!.id } });
    expect(kettle.rating_count).toBe(0);
  });

  it("allows 3 reviews of a product per address per day", async () => {
    for (let i = 0; i < 3; i++)
      await write("rug", "10.3.0.1", { author_email: `rug${i}-${RUN}@example.com` }).expect(201);
    const res = await write("rug", "10.3.0.1", { author_email: `rug9-${RUN}@example.com` }).expect(
      429,
    );
    expect(res.body.error.code).toBe("RATE_LIMITED");
    // Another product, or another address, is fine.
    await write("bowl", "10.3.0.1", { author_email: `rug9-${RUN}@example.com` }).expect(201);
    await write("rug", "10.3.0.2", { author_email: `rug9-${RUN}@example.com` }).expect(201);
  });

  let customerToken = "";
  const zara = `zara-${RUN}@example.com`;
  it("customers only: signed-in buyers are verified and earn the thank-you code", async () => {
    await settings({
      storefront_form: "customers",
      thank_you_enabled: true,
      thank_you_percent: 15,
    });
    await write("bowl", "10.4.0.1", { author_email: `nobody-${RUN}@example.com` }).expect(401);

    customerToken = (
      await sf("post", "/account/register")
        .send({
          email: zara,
          password: "Correct-horse-9",
          first_name: "Zara",
          last_name: "Ali",
          accepts_marketing: false,
        })
        .expect(200)
    ).body.data.token;
    expect(customerToken).toBeTruthy();
    const orderId = await place("bowl", zara, customerToken);

    sent.length = 0;
    const res = await write("bowl", "10.4.0.2", { author_email: "" })
      .set("X-Customer-Token", customerToken)
      .attach("photos", await uniqueImage("jpeg"), "bowl.jpg")
      .expect(201);
    expect(res.body.data).toEqual({ status: "published", verified: true });
    const row = await prisma.review.findFirstOrThrow({
      where: { store_id: storeId, author_email: zara },
      include: { media: true },
    });
    expect(row).toMatchObject({ verified: true, order_id: orderId, source: "storefront" });
    expect(row.media).toHaveLength(1);

    // The code: one use, 15% off, 30 days, emailed to the reviewer.
    expect(row.reward_discount_id).toEqual(expect.any(String));
    const d = await prisma.discount.findUniqueOrThrow({ where: { id: row.reward_discount_id! } });
    expect(d).toMatchObject({
      store_id: storeId,
      method: "code",
      kind: "order",
      value_type: "percent",
      value: 1500n,
      usage_limit: 1,
    });
    expect(d.code).toMatch(/^THANKS-[A-Z2-9]{8}$/);
    expect(Math.round((d.ends_at!.getTime() - Date.now()) / DAY)).toBe(30);
    const mail = sent.find((e) => e.to === zara)!;
    expect(mail.subject).toBe(`A thank-you from Review Form ${RUN}: 15% off your next order`);
    expect(mail.text).toContain(d.code!);

    // Bought once, reviewed once.
    await write("bowl", "10.4.0.3", { author_email: "" })
      .set("X-Customer-Token", customerToken)
      .expect(409);
  });

  it("no code for reviews without photos, unverified ones, or twice within 30 days", async () => {
    const before = await prisma.discount.count({ where: { store_id: storeId } });
    // Signed in but never bought it: unverified, no code (verified only is on).
    const r = await write("rug", "10.5.0.1", { author_email: "" })
      .set("X-Customer-Token", customerToken)
      .attach("photos", await uniqueImage(), "rug.png")
      .expect(201);
    expect(r.body.data).toEqual({ status: "published", verified: false });
    expect(await prisma.discount.count({ where: { store_id: storeId } })).toBe(before);

    // Verified, but this address got a code less than 30 days ago.
    await place("shawl", zara, customerToken);
    await write("shawl", "10.5.0.2", { author_email: "" })
      .set("X-Customer-Token", customerToken)
      .attach("photos", await uniqueImage(), "shawl.png")
      .expect(201);
    expect(await prisma.discount.count({ where: { store_id: storeId } })).toBe(before);
  });

  it("sends the code when the store publishes a waiting photo review", async () => {
    // An email-link review below the auto-publish rating waits; publishing it sends the code.
    const email = `noor-${RUN}@example.com`;
    const orderId = await place("kettle", email);
    await owner.post(`/orders/${orderId}/fulfillments`, { notify_customer: false }).expect(201);
    const requests = app.get(ReviewRequestsService);
    sent.length = 0;
    await requests.run(new Date(), storeId);
    await requests.run(new Date(Date.now() + 8 * DAY), storeId);
    const link = sent.find((e) => e.to === email)!;
    const token = reviewTokenIn(link.text)!;
    const res = await sf("post", `/review-requests/${token}/reviews`)
      .field("product_id", products.kettle!.id)
      .field("rating", "3")
      .field("author_name", "Noor")
      .attach("photos", await uniqueImage(), "k.png")
      .expect(200);
    expect(res.body.data.review.status).toBe("pending");
    const id = res.body.data.review.id as string;
    expect(
      (await prisma.review.findUniqueOrThrow({ where: { id } })).reward_discount_id,
    ).toBeNull();

    // A fixed amount this time.
    await settings({ thank_you_type: "fixed", thank_you_fixed_minor: 50_000 });
    sent.length = 0;
    await owner.patch(`/reviews/${id}`, { status: "published" }).expect(200);
    const row = await prisma.review.findUniqueOrThrow({ where: { id } });
    expect(row.reward_discount_id).toEqual(expect.any(String));
    expect(sent.filter((e) => e.to === email)).toHaveLength(1);
    const fixed = await prisma.discount.findUniqueOrThrow({
      where: { id: row.reward_discount_id! },
    });
    expect(fixed).toMatchObject({ value_type: "fixed", value: 50_000n, usage_limit: 1 });
    const mail = sent.find((e) => e.to === email)!;
    expect(mail.subject).toMatch(/PKR\s50,000 off your next order$/);
    expect(mail.subject).not.toContain("%");
    await settings({ thank_you_type: "percent" });
    // Hiding and publishing again doesn't send a second one.
    await owner.patch(`/reviews/${id}`, { status: "hidden" }).expect(200);
    await owner.post("/reviews/bulk", { ids: [id], action: "publish" }).expect(200);
    expect(sent.filter((e) => e.to === email)).toHaveLength(1);
  });

  it("holds email-link reviews with links even at 5 stars", async () => {
    const email = `ali-${RUN}@example.com`;
    const orderId = await place("rug", email);
    await owner.post(`/orders/${orderId}/fulfillments`, { notify_customer: false }).expect(201);
    const requests = app.get(ReviewRequestsService);
    sent.length = 0;
    await requests.run(new Date(), storeId);
    await requests.run(new Date(Date.now() + 8 * DAY), storeId);
    const token = reviewTokenIn(sent.find((e) => e.to === email)!.text)!;
    const res = await sf("post", `/review-requests/${token}/reviews`)
      .field("product_id", products.rug!.id)
      .field("rating", "5")
      .field("body", "Great! www.spam-one.example and www.spam-two.example")
      .field("author_name", "Ali")
      .expect(200);
    expect(res.body.data.review.status).toBe("pending");
  });

  it("replies privately by email, never on the site", async () => {
    const email = `ali-${RUN}@example.com`;
    const r = await prisma.review.findFirstOrThrow({
      where: { store_id: storeId, author_email: email },
    });
    sent.length = 0;
    const res = await owner
      .post(`/reviews/${r.id}/private-reply`, {
        message: "Thanks Ali. <b>Links</b> aren't allowed in reviews.\n\nCould you send it again?",
      })
      .expect(200);
    expect(res.body.data.sent_at).toEqual(expect.any(String));
    expect(sent).toHaveLength(1);
    const mail = sent[0]!;
    expect(mail.to).toBe(email);
    expect(mail.subject).toBe(`Review Form ${RUN} replied to your review`);
    expect(mail.text).toContain("Hi Ali,");
    expect(mail.text).toContain("Could you send it again?");
    expect(mail.html).toContain("&lt;b&gt;Links&lt;/b&gt;");
    const view = (await owner.get(`/reviews/${r.id}`).expect(200)).body.data;
    expect(view.private_replied_at).toBe(res.body.data.sent_at);
    expect(view.reply).toBeNull();

    // Not twice within a minute; nothing to send without an email; must say something.
    await owner.post(`/reviews/${r.id}/private-reply`, { message: "Again" }).expect(429);
    await owner.post(`/reviews/${r.id}/private-reply`, { message: "  " }).expect(422);
    const noEmail = (
      await owner
        .post("/reviews", {
          product_id: products.rug!.id,
          rating: 4,
          author_name: "Walk-in",
        })
        .expect(201)
    ).body.data.id;
    await owner.post(`/reviews/${noEmail}/private-reply`, { message: "Hi" }).expect(409);
  });

  it("filters the list by date", async () => {
    const today = new Date().toISOString().slice(0, 10);
    const all = (await owner.get("/reviews?status=all&page_size=100").expect(200)).body.meta.total;
    const recent = (await owner.get(`/reviews?status=all&page_size=100&from=${today}`).expect(200))
      .body.meta.total;
    expect(recent).toBeGreaterThan(0);
    expect(recent).toBeLessThanOrEqual(all);
    expect((await owner.get("/reviews?from=2999-01-01").expect(200)).body.meta.total).toBe(0);
    await owner.get("/reviews?from=yesterday").expect(422);
  });

  it("takes one video per review, through the review link or the product page", async () => {
    const mp4 = () =>
      Buffer.concat([
        Buffer.from([0, 0, 0, 0x18]),
        Buffer.from("ftypmp42", "latin1"),
        Buffer.alloc(12),
        randomBytes(4096),
      ]);
    const poster = await sharp({
      create: { width: 360, height: 640, channels: 3, background: { r: 30, g: 90, b: 60 } },
    })
      .jpeg()
      .toBuffer();
    const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
    const meta = (v: Buffer, by: Record<string, string>, extra: Record<string, string> = {}) => ({
      filename: "clip.mp4",
      mime_type: "video/mp4",
      checksum_sha256: sha(v),
      width: "720",
      height: "1280",
      duration_ms: "14000",
      ...by,
      ...extra,
    });
    const upload = async (
      v: Buffer,
      by: Record<string, string>,
      extra: Record<string, string> = {},
      status = 201,
    ) => {
      const start = await sf("post", "/review-videos/uploads")
        .set("X-Shopper-IP", "10.9.0.1")
        .send({
          filename: "clip.mp4",
          mime_type: "video/mp4",
          size_bytes: v.length,
          checksum_sha256: sha(v),
          ...by,
        })
        .expect(200);
      expect(start.body.data.upload).toEqual({ strategy: "api" });
      let r = sf("post", "/review-videos").set("X-Shopper-IP", "10.9.0.1");
      for (const [k, val] of Object.entries(meta(v, by, extra))) r = r.field(k, val);
      return r.attach("poster", poster, "poster.jpg").attach("file", v, "clip.mp4").expect(status);
    };

    // Through the email link.
    const email = `vid-${RUN}@example.com`;
    const orderId = await place("bowl", email);
    await owner.post(`/orders/${orderId}/fulfillments`, { notify_customer: false }).expect(201);
    const requests = app.get(ReviewRequestsService);
    sent.length = 0;
    await requests.run(new Date(), storeId);
    await requests.run(new Date(Date.now() + 8 * DAY), storeId);
    const token = reviewTokenIn(sent.find((e) => e.to === email)!.text)!;

    await upload(mp4(), { token }, { duration_ms: "61000" }, 422);
    await sf("post", "/review-videos/uploads")
      .send({
        filename: "x.mp4",
        mime_type: "video/mp4",
        size_bytes: 200 * 1024 * 1024,
        checksum_sha256: "a".repeat(64),
        token,
      })
      .expect(422);
    await sf("post", "/review-videos/uploads")
      .send({
        filename: "x.mp4",
        mime_type: "video/mp4",
        size_bytes: 10,
        checksum_sha256: "a".repeat(64),
      })
      .expect(422);
    await sf("post", "/review-videos/uploads")
      .send({
        filename: "x.mp4",
        mime_type: "video/mp4",
        size_bytes: 10,
        checksum_sha256: "a".repeat(64),
        token: "AAAAAAAAAAAAAAAAAAAAAA.AAAAAAAAAAAAAAAAAAAAAA",
      })
      .expect(404);

    const video = (await upload(mp4(), { token })).body.data;
    expect(video).toMatchObject({ id: expect.any(String), duration_ms: 14000 });
    const asset = await prisma.mediaAsset.findUniqueOrThrow({ where: { id: video.id } });
    expect(asset).toMatchObject({ origin: "review", mime_type: "video/mp4" });

    const res = await sf("post", `/review-requests/${token}/reviews`)
      .field("product_id", products.bowl!.id)
      .field("rating", "5")
      .field("body", "Here it is in use.")
      .field("author_name", "Vee")
      .field("video_id", video.id)
      .attach("photos", await uniqueImage(), "b.png")
      .expect(200);
    const own = res.body.data.review;
    expect(own.media).toHaveLength(2);
    expect(own.media[1].video_url).toEqual(expect.any(String));
    expect(own.media[0].video_url).toBeNull();
    const reviewId = own.id as string;
    const view = (await owner.get(`/reviews/${reviewId}`).expect(200)).body.data;
    expect(view.media.filter((m: { video_url: string | null }) => m.video_url)).toHaveLength(1);

    // Rewriting through the same link keeps the video when it's kept.
    const keep = own.media.map((m: { id: string }) => m.id).join(",");
    const again = await sf("post", `/review-requests/${token}/reviews`)
      .field("product_id", products.bowl!.id)
      .field("rating", "4")
      .field("author_name", "Vee")
      .field("keep_media_ids", keep)
      .expect(200);
    expect(again.body.data.review.media).toHaveLength(2);

    // The product page's form (anyone may write): a fresh video works, one already on a review doesn't.
    await settings({ storefront_form: "anyone" });
    const clip = mp4();
    const second = (await upload(clip, { product_handle: products.rug!.handle })).body.data;
    await write("rug", "10.9.0.2", {
      author_email: `vid2-${RUN}@example.com`,
      video_id: video.id,
    }).expect(422);
    const ok = await write("rug", "10.9.0.3", {
      author_email: `vid3-${RUN}@example.com`,
      video_id: second.id,
    }).expect(201);
    expect(ok.body.data.status).toBe("published");
    const pub = await prisma.review.findFirstOrThrow({
      where: { store_id: storeId, author_email: `vid3-${RUN}@example.com` },
      include: { media: true },
    });
    expect(pub.media).toHaveLength(1);
    const shown = (
      await sf("get", `/products/${products.rug!.handle}/reviews?page_size=20`).expect(200)
    ).body.data as { id: string; media: { video_url: string | null }[] }[];
    expect(shown.find((r) => r.id === pub.id)?.media[0]?.video_url).toEqual(expect.any(String));

    // Uploading the same clip again gives the stored copy, already on a review: just
    // uploaded, it may be used once more, and not a third time without uploading again.
    const by = { product_handle: products.rug!.handle };
    const start = await sf("post", "/review-videos/uploads")
      .set("X-Shopper-IP", "10.9.0.1")
      .send({
        filename: "clip.mp4",
        mime_type: "video/mp4",
        size_bytes: clip.length,
        checksum_sha256: sha(clip),
        ...by,
      })
      .expect(200);
    expect(start.body.data.upload).toBeNull();
    let done = sf("post", "/review-videos").set("X-Shopper-IP", "10.9.0.1");
    for (const [k, val] of Object.entries(meta(clip, by))) done = done.field(k, val);
    const same = (await done.attach("poster", poster, "poster.jpg").expect(201)).body.data;
    expect(same.id).toBe(second.id);
    await write("rug", "10.9.0.4", {
      author_email: `vid4-${RUN}@example.com`,
      video_id: same.id,
    }).expect(201);
    await write("rug", "10.9.0.5", {
      author_email: `vid5-${RUN}@example.com`,
      video_id: same.id,
    }).expect(422);

    // With the form off, the product page can't upload.
    await settings({ storefront_form: "off" });
    await sf("post", "/review-videos/uploads")
      .send({
        filename: "x.mp4",
        mime_type: "video/mp4",
        size_bytes: 10,
        checksum_sha256: "a".repeat(64),
        product_handle: products.rug!.handle,
      })
      .expect(404);
  });
});
