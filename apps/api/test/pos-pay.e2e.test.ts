import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { jazzcashHash } from "../src/commerce/payments/providers/jazzcash";
import { PAYMENT_HTTP, type PaymentHttp } from "../src/commerce/payments/provider";
import { api, createTestApp, login, RUN, type Session } from "./app";
import { TEST_ENV } from "./test-env";

const SALT = "possalt42";

class FakeGateway implements PaymentHttp {
  answer: (url: string, body: string) => { status: number; text: string } = () => ({
    status: 500,
    text: "{}",
  });
  async request(url: string, init: { body?: string }) {
    return this.answer(url, init.body ?? "");
  }
}

/** Hidden form fields of the pay page (what the phone posts to the wallet). */
const formFields = (html: string) =>
  Object.fromEntries(
    [...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [
      m[1]!,
      m[2]!.replace(/&amp;/g, "&").replace(/&quot;/g, '"'),
    ]),
  );

/**
 * POS-4 gate (docs/POS.md): the customer pays a register's QR with JazzCash or Easypaisa,
 * the provider's verified answer marks it paid, and the sale syncs with no reference typed.
 */
describe("point of sale: pay by phone (POS-4)", () => {
  let app: INestApplication;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const gateway = new FakeGateway();
  let admin: Session;
  let owner: ReturnType<typeof api>;
  let storeId: string;
  let token: string;
  let variantId: string;
  let staffId: string;
  const shift = randomUUID();
  const http = () => request(app.getHttpServer());
  const dev = {
    get: (path: string) => http().get(`/api/v1/pos/device${path}`).set("X-Pos-Device-Token", token),
    post: (path: string, body?: object) =>
      http().post(`/api/v1/pos/device${path}`).set("X-Pos-Device-Token", token).send(body),
  };
  const intent = async (amount: number, provider = "jazzcash", sale: string = randomUUID()) => {
    const r = await dev
      .post("/pay-intents", { sale_client_id: sale, provider, amount_minor: amount })
      .expect(201);
    return { ...r.body.data, sale } as {
      id: string;
      pay_url: string;
      status: string;
      sale: string;
    };
  };
  /** The customer opens the QR on their phone. */
  const openQr = async (payUrl: string) => {
    const u = new URL(payUrl);
    const r = await http()
      .get(u.pathname + u.search)
      .expect(200);
    expect(r.headers["content-type"]).toMatch(/text\/html/);
    return r.text;
  };
  /** JazzCash sends the customer back with signed fields. */
  const jazzBack = (fields: Record<string, string>, code = "000", amount?: string) => {
    const back: Record<string, string> = {
      pp_TxnRefNo: fields.pp_TxnRefNo!,
      pp_Amount: amount ?? fields.pp_Amount!,
      pp_TxnCurrency: "PKR",
      pp_ResponseCode: code,
      pp_ResponseMessage: code === "000" ? "Thank you" : "Declined",
      pp_RetreivalReferenceNo: `RR${fields.pp_TxnRefNo}`,
    };
    back.pp_SecureHash = jazzcashHash(back, SALT);
    return back;
  };
  const sale = (amount: number, payIntent: string | undefined, client: string = randomUUID()) => ({
    type: "sale",
    data: {
      client_id: client,
      shift_client_id: shift,
      staff_id: staffId,
      receipt_number: `Q-${randomUUID().slice(0, 8)}`,
      sold_at: new Date().toISOString(),
      lines: [
        {
          variant_id: variantId,
          product_title: `Kurta ${RUN}`,
          quantity: amount / 1500,
          unit_price_minor: 1500,
        },
      ],
      subtotal_minor: amount,
      discount_minor: 0,
      tax_minor: 0,
      total_minor: amount,
      tenders: [{ kind: "wallet", amount_minor: amount, pay_intent_id: payIntent }],
    },
  });
  /** Sends events; each sale's result carries the order it became. */
  const sync = async (events: object[]) => {
    const results = (await dev.post("/sync", { events }).expect(200)).body.data.results as {
      client_id: string;
      type: string;
      status: string;
    }[];
    return Promise.all(
      results.map(async (r) => ({
        ...r,
        order_id:
          r.type === "sale"
            ? (await prisma.order.findFirstOrThrow({ where: { client_id: r.client_id } })).id
            : undefined,
      })),
    );
  };

  beforeAll(async () => {
    app = await createTestApp([{ provide: PAYMENT_HTTP, useValue: gateway }]);
    admin = await login(app, "platform@cartforge.test");
    storeId = (
      await http()
        .post("/api/v1/stores")
        .set("Cookie", admin.cookies)
        .set("X-CSRF-Token", admin.csrf)
        .send({ store_name: `QR ${RUN}`, currency: "PKR" })
        .expect(201)
    ).body.data.store_id;
    owner = api(app, admin, storeId);
    await owner
      .put("/payments/accounts/jazzcash", {
        mode: "test",
        enabled: true,
        credentials: { merchant_id: "MC777", password: "pw", integrity_salt: SALT },
      })
      .expect(200);
    await owner
      .put("/payments/accounts/easypaisa", {
        mode: "test",
        enabled: true,
        credentials: {
          store_id: "4567",
          hash_key: "ABCDEFGHIJKLMNOP",
          api_username: "u",
          api_password: "p",
          account_number: "123",
        },
      })
      .expect(200);
    const product = await owner
      .post("/products", { title: `Kurta ${RUN}`, price_minor: 1500, inventory_quantity: 20 })
      .expect(201);
    variantId = product.body.data.variants[0].id;
    await owner.post(`/products/${product.body.data.id}/publish`).expect(200);
    const shop = (await owner.get("/inventory/locations").expect(200)).body.data[0];
    staffId = (await prisma.user.findUniqueOrThrow({ where: { email: "platform@cartforge.test" } }))
      .id;
    await owner.put("/pos/staff", { user_id: staffId, pin: "4826" }).expect(200);
    const reg = await owner
      .post("/pos/registers", { name: "Front till", location_id: shop.id, code: "QR1" })
      .expect(201);
    const pairing = (
      await owner.post(`/pos/registers/${reg.body.data.id}/pairing-code`).expect(201)
    ).body.data.code;
    token = (await http().post("/api/v1/pos/device/pair").send({ code: pairing }).expect(201)).body
      .data.token;
    await sync([
      {
        type: "shift_open",
        data: {
          client_id: shift,
          staff_id: staffId,
          opened_at: new Date().toISOString(),
          opening_float_minor: 0,
        },
      },
    ]);
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  it("tells the register which wallets it can take by QR", async () => {
    const boot = (await dev.get("/bootstrap").expect(200)).body.data;
    expect(boot.register.pay_by_phone).toEqual([
      { provider: "jazzcash", name: "JazzCash" },
      { provider: "easypaisa", name: "Easypaisa" },
    ]);
  });

  it("JazzCash QR: paid on the phone, confirmed by the signed return, sale verified", async () => {
    const qr = await intent(3000);
    expect(qr.status).toBe("pending");
    expect(qr.pay_url).toMatch(new RegExp(`/api/v1/pos/pay/${qr.id}\\?k=`));

    // Without the secret the page says nothing about the sale.
    const wrong = await http().get(`/api/v1/pos/pay/${qr.id}?k=nope`).expect(200);
    expect(wrong.text).toContain("Payment not found");

    const page = await openQr(qr.pay_url);
    expect(page).toContain("CustomerPortal/transactionmanagement/merchantform");
    const f = formFields(page);
    expect(f.pp_Amount).toBe("300000");
    expect(f.pp_ReturnURL).toMatch(new RegExp(`/api/v1/pos/pay/${qr.id}/return$`));
    expect(f.pp_SecureHash).toBe(jazzcashHash(f, SALT));

    // Still waiting on the register.
    expect((await dev.get(`/pay-intents/${qr.id}`).expect(200)).body.data.status).toBe("pending");

    // A forged answer is refused; the real one marks it paid.
    const forged = jazzBack(f);
    forged.pp_ResponseCode = "000";
    forged.pp_Amount = "1";
    const bad = await http().post(`/api/v1/pos/pay/${qr.id}/return`).type("form").send(forged);
    expect(bad.text).toContain("verify this payment");
    const ok = await http()
      .post(`/api/v1/pos/pay/${qr.id}/return`)
      .type("form")
      .send(jazzBack(f))
      .expect(200);
    expect(ok.text).toContain("paid to");

    const polled = (await dev.get(`/pay-intents/${qr.id}`).expect(200)).body.data;
    expect(polled).toMatchObject({ status: "paid", charge_id: `RR${f.pp_TxnRefNo}` });

    // The register completes the sale with the QR; the server checks it.
    const [r] = await sync([sale(3000, qr.id, qr.sale)]);
    expect(r!.status).toBe("ok");
    const pay = await prisma.payment.findFirstOrThrow({ where: { order_id: r!.order_id } });
    expect(pay).toMatchObject({
      provider: "pos_wallet",
      provider_charge_id: `RR${f.pp_TxnRefNo}`,
      mode: "test",
    });
    expect(
      await prisma.posSyncFlag.count({ where: { order_id: r!.order_id, kind: "pay_unverified" } }),
    ).toBe(0);
    expect((await prisma.posPayIntent.findUniqueOrThrow({ where: { id: qr.id } })).order_id).toBe(
      r!.order_id,
    );

    // The same QR can't pay for a second sale.
    const [again] = await sync([sale(3000, qr.id)]);
    const flag = await prisma.posSyncFlag.findFirstOrThrow({
      where: { order_id: again!.order_id, kind: "pay_unverified" },
    });
    expect(flag).toMatchObject({ kind: "pay_unverified" });
    expect(flag.details).toMatchObject({ problem: "the payment was already used by another sale" });
  });

  it("JazzCash IPN confirms a QR when the phone never comes back", async () => {
    const qr = await intent(1500);
    const f = formFields(await openQr(qr.pay_url));
    const ipn = jazzBack(f);
    const r = await http()
      .post(`/api/v1/payments/webhooks/jazzcash/${storeId}`)
      .type("form")
      .send(ipn)
      .expect(200);
    expect(r.body.pp_ResponseCode).toBe("000");
    expect((await dev.get(`/pay-intents/${qr.id}`).expect(200)).body.data.status).toBe("paid");
  });

  it("a declined or short payment isn't paid, and the customer can try again", async () => {
    const qr = await intent(1500);
    const f = formFields(await openQr(qr.pay_url));
    const declined = await http()
      .post(`/api/v1/pos/pay/${qr.id}/return`)
      .type("form")
      .send(jazzBack(f, "999"))
      .expect(200);
    expect(declined.text).toContain("go through");
    expect((await dev.get(`/pay-intents/${qr.id}`).expect(200)).body.data).toMatchObject({
      status: "failed",
      failure_reason: "Declined",
    });

    // Second attempt from the same QR, paying less than asked (signed, but wrong amount).
    const f2 = formFields(await openQr(qr.pay_url));
    expect(f2.pp_TxnRefNo).not.toBe(f.pp_TxnRefNo);
    await http()
      .post(`/api/v1/pos/pay/${qr.id}/return`)
      .type("form")
      .send(jazzBack(f2, "000", "100"))
      .expect(200);
    expect((await dev.get(`/pay-intents/${qr.id}`).expect(200)).body.data.status).toBe("failed");

    // A sale claiming this QR is recorded but flagged for a manager.
    const [r] = await sync([sale(1500, qr.id)]);
    const flag = await prisma.posSyncFlag.findFirstOrThrow({
      where: { order_id: r!.order_id, kind: "pay_unverified" },
    });
    expect(flag.details).toMatchObject({ problem: "the payment is failed" });

    // Third attempt pays properly.
    const f3 = formFields(await openQr(qr.pay_url));
    await http().post(`/api/v1/pos/pay/${qr.id}/return`).type("form").send(jazzBack(f3));
    expect((await dev.get(`/pay-intents/${qr.id}`).expect(200)).body.data.status).toBe("paid");
  });

  it("cancel: the cashier takes cash instead; the old QR stops working", async () => {
    const qr = await intent(1500);
    expect((await dev.post(`/pay-intents/${qr.id}/cancel`).expect(200)).body.data.status).toBe(
      "canceled",
    );
    expect(await openQr(qr.pay_url)).toContain("This code has expired");
    // A new QR for the same sale replaces an unpaid one.
    const a = await intent(1500);
    await intent(1500, "jazzcash", a.sale);
    expect((await dev.get(`/pay-intents/${a.id}`).expect(200)).body.data.status).toBe("canceled");
  });

  it("Easypaisa QR: confirmed by asking Easypaisa while the register waits", async () => {
    const qr = await intent(1500, "easypaisa");
    const f = formFields(await openQr(qr.pay_url));
    expect(f.amount).toBe("1500.0");
    expect(f.postBackURL).toMatch(new RegExp(`/api/v1/pos/pay/${qr.id}/return$`));
    // Step 1 → 2: Easypaisa hands back a token; the page posts it on to Confirm.jsf.
    const step = await http()
      .get(`/api/v1/pos/pay/${qr.id}/return`)
      .query({ auth_token: "tok123", orderRefNumber: f.orderRefNum, postBackURL: f.postBackURL })
      .expect(200);
    expect(step.text).toContain("easypay/Confirm.jsf");

    gateway.answer = (url, body) => {
      expect(url).toContain("inquire-transaction");
      expect(JSON.parse(body).orderId).toBe(f.orderRefNum);
      return {
        status: 200,
        text: JSON.stringify({
          responseCode: "0000",
          transactionStatus: "PAID",
          transactionAmount: 1500,
          transactionId: "EP-991",
        }),
      };
    };
    // The phone never came back; the register's polling asks Easypaisa.
    expect((await dev.get(`/pay-intents/${qr.id}`).expect(200)).body.data).toMatchObject({
      status: "paid",
      charge_id: "EP-991",
    });
  });

  it("a register can't see another register's QR, and wallets must be turned on", async () => {
    const qr = await intent(1500);
    const other = await prisma.posPayIntent.findUniqueOrThrow({ where: { id: qr.id } });
    await prisma.posPayIntent.update({
      where: { id: qr.id },
      data: { device_id: randomUUID() },
    });
    await dev.get(`/pay-intents/${qr.id}`).expect(404);
    await prisma.posPayIntent.update({
      where: { id: qr.id },
      data: { device_id: other.device_id },
    });

    await owner
      .put("/payments/accounts/easypaisa", { mode: "test", enabled: false, credentials: {} })
      .expect(200);
    await dev
      .post("/pay-intents", {
        sale_client_id: randomUUID(),
        provider: "easypaisa",
        amount_minor: 5,
      })
      .expect(409);
  });
});
