import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { computeTotals } from "@cartforge/checkout-engine";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import type { PosBootstrap } from "@cartforge/types";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN = SEED_STORES.main.id;
const SECOND = SEED_STORES.second.id;
const CODE = `P${RUN.slice(-5)
  .toUpperCase()
  .replace(/[^A-Z0-9]/g, "X")}`;

describe("point of sale (POS-1)", () => {
  let app: INestApplication;
  let admin: ReturnType<typeof api>;
  let catalogMgr: ReturnType<typeof api>;
  let ownerSecond: ReturnType<typeof api>;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  let shopId: string;
  let registerId: string;
  let variantId: string;
  let adminUserId: string;
  let token: string;
  let boot: PosBootstrap;
  const shift = randomUUID();

  const device = () => {
    const srv = () => request(app.getHttpServer());
    return {
      get: (path: string, t = token) =>
        srv().get(`/api/v1/pos/device${path}`).set("X-Pos-Device-Token", t),
      post: (path: string, body: object, t = token) =>
        srv().post(`/api/v1/pos/device${path}`).set("X-Pos-Device-Token", t).send(body),
    };
  };

  /** A sale as the register builds it, priced with the same engine. */
  const sale = (
    lines: { quantity: number; unit_price_minor: number; discount_minor?: number }[],
    tenders: (total: number) => object[],
    cart_discount_minor = 0,
  ) => {
    const t = computeTotals({
      lines: lines.map((l, i) => ({ key: String(i), ...l, requires_shipping: false })),
      line_discounts: lines.map((l) => l.discount_minor ?? 0),
      discount_minor: cart_discount_minor,
      shipping_minor: 0,
      tax: { ...boot.tax, tax_shipping: false },
    });
    const client_id = randomUUID();
    return {
      type: "sale",
      data: {
        client_id,
        shift_client_id: shift,
        staff_id: adminUserId,
        receipt_number: `${boot.device.receipt_prefix}-${client_id.slice(0, 6)}`,
        sold_at: new Date().toISOString(),
        lines: lines.map((l) => ({
          variant_id: variantId,
          product_title: `Chai cup ${RUN}`,
          quantity: l.quantity,
          unit_price_minor: l.unit_price_minor,
          discount_minor: l.discount_minor ?? 0,
        })),
        cart_discount_minor,
        subtotal_minor: t.subtotal_minor,
        discount_minor: t.discount_minor,
        tax_minor: t.tax_minor,
        total_minor: t.total_minor,
        tenders: tenders(t.total_minor),
      },
    };
  };

  const shopStock = async () =>
    (
      await prisma.inventoryLevel.findUniqueOrThrow({
        where: { variant_id_location_id: { variant_id: variantId, location_id: shopId } },
      })
    ).on_hand;

  beforeAll(async () => {
    app = await createTestApp();
    admin = api(app, await login(app, "admin@cartforge.test"), MAIN);
    catalogMgr = api(app, await login(app, "catalog@cartforge.test"), MAIN);
    ownerSecond = api(app, await login(app, "owner@cartforge.test"), SECOND);
    adminUserId = (
      await prisma.user.findUniqueOrThrow({ where: { email: "admin@cartforge.test" } })
    ).id;
    const product = await admin
      .post("/products", {
        title: `Chai cup ${RUN}`,
        price_minor: 500,
        inventory_quantity: 10,
        status: "active",
      })
      .expect(201);
    variantId = product.body.data.variants[0].id;
    await admin.post(`/products/${product.body.data.id}/publish`).expect(200);
    const shop = await admin.post("/inventory/locations", { name: `POS shop ${RUN}` }).expect(201);
    shopId = shop.body.data.id;
    const main = (await admin.get("/inventory/locations").expect(200)).body.data[0];
    await admin
      .post("/inventory/transfers", {
        from_location_id: main.id,
        to_location_id: shopId,
        items: [{ variant_id: variantId, quantity: 6 }],
      })
      .expect(201);
  });
  afterAll(async () => {
    await prisma.posRegister.updateMany({ where: { code: CODE }, data: { status: "archived" } });
    await prisma.$disconnect();
    await app.close();
  });

  describe("admin", () => {
    it("adds a register at a shop; codes are unique per store", async () => {
      const res = await admin
        .post("/pos/registers", {
          name: `Counter ${RUN}`,
          location_id: shopId,
          code: CODE.toLowerCase(),
          receipt_footer: "Thank you!",
          wallet_details: { jazzcash: "03001234567", account_title: "Chai House" },
          default_float_minor: 5000,
        })
        .expect(201);
      registerId = res.body.data.id;
      expect(res.body.data).toMatchObject({
        code: CODE,
        location: { id: shopId },
        tenders: ["cash", "card", "wallet"],
        devices: [],
      });
      const dup = await admin
        .post("/pos/registers", { name: "Other", location_id: shopId, code: CODE })
        .expect(409);
      expect(dup.body.error.code).toBe("POS_REGISTER_CODE_TAKEN");
    });

    it("is for people with pos.manage only, and per store", async () => {
      await catalogMgr.get("/pos/registers").expect(403);
      await ownerSecond.get(`/pos/registers/${registerId}`).expect(404);
    });

    it("sets a staff PIN; weak PINs and non-members are refused", async () => {
      const weak = await admin.put("/pos/staff", { user_id: adminUserId, pin: "1234" }).expect(422);
      expect(weak.body.error.fields[0].path).toBe("pin");
      await admin.put("/pos/staff", { user_id: randomUUID(), pin: "4821" }).expect(422);
      const res = await admin.put("/pos/staff", { user_id: adminUserId, pin: "4821" }).expect(200);
      expect(res.body.data).toMatchObject({ has_pin: true, can_sell: true, register_ids: [] });
    });
  });

  describe("pairing", () => {
    it("pairs a device once with a one-time code", async () => {
      const code = (await admin.post(`/pos/registers/${registerId}/pairing-code`).expect(201)).body
        .data.code as string;
      expect(code).toMatch(/^[2-9A-HJKMNP-Z]{8}$/);
      const res = await request(app.getHttpServer())
        .post("/api/v1/pos/device/pair")
        .send({ code: `${code.slice(0, 4)}-${code.slice(4).toLowerCase()}`, label: "Front iPad" })
        .expect(201);
      token = res.body.data.token;
      boot = res.body.data.bootstrap;
      expect(boot).toMatchObject({
        device: { label: "Front iPad", receipt_prefix: `${CODE}-1` },
        register: { id: registerId, default_float_minor: 5000, receipt_footer: "Thank you!" },
        location: { id: shopId },
        store: { id: MAIN },
      });
      const me = boot.staff.find((s) => s.id === adminUserId)!;
      expect(me).toMatchObject({ can_discount: true, can_cash_drawer: true });
      expect(me.pin_hash).toMatch(/^pbkdf2-sha256\$/);

      const again = await request(app.getHttpServer())
        .post("/api/v1/pos/device/pair")
        .send({ code })
        .expect(422);
      expect(again.body.error.code).toBe("POS_PAIRING_CODE_INVALID");

      const reg = await admin.get(`/pos/registers/${registerId}`).expect(200);
      expect(reg.body.data.devices).toEqual([
        expect.objectContaining({ label: "Front iPad", receipt_prefix: `${CODE}-1` }),
      ]);
    });

    it("refuses requests without a valid device token", async () => {
      await device().get("/bootstrap", "not-a-real-token-at-all-000").expect(401);
      await request(app.getHttpServer()).get("/api/v1/pos/device/catalog").expect(401);
    });

    it("serves the catalog with stock at the register's shop", async () => {
      const res = await device().get("/catalog").expect(200);
      expect(res.body.data.full).toBe(true);
      expect(
        res.body.data.items.find((i: { variant_id: string }) => i.variant_id === variantId),
      ).toMatchObject({
        product_title: `Chai cup ${RUN}`,
        variant_title: "",
        price_minor: 500,
        tracked: true,
        available: 6,
      });
    });
  });

  describe("sync", () => {
    it("records a shift, a cash sale and a split sale, once each", async () => {
      const cash = sale([{ quantity: 2, unit_price_minor: 500 }], (total) => [
        { kind: "cash", amount_minor: total, tendered_minor: total + 1000 },
      ]);
      const split = sale([{ quantity: 1, unit_price_minor: 500 }], (total) => [
        { kind: "cash", amount_minor: 200 },
        { kind: "card", amount_minor: total - 200, reference: "slip 0042" },
      ]);
      const events = [
        {
          type: "shift_open",
          data: {
            client_id: shift,
            staff_id: adminUserId,
            opened_at: new Date().toISOString(),
            opening_float_minor: 5000,
          },
        },
        cash,
        split,
      ];
      const res = await device().post("/sync", { events }).expect(200);
      expect(res.body.data.results.map((r: { status: string }) => r.status)).toEqual([
        "ok",
        "ok",
        "ok",
      ]);
      const number = res.body.data.results[1].order_number;

      const order = await prisma.order.findFirstOrThrow({
        where: { store_id: MAIN, number },
        include: { payments: true, items: true, fulfillments: true },
      });
      expect(order).toMatchObject({
        source: "pos",
        status: "completed",
        payment_status: "paid",
        fulfillment_status: "fulfilled",
        location_id: shopId,
        pos_register_id: registerId,
        staff_id: adminUserId,
        receipt_number: cash.data.receipt_number,
        payment_method: "pos_cash",
      });
      expect(order.payments).toEqual([
        expect.objectContaining({ provider: "pos_cash", status: "paid", change_minor: 1000n }),
      ]);
      expect(order.items[0]).toMatchObject({ quantity: 2, unit_price_minor: 500n });
      expect(order.fulfillments).toHaveLength(1);

      // The admin sees where, by whom and how it was paid.
      const detail = (await admin.get(`/orders/${order.id}`).expect(200)).body.data;
      expect(detail).toMatchObject({
        source: "pos",
        pos: {
          register: { id: registerId },
          location: { id: shopId },
          staff: "Adam Admin",
          receipt_number: cash.data.receipt_number,
        },
        payments: [expect.objectContaining({ provider: "pos_cash", change_minor: 1000 })],
      });
      const listed = await admin.get(`/orders?source=pos&q=${number}`).expect(200);
      expect(listed.body.data).toEqual([expect.objectContaining({ number, source: "pos" })]);

      const splitOrder = await prisma.order.findFirstOrThrow({
        where: { store_id: MAIN, client_id: split.data.client_id },
        include: { payments: { orderBy: { amount_minor: "asc" } } },
      });
      expect(splitOrder.payment_method).toBe("pos_split");
      expect(splitOrder.payments.map((p) => [p.provider, p.provider_reference])).toEqual(
        expect.arrayContaining([
          ["pos_cash", null],
          ["pos_card", "slip 0042"],
        ]),
      );

      // Stock left the shop only.
      expect(await shopStock()).toBe(3);

      // Sending the same events again (the register didn't hear back) changes nothing.
      const replay = await device().post("/sync", { events }).expect(200);
      expect(replay.body.data.results.map((r: { status: string }) => r.status)).toEqual([
        "duplicate",
        "duplicate",
        "duplicate",
      ]);
      expect(replay.body.data.results[1].order_number).toBe(number);
      expect(await shopStock()).toBe(3);
    });

    it("accepts an offline sale beyond stock and at an old price, and flags both", async () => {
      const s = sale([{ quantity: 5, unit_price_minor: 450 }], (total) => [
        { kind: "wallet", amount_minor: total, reference: "JC-998877" },
      ]);
      const res = await device()
        .post("/sync", { events: [s] })
        .expect(200);
      expect(res.body.data.results[0].status).toBe("ok");
      expect(await shopStock()).toBe(-2);
      const flags = await admin.get("/pos/flags").expect(200);
      const mine = flags.body.data.filter(
        (f: { order: { receipt_number: string } | null }) =>
          f.order?.receipt_number === s.data.receipt_number,
      );
      expect(mine.map((f: { kind: string }) => f.kind).sort()).toEqual([
        "negative_stock",
        "price_changed",
      ]);
      expect(mine[0].register).toMatchObject({ id: registerId });
      await admin.post(`/pos/flags/${mine[0].id}/resolve`).expect(204);
      const open = await admin.get("/pos/flags").expect(200);
      expect(open.body.data.map((f: { id: string }) => f.id)).not.toContain(mine[0].id);
    });

    it("flags a sale whose total doesn't add up, but keeps what was charged", async () => {
      const s = sale([{ quantity: 1, unit_price_minor: 500 }], (total) => [
        { kind: "cash", amount_minor: total - 1 },
      ]);
      s.data.total_minor -= 1;
      await device()
        .post("/sync", { events: [s] })
        .expect(200);
      const order = await prisma.order.findFirstOrThrow({
        where: { store_id: MAIN, client_id: s.data.client_id },
      });
      expect(Number(order.total_minor)).toBe(s.data.total_minor);
      const flag = await prisma.posSyncFlag.findFirstOrThrow({ where: { order_id: order.id } });
      expect(flag.kind).toBe("total_mismatch");
    });

    it("refuses a sale whose tenders don't cover the total", async () => {
      const s = sale([{ quantity: 1, unit_price_minor: 500 }], () => [
        { kind: "cash", amount_minor: 1 },
      ]);
      await device()
        .post("/sync", { events: [s] })
        .expect(422);
    });

    it("closes the shift with the expected cash and the difference", async () => {
      await device()
        .post("/sync", {
          events: [
            {
              type: "cash_movement",
              data: {
                client_id: randomUUID(),
                shift_client_id: shift,
                staff_id: adminUserId,
                kind: "cash_out",
                amount_minor: 300,
                reason: "Milk",
                occurred_at: new Date().toISOString(),
              },
            },
            {
              type: "shift_close",
              data: {
                client_id: shift,
                staff_id: adminUserId,
                closed_at: new Date().toISOString(),
                counted_cash_minor: 0,
              },
            },
          ],
        })
        .expect(200);
      const closed = await prisma.posShift.findFirstOrThrow({
        where: { store_id: MAIN, client_id: shift },
      });
      const cashKept = await prisma.payment.aggregate({
        where: { provider: "pos_cash", order: { pos_shift_id: closed.id } },
        _sum: { amount_minor: true },
      });
      const expected = 5000n + (cashKept._sum.amount_minor ?? 0n) - 300n;
      expect(closed).toMatchObject({
        status: "closed",
        expected_cash_minor: expected,
        counted_cash_minor: 0n,
        difference_minor: -expected,
      });
    });
  });

  describe("catalog changes", () => {
    it("sends only what changed, and what stopped being for sale", async () => {
      const first = (await device().get("/catalog").expect(200)).body.data;
      await admin.patch(`/variants/${variantId}`, { price_minor: 550 }).expect(200);
      const delta = (
        await device()
          .get(`/catalog?since=${encodeURIComponent(first.server_time)}`)
          .expect(200)
      ).body.data;
      expect(delta.full).toBe(false);
      expect(delta.items.map((i: { variant_id: string }) => i.variant_id)).toContain(variantId);
      expect(
        delta.items.find((i: { variant_id: string }) => i.variant_id === variantId),
      ).toMatchObject({ price_minor: 550 });

      const product = await prisma.productVariant.findUniqueOrThrow({ where: { id: variantId } });
      await admin.post(`/products/${product.product_id}/archive`).expect(200);
      const gone = (
        await device()
          .get(`/catalog?since=${encodeURIComponent(delta.server_time)}`)
          .expect(200)
      ).body.data;
      expect(gone.removed).toContain(variantId);
    });
  });

  describe("revoking", () => {
    it("signs the device out for good", async () => {
      const reg = await admin.get(`/pos/registers/${registerId}`).expect(200);
      await admin.post(`/pos/devices/${reg.body.data.devices[0].id}/revoke`).expect(204);
      const res = await device().get("/bootstrap").expect(401);
      expect(res.body.error.code).toBe("POS_DEVICE_UNAUTHORIZED");
    });
  });
});
