import sharp from "sharp";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { Mailer, type Email } from "../src/mail/mailer";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const ADDRESS = {
  first_name: "Ayesha",
  last_name: "Khan",
  address1: "12 Mall Road",
  city: "Lahore",
  region: "Punjab",
  postal_code: "54000",
  country: "US",
};

/**
 * Payment screenshots: the customer uploads proof of a bank or wallet transfer from the
 * order page, the store is emailed, staff see it on the order and mark it paid.
 */
describe("payment screenshots", () => {
  let app: INestApplication;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const sent: Email[] = [];
  let storeId: string;
  let owner: ReturnType<typeof api>;
  let shippingId: string;
  let variantId: string;
  const http = () => request(app.getHttpServer());

  const place = async (method: string) => {
    const cart = await http()
      .post("/api/v1/storefront/cart")
      .set("X-Store-Id", storeId)
      .expect(201);
    const token = cart.body.data.token as string;
    const sf = (m: "post" | "patch", p: string) =>
      http()[m](`/api/v1/storefront${p}`).set("X-Store-Id", storeId).set("X-Cart-Token", token);
    await sf("post", "/cart/lines").send({ variant_id: variantId, quantity: 1 }).expect(201);
    await sf("post", "/checkout").expect(200);
    await sf("patch", "/checkout")
      .send({
        email: `buyer-${RUN}@example.com`,
        shipping_address: ADDRESS,
        shipping_method_id: shippingId,
        payment_method: method,
      })
      .expect(200);
    const done = await sf("post", "/checkout/complete")
      .set("Idempotency-Key", `pp-${RUN}-${Math.random()}`)
      .send({})
      .expect(201);
    return { id: done.body.data.order_id as string, key: done.body.data.access_key as string };
  };
  const upload = (o: { id: string; key: string }, file: Buffer | null, reference?: string) => {
    const r = http()
      .post(`/api/v1/storefront/orders/${o.id}/payment-proof`)
      .set("X-Store-Id", storeId)
      .set("X-Order-Key", o.key);
    if (reference) r.field("reference", reference);
    return file ? r.attach("screenshot", file, "proof.png") : r.field("x", "1");
  };
  let png: Buffer;

  beforeAll(async () => {
    app = await createTestApp([
      {
        provide: Mailer,
        useValue: { enabled: true, send: async (e: Email) => (sent.push(e), true) },
      },
    ]);
    const admin = await login(app, "platform@cartforge.test");
    const store = await http()
      .post("/api/v1/stores")
      .set("Cookie", admin.cookies)
      .set("X-CSRF-Token", admin.csrf)
      .send({ store_name: `Proofs Lab ${RUN}`, currency: "USD" })
      .expect(201);
    storeId = store.body.data.store_id;
    await prisma.store.update({
      where: { id: storeId },
      data: { contact_email: `shop-${RUN}@example.com` },
    });
    owner = api(app, admin, storeId);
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
        bank_transfer_enabled: true,
        bank_transfer_instructions: "IBAN PK00 0000",
      })
      .expect(200);
    shippingId = (
      await owner
        .post("/shipping-methods", { name: "Standard", price_minor: 500, countries: [] })
        .expect(201)
    ).body.data.id;
    const p = (
      await owner
        .post("/products", {
          title: `Lawn suit ${RUN}`,
          price_minor: 4500,
          status: "active",
          inventory_quantity: 20,
        })
        .expect(201)
    ).body.data;
    variantId = p.variants[0].id;
    png = await sharp({ create: { width: 400, height: 800, channels: 3, background: "#1e7d45" } })
      .png()
      .toBuffer();
  });
  afterAll(async () => {
    await app.close();
    await prisma.$disconnect();
  });

  it("takes a screenshot for a bank transfer, emails the store and shows it to staff", async () => {
    const o = await place("bank_transfer");
    const before = (
      await http()
        .get(`/api/v1/storefront/orders/${o.id}`)
        .set("X-Store-Id", storeId)
        .set("X-Order-Key", o.key)
        .expect(200)
    ).body.data;
    expect(before.payment.proof).toEqual({
      can_upload: true,
      submitted: 0,
      last_submitted_at: null,
    });

    const res = await upload(o, png, "  TX-12345  ").expect(200);
    expect(res.body.data.payment.proof.submitted).toBe(1);
    expect(res.body.data.payment_status).toBe("pending");

    const d = (await owner.get(`/orders/${o.id}`).expect(200)).body.data;
    expect(d.payment_proofs).toHaveLength(1);
    expect(d.payment_proofs[0].reference).toBe("TX-12345");
    expect(d.events.some((e: { type: string }) => e.type === "payment_proof")).toBe(true);
    expect(sent.some((e) => e.subject.startsWith(`Payment screenshot for order`))).toBe(true);

    // Staff get the image (re-encoded as WebP, metadata stripped)…
    const file = await owner
      .get(`/orders/${o.id}/payment-proofs/${d.payment_proofs[0].id}`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      })
      .expect(200);
    expect(file.headers["content-type"]).toBe("image/webp");
    expect(file.headers["cache-control"]).toBe("private, no-store");
    expect((await sharp(file.body as Buffer).metadata()).format).toBe("webp");

    // …but the file is never public.
    const row = await prisma.paymentProof.findFirstOrThrow({ where: { order_id: o.id } });
    expect(row.storage_key.startsWith("private/")).toBe(true);
    await http().get(`/api/v1/media/files/${row.storage_key}`).expect(404);
    await http()
      .get(`/api/v1/orders/${o.id}/payment-proofs/${row.id}`)
      .set("X-Store-Id", storeId)
      .expect(401);

    // Once marked paid, no more uploads.
    const before2 = sent.length;
    await owner.post(`/orders/${o.id}/mark-paid`, { reference: "TX-12345" }).expect(200);
    // The customer hears that the payment arrived.
    await expect
      .poll(() =>
        sent.slice(before2).find((e) => e.subject.startsWith("Payment received for order")),
      )
      .toBeTruthy();
    const mail = sent.slice(before2).find((e) => e.subject.startsWith("Payment received"))!;
    expect(mail.to).toBe(`buyer-${RUN}@example.com`);
    expect(mail.text).toContain("received your payment");
    const after = (
      await http()
        .get(`/api/v1/storefront/orders/${o.id}`)
        .set("X-Store-Id", storeId)
        .set("X-Order-Key", o.key)
        .expect(200)
    ).body.data;
    expect(after.payment.proof.can_upload).toBe(false);
    await upload(o, png).expect(409);
  });

  it("doesn't email the customer when staff untick the option", async () => {
    const o = await place("bank_transfer");
    const before = sent.length;
    await owner.post(`/orders/${o.id}/mark-paid`, { notify_customer: false }).expect(200);
    await new Promise((r) => setTimeout(r, 200));
    expect(sent.slice(before).some((e) => e.subject.startsWith("Payment received"))).toBe(false);
    const d = (await owner.get(`/orders/${o.id}`).expect(200)).body.data;
    expect(d.payment_status).toBe("paid");
  });

  it("refuses wrong keys, cash on delivery, non-images and more than 3 screenshots", async () => {
    const o = await place("bank_transfer");
    await upload({ id: o.id, key: "wrong" }, png).expect(404);
    await upload(o, null).expect(422);
    await upload(o, Buffer.from("not an image at all")).expect(422);

    const cod = await place("cod");
    await upload(cod, png).expect(409);

    for (let i = 0; i < 3; i++) await upload(o, png).expect(200);
    const res = await upload(o, png).expect(422);
    expect(res.body.error.fields[0].code).toBe("too_many");
  });
});
