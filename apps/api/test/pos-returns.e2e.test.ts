import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN = SEED_STORES.main.id;
const CODE = `Q${RUN.slice(-5)
  .toUpperCase()
  .replace(/[^A-Z0-9]/g, "X")}`;

/** POS-2: customers at the till and returns (docs/POS.md §7). */
describe("point of sale: customers and returns (POS-2)", () => {
  let app: INestApplication;
  let admin: ReturnType<typeof api>;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  let token: string;
  let shopId: string;
  let variantId: string;
  let staffId: string;
  const shift = randomUUID();
  const saleId = randomUUID();

  const dev = () => ({
    get: (path: string) =>
      request(app.getHttpServer())
        .get(`/api/v1/pos/device${path}`)
        .set("X-Pos-Device-Token", token),
    post: (path: string, body: object) =>
      request(app.getHttpServer())
        .post(`/api/v1/pos/device${path}`)
        .set("X-Pos-Device-Token", token)
        .send(body),
  });
  const shopStock = async () =>
    (
      await prisma.inventoryLevel.findUniqueOrThrow({
        where: { variant_id_location_id: { variant_id: variantId, location_id: shopId } },
      })
    ).on_hand;
  const sync = async (events: object[]) =>
    (await dev().post("/sync", { events }).expect(200)).body.data.results as {
      status: string;
      order_number?: string;
      error?: string;
    }[];
  const ret = (over: Record<string, unknown> = {}) => ({
    type: "return",
    data: {
      client_id: randomUUID(),
      shift_client_id: shift,
      staff_id: staffId,
      order_client_id: saleId,
      receipt_number: `R-${randomUUID().slice(0, 6)}`,
      returned_at: new Date().toISOString(),
      lines: [{ variant_id: variantId, product_title: `Mug ${RUN}`, quantity: 1 }],
      refund: { kind: "cash", amount_minor: 400 },
      reason: "Chipped",
      ...over,
    },
  });

  beforeAll(async () => {
    app = await createTestApp();
    admin = api(app, await login(app, "admin@cartforge.test"), MAIN);
    staffId = (await prisma.user.findUniqueOrThrow({ where: { email: "admin@cartforge.test" } }))
      .id;
    const product = await admin
      .post("/products", { title: `Mug ${RUN}`, price_minor: 400, inventory_quantity: 10 })
      .expect(201);
    variantId = product.body.data.variants[0].id;
    await admin.post(`/products/${product.body.data.id}/publish`).expect(200);
    shopId = (await admin.post("/inventory/locations", { name: `Returns shop ${RUN}` }).expect(201))
      .body.data.id;
    const main = (await admin.get("/inventory/locations").expect(200)).body.data[0];
    await admin
      .post("/inventory/transfers", {
        from_location_id: main.id,
        to_location_id: shopId,
        items: [{ variant_id: variantId, quantity: 5 }],
      })
      .expect(201);
    const reg = await admin
      .post("/pos/registers", { name: `Returns ${RUN}`, location_id: shopId, code: CODE })
      .expect(201);
    await admin.put("/pos/staff", { user_id: staffId, pin: "4826" }).expect(200);
    const code = (await admin.post(`/pos/registers/${reg.body.data.id}/pairing-code`).expect(201))
      .body.data.code;
    token = (await request(app.getHttpServer()).post("/api/v1/pos/device/pair").send({ code })).body
      .data.token;
  });
  afterAll(async () => {
    await prisma.posRegister.updateMany({ where: { code: CODE }, data: { status: "archived" } });
    await prisma.$disconnect();
    await app.close();
  });

  describe("customers at the till", () => {
    it("adds a phone-only customer, finds them by digits, and doesn't duplicate", async () => {
      const phone = `0300 ${RUN.slice(-7).replace(/\D/g, "7").padStart(7, "7")}`;
      const res = await dev().post("/customers", { first_name: "Sana", phone }).expect(201);
      expect(res.body.data).toMatchObject({ name: "Sana", phone, email: null });
      const again = await dev()
        .post("/customers", { phone: phone.replace(/\s/g, "-") })
        .expect(201);
      expect(again.body.data.id).toBe(res.body.data.id);
      const found = await dev().get(`/customers?q=${encodeURIComponent(phone.replace(/\D/g, ""))}`);
      expect(found.body.data.map((c: { id: string }) => c.id)).toContain(res.body.data.id);
      await dev().post("/customers", { first_name: "Nobody" }).expect(422);
    });
  });

  describe("returns", () => {
    let orderNumber: string;
    let receipt: string;

    it("sells 3 to a new customer added offline", async () => {
      receipt = `${CODE}-1-${RUN.slice(-6)}`;
      const [open, sale] = await sync([
        {
          type: "shift_open",
          data: {
            client_id: shift,
            staff_id: staffId,
            opened_at: new Date().toISOString(),
            opening_float_minor: 1000,
          },
        },
        {
          type: "sale",
          data: {
            client_id: saleId,
            shift_client_id: shift,
            staff_id: staffId,
            receipt_number: receipt,
            sold_at: new Date().toISOString(),
            lines: [
              {
                variant_id: variantId,
                product_title: `Mug ${RUN}`,
                quantity: 3,
                unit_price_minor: 400,
              },
            ],
            subtotal_minor: 1200,
            discount_minor: 0,
            tax_minor: 0,
            total_minor: 1200,
            tenders: [{ kind: "cash", amount_minor: 1200 }],
            customer_new: { first_name: "Bilal", email: `bilal-${RUN}@example.com` },
          },
        },
      ]);
      expect([open!.status, sale!.status]).toEqual(["ok", "ok"]);
      orderNumber = sale!.order_number!;
      const order = await prisma.order.findFirstOrThrow({
        where: { store_id: MAIN, client_id: saleId },
        include: { customer: true },
      });
      expect(order.customer).toMatchObject({
        first_name: "Bilal",
        email: `bilal-${RUN}@example.com`,
      });
      expect(await shopStock()).toBe(2);
    });

    it("finds the sale by receipt or order number", async () => {
      for (const q of [receipt.toLowerCase(), `#${orderNumber}`]) {
        const res = await dev()
          .get(`/orders?receipt=${encodeURIComponent(q)}`)
          .expect(200);
        expect(res.body.data).toMatchObject({
          client_id: saleId,
          total_minor: 1200,
          lines: [{ variant_id: variantId, quantity: 3, returned: 0 }],
          paid_with: [{ kind: "cash", amount_minor: 1200 }],
        });
      }
      await dev().get("/orders?receipt=NOPE-0").expect(404);
    });

    it("returns one item: refund in cash, back on the shop's shelf, once", async () => {
      const r = ret();
      expect((await sync([r]))[0]!.status).toBe("ok");
      expect((await sync([r]))[0]!.status).toBe("duplicate");
      expect(await shopStock()).toBe(3);
      const refund = await prisma.refund.findFirstOrThrow({
        where: { store_id: MAIN, client_id: r.data.client_id as string },
        include: { items: true },
      });
      expect(refund).toMatchObject({ method: "pos_cash", amount_minor: 400n, location_id: shopId });
      expect(refund.items).toEqual([expect.objectContaining({ quantity: 1, restocked: true })]);
      const detail = (await admin.get(`/orders?q=${orderNumber}`).expect(200)).body.data[0];
      expect(detail.payment_status).toBe("partially_refunded");
      const lookup = await dev().get(`/orders?receipt=${receipt}`).expect(200);
      expect(lookup.body.data.lines[0].returned).toBe(1);
    });

    it("keeps a damaged return off the shelf, and refunds by card", async () => {
      await sync([
        ret({
          lines: [{ variant_id: variantId, product_title: "x", quantity: 1, restock: false }],
          refund: { kind: "card", amount_minor: 400, reference: "slip 9" },
        }),
      ]);
      expect(await shopStock()).toBe(3);
    });

    it("refunds only what's left when two registers return the same item, and flags it", async () => {
      const r = ret({
        lines: [{ variant_id: variantId, product_title: `Mug ${RUN}`, quantity: 2 }],
        refund: { kind: "cash", amount_minor: 800 },
      });
      expect((await sync([r]))[0]!.status).toBe("ok");
      const order = await prisma.order.findFirstOrThrow({
        where: { store_id: MAIN, client_id: saleId },
      });
      expect(order).toMatchObject({
        refunded_minor: 1200n,
        payment_status: "refunded",
        status: "refunded",
      });
      const flags = await prisma.posSyncFlag.findMany({
        where: { order_id: order.id, kind: "return_over_limit" },
      });
      expect(flags.length).toBeGreaterThan(0);
    });

    it("waits for a sale that hasn't arrived yet", async () => {
      const [res] = await sync([ret({ order_client_id: randomUUID() })]);
      expect(res).toMatchObject({
        status: "rejected",
        error: expect.stringMatching(/isn't on the server yet/),
      });
    });

    it("takes cash refunds out of the shift's expected cash", async () => {
      await sync([
        {
          type: "shift_close",
          data: {
            client_id: shift,
            staff_id: staffId,
            closed_at: new Date().toISOString(),
            counted_cash_minor: 1000,
          },
        },
      ]);
      const s = await prisma.posShift.findFirstOrThrow({
        where: { store_id: MAIN, client_id: shift },
      });
      // 1000 float + 1200 cash sale − 400 − 400 cash refunds (the second capped to what was left)
      expect(s.expected_cash_minor).toBe(1400n);
    });
  });

  describe("store discounts at the register", () => {
    it("sends live codes to the register, records the one used and counts it", async () => {
      const code = `POS${RUN.slice(-6)
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, "X")}`;
      const d = await admin
        .post("/discounts", {
          title: `Till 10% ${RUN}`,
          method: "code",
          code,
          kind: "order",
          value_type: "percent",
          value: 1000,
          usage_limit: 1,
        })
        .expect(201);
      const boot = (await dev().get("/bootstrap").expect(200)).body.data;
      expect(boot.discounts).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: d.body.data.id, code, value: 1000 }),
        ]),
      );
      const cat = (await dev().get("/catalog").expect(200)).body.data;
      expect(
        cat.items.find((i: { variant_id: string }) => i.variant_id === variantId),
      ).toMatchObject({
        option_values: [],
        collection_ids: [],
      });

      const sale = (clientId: string) => ({
        type: "sale",
        data: {
          client_id: clientId,
          shift_client_id: randomUUID(),
          staff_id: staffId,
          receipt_number: `D-${clientId.slice(0, 6)}`,
          sold_at: new Date().toISOString(),
          lines: [
            {
              variant_id: variantId,
              product_title: `Mug ${RUN}`,
              quantity: 1,
              unit_price_minor: 400,
            },
          ],
          cart_discount_minor: 40,
          subtotal_minor: 400,
          discount_minor: 40,
          tax_minor: 0,
          total_minor: 360,
          tenders: [{ kind: "cash", amount_minor: 360 }],
          applied_discounts: [{ id: d.body.data.id, amount_minor: 40 }],
        },
      });
      const first = randomUUID();
      const second = randomUUID();
      await sync([sale(first), sale(second)]);
      const order = await prisma.order.findFirstOrThrow({
        where: { store_id: MAIN, client_id: first },
      });
      expect(order.discounts).toEqual([
        expect.objectContaining({ id: d.body.data.id, code, amount_minor: 40, kind: "order" }),
      ]);
      const after = await prisma.discount.findUniqueOrThrow({ where: { id: d.body.data.id } });
      expect(after.used_count).toBe(1); // the limit; the second use is recorded and flagged
      // Limit 1, used twice by registers offline: the second sale stands, flagged.
      const o2 = await prisma.order.findFirstOrThrow({
        where: { store_id: MAIN, client_id: second },
      });
      expect(
        await prisma.posSyncFlag.count({ where: { order_id: o2.id, kind: "discount_over_limit" } }),
      ).toBe(1);
      // Used up: no longer sent to registers.
      const boot2 = (await dev().get("/bootstrap").expect(200)).body.data;
      expect(boot2.discounts.map((x: { id: string }) => x.id)).not.toContain(d.body.data.id);
    });
  });

  describe("voids and approvals", () => {
    it("keeps a voided sale and a manager approval in the activity list, once", async () => {
      const voided = {
        type: "audit",
        data: {
          client_id: randomUUID(),
          staff_id: staffId,
          action: "void_sale",
          reason: "Customer changed their mind",
          amount_minor: 1200,
          items: 3,
          occurred_at: new Date().toISOString(),
        },
      };
      const approved = {
        type: "audit",
        data: {
          client_id: randomUUID(),
          staff_id: staffId,
          action: "discount_approved",
          approved_by: staffId,
          amount_minor: 500,
          occurred_at: new Date().toISOString(),
        },
      };
      expect((await sync([voided, approved])).map((r) => r.status)).toEqual(["ok", "ok"]);
      expect((await sync([voided]))[0]!.status).toBe("duplicate");
      const list = (await admin.get("/pos/activity").expect(200)).body.data;
      expect(list).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            action: "void_sale",
            staff: "Adam Admin",
            reason: "Customer changed their mind",
            amount_minor: 1200,
            items: 3,
            register: expect.objectContaining({ name: `Returns ${RUN}` }),
          }),
          expect.objectContaining({ action: "discount_approved", approved_by: "Adam Admin" }),
        ]),
      );
    });
  });
});
