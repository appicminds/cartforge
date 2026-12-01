import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import { Mailer, type Email } from "../src/mail/mailer";
import { SmsService } from "../src/notify/sms.service";
import { api, createTestApp, login, RUN, useEnv } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN = SEED_STORES.main.id;
const CODE = `E${RUN.slice(-5)
  .toUpperCase()
  .replace(/[^A-Z0-9]/g, "X")}`;

/** POS-2: receipt links, and receipts by email and text message. */
describe("point of sale: digital receipts (POS-2)", () => {
  let app: INestApplication;
  let admin: ReturnType<typeof api>;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const sent: Email[] = [];
  let token: string;
  let staffId: string;
  let variantId: string;
  let template: string;
  const saleId = randomUUID();
  const key = "k".repeat(10) + RUN.replace(/[^A-Za-z0-9]/g, "x").padEnd(14, "x");

  useEnv({ STOREFRONT_URL: "https://shop.example.test" });

  const dev = () => ({
    get: (path: string) =>
      request(app.getHttpServer())
        .get(`/api/v1/pos/device${path}`)
        .set("X-Pos-Device-Token", token),
    sync: async (events: object[]) =>
      (
        await request(app.getHttpServer())
          .post("/api/v1/pos/device/sync")
          .set("X-Pos-Device-Token", token)
          .send({ events })
          .expect(200)
      ).body.data.results as { status: string; error?: string }[],
  });
  const send = (channel: "email" | "sms", to: string, link?: string) => ({
    type: "receipt_send",
    data: { client_id: randomUUID(), order_client_id: saleId, channel, to, ...(link && { link }) },
  });

  beforeAll(async () => {
    app = await createTestApp([
      {
        provide: Mailer,
        useValue: { enabled: true, send: async (e: Email) => (sent.push(e), true) },
      },
    ]);
    admin = api(app, await login(app, "admin@cartforge.test"), MAIN);
    staffId = (await prisma.user.findUniqueOrThrow({ where: { email: "admin@cartforge.test" } }))
      .id;
    const product = await admin
      .post("/products", { title: `Candle ${RUN}`, price_minor: 900, inventory_quantity: 5 })
      .expect(201);
    variantId = product.body.data.variants[0].id;
    await admin.post(`/products/${product.body.data.id}/publish`).expect(200);
    const main = (await admin.get("/inventory/locations").expect(200)).body.data[0];
    const reg = await admin
      .post("/pos/registers", { name: `Receipts ${RUN}`, location_id: main.id, code: CODE })
      .expect(201);
    await admin.put("/pos/staff", { user_id: staffId, pin: "4826" }).expect(200);
    const code = (await admin.post(`/pos/registers/${reg.body.data.id}/pairing-code`).expect(201))
      .body.data.code;
    const paired = await request(app.getHttpServer())
      .post("/api/v1/pos/device/pair")
      .send({ code });
    token = paired.body.data.token;
    template = paired.body.data.bootstrap.store.receipt_url;
  });
  afterAll(async () => {
    await prisma.posRegister.updateMany({ where: { code: CODE }, data: { status: "archived" } });
    await prisma.$disconnect();
    await app.close();
  });

  it("gives the register a receipt link template for the store", () => {
    expect(template).toContain("/receipt/__ID__?key=__KEY__");
  });

  it("waits to send a receipt until its sale is on the server", async () => {
    const [r] = await dev().sync([send("email", `wait-${RUN}@example.com`)]);
    expect(r).toMatchObject({
      status: "rejected",
      error: expect.stringMatching(/isn't on the server yet/),
    });
  });

  it("opens the receipt with the register's key, and only with it", async () => {
    await dev().sync([
      {
        type: "sale",
        data: {
          client_id: saleId,
          shift_client_id: randomUUID(),
          staff_id: staffId,
          receipt_number: `${CODE}-1-000001`,
          sold_at: new Date().toISOString(),
          lines: [
            {
              variant_id: variantId,
              product_title: `Candle ${RUN}`,
              quantity: 1,
              unit_price_minor: 900,
            },
          ],
          subtotal_minor: 900,
          discount_minor: 0,
          tax_minor: 0,
          total_minor: 900,
          tenders: [{ kind: "cash", amount_minor: 900 }],
          receipt_key: key,
        },
      },
    ]);
    const pub = (k: string) =>
      request(app.getHttpServer())
        .get(`/api/v1/storefront/receipts/${saleId}`)
        .set("X-Store-Id", MAIN)
        .set("X-Order-Key", k);
    const ok = await pub(key).expect(200);
    const order = await prisma.order.findFirstOrThrow({
      where: { store_id: MAIN, client_id: saleId },
    });
    expect(ok.body.data.order_id).toBe(order.id);
    await pub("wrong-key-0000000000").expect(404);
  });

  it("emails the receipt once, with the store's own link only", async () => {
    const link = template.replace("__ID__", saleId).replace("__KEY__", key);
    sent.length = 0;
    const ev = send("email", `buyer-${RUN}@example.com`, link);
    expect((await dev().sync([ev]))[0]!.status).toBe("ok");
    expect((await dev().sync([ev]))[0]!.status).toBe("duplicate");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({
      to: `buyer-${RUN}@example.com`,
      subject: expect.stringMatching(/^Your receipt from/),
    });
    expect(sent[0]!.text).toContain(link);

    sent.length = 0;
    await dev().sync([send("email", `buyer-${RUN}@example.com`, "https://evil.example/phish")]);
    expect(sent[0]!.text).not.toContain("evil.example");
  });

  it("texts the receipt through the store's SMS provider", async () => {
    await dev().sync([send("sms", "+92 300 1234567")]);
    const events = await prisma.orderEvent.findMany({
      where: { order: { client_id: saleId }, type: "sms" },
    });
    expect(events[0]!.message).toMatch(/not sent \(SMS isn't set up\)/);

    await admin.put("/settings/sms", { provider: "log", sender: "ShopsYard" }).expect(200);
    const settings = (await admin.get("/settings/sms").expect(200)).body.data;
    expect(settings).toEqual({
      provider: "log",
      sender: "ShopsYard",
      enabled: true,
      has_credentials: false,
    });
    const link = template.replace("__ID__", saleId).replace("__KEY__", key);
    await dev().sync([send("sms", "+92 300 1234567", link)]);
    const logged = app.get(SmsService).logged.at(-1)!;
    expect(logged).toMatchObject({ store_id: MAIN, to: "+92 300 1234567" });
    expect(logged.body).toContain(`Receipt ${CODE}-1-000001`);
    expect(logged.body).toContain(link);
  });

  it("keeps Twilio credentials encrypted and never returns them", async () => {
    await admin
      .put("/settings/sms", {
        provider: "twilio",
        sender: "+15005550006",
        account_sid: "AC_test_sid",
        auth_token: "secret-token-value",
      })
      .expect(200);
    const row = await prisma.smsSettings.findUniqueOrThrow({ where: { store_id: MAIN } });
    expect(row.credentials).toMatch(/^v1\./);
    expect(row.credentials).not.toContain("secret-token-value");
    const view = (await admin.get("/settings/sms").expect(200)).body.data;
    expect(view).toEqual({
      provider: "twilio",
      sender: "+15005550006",
      enabled: true,
      has_credentials: true,
    });
    // Back to no SMS for other tests.
    await admin.put("/settings/sms", { provider: "log", sender: "x", enabled: false }).expect(200);
  });
});
