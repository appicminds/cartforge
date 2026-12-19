import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN = SEED_STORES.main.id;
const SECOND = SEED_STORES.second.id;

const US = {
  first_name: "Ada",
  last_name: "Lovelace",
  address1: "1 Analytical Way",
  city: "Springfield",
  region: "IL",
  postal_code: "62701",
  country: "US",
};

/**
 * Next 4 — cart, checkout and order creation (PRD §13.1–13.3, INV-003/004,
 * BE-009). Real database and Redis; amounts are always computed server-side.
 */
describe("cart and checkout (Next 4)", () => {
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  let ordersStaff: ReturnType<typeof api>;
  let catalogStaff: ReturnType<typeof api>;
  let otherOwner: ReturnType<typeof api>;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  let standard: { id: string };
  let express: { id: string };

  const shop = (store = MAIN) => {
    let token = "";
    const call = (method: "get" | "post" | "patch" | "delete", path: string) => {
      const agent = request(app.getHttpServer());
      const r = agent[method](`/api/v1/storefront${path}`).set("X-Store-Id", store);
      return token ? r.set("X-Cart-Token", token) : r;
    };
    return {
      get token() {
        return token;
      },
      async start() {
        const res = await call("post", "/cart").expect(201);
        token = res.body.data.token;
        return res.body.data.cart;
      },
      get: (p: string) => call("get", p),
      post: (p: string, body: object = {}) => call("post", p).send(body),
      patch: (p: string, body: object) => call("patch", p).send(body),
      delete: (p: string) => call("delete", p),
      complete: (key: string | null, body: object = {}) => {
        const r = call("post", "/checkout/complete");
        return (key ? r.set("Idempotency-Key", key) : r).send(body);
      },
    };
  };

  const product = async (title: string, over: object = {}) => {
    const p = (
      await owner
        .post("/products", {
          title: `${title} ${RUN}`,
          price_minor: 2000,
          status: "active",
          inventory_quantity: 10,
          ...over,
        })
        .expect(201)
    ).body.data;
    return { ...p, variant_id: p.variants[0].id as string };
  };

  const level = async (variantId: string) =>
    prisma.inventoryLevel.findFirstOrThrow({ where: { variant_id: variantId } });

  beforeAll(async () => {
    app = await createTestApp();
    owner = api(app, await login(app, "owner@cartforge.test"), MAIN);
    ordersStaff = api(app, await login(app, "orders@cartforge.test"), MAIN);
    catalogStaff = api(app, await login(app, "catalog@cartforge.test"), MAIN);
    otherOwner = api(app, await login(app, "other@cartforge.test"), SECOND);
    await owner
      .put("/settings/checkout", {
        tax_rate_bps: 1000,
        tax_label: "Sales tax",
        prices_include_tax: false,
        tax_shipping: false,
        phone: "optional",
        reservation_minutes: 15,
        terms_required: true,
        terms_label: "I accept the terms",
        terms_url: "/pages/terms",
        custom_fields: [
          {
            key: "delivery",
            label: "Delivery window",
            type: "select",
            required: true,
            options: ["Morning", "Afternoon"],
          },
          { key: "gift_note", label: "Gift note", type: "textarea" },
        ],
        cod_enabled: true,
        cod_instructions: "Have exact change ready.",
        bank_transfer_enabled: true,
        bank_transfer_instructions: "IBAN DE00 1234",
      })
      .expect(200);
    // Clean slate for this store's shipping methods.
    await prisma.shippingMethod.deleteMany({ where: { store_id: MAIN } });
    standard = (
      await owner
        .post("/shipping-methods", {
          name: "Standard",
          price_minor: 500,
          free_over_minor: 10000,
          countries: ["US", "CA"],
        })
        .expect(201)
    ).body.data;
    express = (
      await owner
        .post("/shipping-methods", { name: "Express", price_minor: 1500, countries: ["US"] })
        .expect(201)
    ).body.data;
  });

  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  describe("settings", () => {
    it("validates and protects checkout settings and shipping methods", async () => {
      const bad = await owner
        .put("/settings/checkout", { bank_transfer_enabled: true, bank_transfer_instructions: "" })
        .expect(422);
      expect(bad.body.error.fields[0].path).toBe("bank_transfer_instructions");
      await catalogStaff.put("/settings/checkout", {}).expect(403);
      await catalogStaff.post("/shipping-methods", { name: "X", price_minor: 1 }).expect(403);
      await owner.post("/shipping-methods", { name: "", price_minor: -1 }).expect(422);
      await otherOwner.patch(`/shipping-methods/${standard.id}`, { name: "Hijack" }).expect(404);
      const list = (await ordersStaff.get("/shipping-methods").expect(200)).body.data;
      expect(list.map((m: { name: string }) => m.name)).toEqual(["Standard", "Express"]);
    });
  });

  describe("cart", () => {
    it("rejects unknown tokens and foreign or unpublished items", async () => {
      await request(app.getHttpServer())
        .get("/api/v1/storefront/cart")
        .set("X-Store-Id", MAIN)
        .set("X-Cart-Token", "x".repeat(43))
        .expect(404);
      const s = shop();
      await s.start();
      const draft = (
        await owner.post("/products", { title: `Draft ${RUN}`, price_minor: 100 }).expect(201)
      ).body.data;
      await s.post("/cart/lines", { variant_id: draft.variants[0].id }).expect(422);
      const foreign = (
        await otherOwner
          .post("/products", { title: `Foreign ${RUN}`, price_minor: 100, status: "active" })
          .expect(201)
      ).body.data;
      await s.post("/cart/lines", { variant_id: foreign.variants[0].id }).expect(422);
      // A cart belongs to one store.
      await request(app.getHttpServer())
        .get("/api/v1/storefront/cart")
        .set("X-Store-Id", SECOND)
        .set("X-Cart-Token", s.token)
        .expect(404);
    });

    it("merges quantities, caps them at stock and never trusts client prices", async () => {
      const p = await product("Teapot", { inventory_quantity: 3 });
      const s = shop();
      await s.start();
      await s.post("/cart/lines", { variant_id: p.variant_id, quantity: 2 }).expect(201);
      const res = await s
        .post("/cart/lines", { variant_id: p.variant_id, quantity: 2 })
        .expect(201);
      expect(res.body.data.lines[0]).toMatchObject({
        quantity: 3,
        unit_price_minor: 2000,
        max_quantity: 3,
      });
      expect(res.body.data.notices[0]).toMatchObject({ kind: "quantity_reduced" });
      await s
        .post("/cart/lines", { variant_id: p.variant_id, quantity: 1, price_minor: 1 })
        .expect(422); // unknown fields are rejected outright
    });

    it("reports price changes once and drops items that stop being sold", async () => {
      const a = await product("Kettle");
      const b = await product("Toaster");
      const s = shop();
      await s.start();
      await s.post("/cart/lines", { variant_id: a.variant_id }).expect(201);
      await s.post("/cart/lines", { variant_id: b.variant_id }).expect(201);
      await owner.patch(`/products/${a.id}`, { price_minor: 2500 }).expect(200);
      await owner.post(`/products/${b.id}/archive`).expect(200);
      const first = (await s.get("/cart").expect(200)).body.data;
      expect(first.notices.map((n: { kind: string }) => n.kind).sort()).toEqual([
        "price_changed",
        "removed_unavailable",
      ]);
      expect(
        first.notices.find((n: { kind: string }) => n.kind === "price_changed").message,
      ).toContain("from $20.00 to $25.00");
      expect(first.lines).toHaveLength(1);
      expect(first.subtotal_minor).toBe(2500);
      const again = (await s.get("/cart").expect(200)).body.data;
      expect(again.notices).toEqual([]);
    });

    it("updates and removes lines", async () => {
      const p = await product("Mug");
      const s = shop();
      await s.start();
      const line = (await s.post("/cart/lines", { variant_id: p.variant_id }).expect(201)).body.data
        .lines[0];
      expect(
        (await s.patch(`/cart/lines/${line.id}`, { quantity: 4 }).expect(200)).body.data,
      ).toMatchObject({
        item_count: 4,
        subtotal_minor: 8000,
      });
      expect((await s.delete(`/cart/lines/${line.id}`).expect(200)).body.data.lines).toEqual([]);
      await s.delete(`/cart/lines/${line.id}`).expect(404);
      await s.post("/checkout").expect(422); // empty cart can't check out
    });
  });

  describe("checkout", () => {
    it("walks through checkout with server-computed totals and places one order", async () => {
      const p = await product("Lamp", { price_minor: 4550, inventory_quantity: 5 });
      const s = shop();
      await s.start();
      await s.post("/cart/lines", { variant_id: p.variant_id, quantity: 2 }).expect(201);

      // Opening checkout holds stock.
      let view = (await s.post("/checkout").expect(200)).body.data;
      expect((await level(p.variant_id)).reserved).toBe(2);
      expect(view.missing).toEqual(
        expect.arrayContaining([
          "email",
          "shipping_address",
          "payment_method",
          "custom_fields",
          "terms",
        ]),
      );
      expect(view.reserved_until).toEqual(expect.any(String));

      // Validation and destination rules.
      const badAddr = await s
        .patch("/checkout", { shipping_address: { ...US, postal_code: "" } })
        .expect(422);
      expect(badAddr.body.error.fields.map((f: { path: string }) => f.path)).toContain(
        "shipping_address.postal_code",
      );
      const fr = await s
        .patch("/checkout", {
          shipping_address: { ...US, country: "FR", region: null, postal_code: "75001" },
        })
        .expect(422);
      expect(fr.body.error.fields[0].path).toBe("shipping_address.country");

      view = (
        await s.patch("/checkout", { email: "ADA@Example.com ", shipping_address: US }).expect(200)
      ).body.data;
      expect(view.email).toBe("ada@example.com");
      expect(view.shipping_options.map((o: { name: string }) => o.name)).toEqual([
        "Standard",
        "Express",
      ]);
      expect(view.totals.shipping_minor).toBeNull();

      await s.patch("/checkout", { payment_method: "crypto" }).expect(422);
      await s.patch("/checkout", { custom_fields: { delivery: "Midnight" } }).expect(422);
      view = (
        await s
          .patch("/checkout", {
            shipping_method_id: express.id,
            payment_method: "bank_transfer",
            custom_fields: { delivery: "Morning", gift_note: "Happy birthday" },
            terms_accepted: true,
          })
          .expect(200)
      ).body.data;
      // 2 × 45.50 = 91.00; express 15.00; 10% tax on goods only = 9.10 → 115.10
      expect(view.totals).toMatchObject({
        subtotal_minor: 9100,
        shipping_minor: 1500,
        tax_minor: 910,
        total_minor: 11510,
        tax_label: "Sales tax",
      });
      expect(view.missing).toEqual([]);

      // Idempotency is required; a stale expected total stops the order.
      await s.complete(null).expect(400);
      const changed = await s.complete(`k1-${RUN}`, { expected_total_minor: 999 }).expect(409);
      expect(changed.body.error.code).toBe("CHECKOUT_CHANGED");

      const placed = await s.complete(`k2-${RUN}`, { expected_total_minor: 11510 }).expect(201);
      const order = placed.body.data;
      expect(order).toMatchObject({ total_minor: 11510, currency: "USD" });
      expect(order.number).toMatch(/^\d{4,}$/);

      // Same key → same result, flagged as a replay; another key can't place a second order.
      const replay = await s.complete(`k2-${RUN}`, { expected_total_minor: 11510 }).expect(201);
      expect(replay.body.data).toEqual(order);
      expect(replay.headers["idempotent-replayed"]).toBe("true");
      const again = await s.complete(`k3-${RUN}`, {}).expect(409);
      expect(again.body.error.code).toBe("CHECKOUT_COMPLETED");
      await s.get("/cart").expect(404); // a converted cart is closed for shopping
      expect(await prisma.order.count({ where: { checkout_id: view.id } })).toBe(1);

      // Stock: holds consumed, on-hand reduced by a sale movement that points at the order.
      const lvl = await level(p.variant_id);
      expect(lvl).toMatchObject({ on_hand: 3, reserved: 0 });
      const mv = await prisma.stockMovement.findFirstOrThrow({
        where: { variant_id: p.variant_id, movement_type: "sale" },
      });
      expect(mv).toMatchObject({
        quantity_delta: -2,
        reference_type: "order",
        reference_id: order.order_id,
      });

      // Customer status page needs the secret key.
      const pub = (key: string) =>
        request(app.getHttpServer())
          .get(`/api/v1/storefront/orders/${order.order_id}`)
          .set("X-Store-Id", MAIN)
          .set("X-Order-Key", key);
      await pub("wrong-key").expect(404);
      const conf = (await pub(order.access_key).expect(200)).body.data;
      expect(conf).toMatchObject({
        number: order.number,
        payment_status: "pending",
        payment: { method: "bank_transfer", label: "Bank transfer" },
        shipping_method: { name: "Express", price_minor: 1500 },
        totals: { total_minor: 11510, tax_minor: 910, shipping_minor: 1500 },
      });
      expect(conf.payment.instructions).toContain(`order number ${order.number}`);
      expect(conf.lines[0]).toMatchObject({ quantity: 2, unit_price_minor: 4550, tax_minor: 910 });
      expect(conf.lines[0]).toHaveProperty("image");

      // Admin views.
      const list = (await ordersStaff.get(`/orders?q=${order.number}`).expect(200)).body.data;
      expect(list[0]).toMatchObject({
        number: order.number,
        item_count: 2,
        customer_name: "Ada Lovelace",
      });
      const detail = (await ordersStaff.get(`/orders/${order.order_id}`).expect(200)).body.data;
      expect(detail.custom_fields).toEqual([
        { key: "delivery", label: "Delivery window", value: "Morning" },
        { key: "gift_note", label: "Gift note", value: "Happy birthday" },
      ]);
      // (Plus the order emails, recorded as "email" events.)
      expect(
        detail.events.map((e: { type: string }) => e.type).filter((t: string) => t !== "email"),
      ).toEqual(["order.placed", "payment.pending"]);
      expect(detail.terms_accepted_at).toEqual(expect.any(String));
      await otherOwner.get(`/orders/${order.order_id}`).expect(404);
      await catalogStaff.get("/orders").expect(403);

      // Financial snapshot is immutable in the database itself.
      await expect(
        prisma.order.update({ where: { id: order.order_id }, data: { total_minor: 1n } }),
      ).rejects.toThrow(/immutable/);
      await expect(prisma.order.delete({ where: { id: order.order_id } })).rejects.toThrow();
    });

    it("keeps shopper choices per line (e.g. sheila) and copies them to the order", async () => {
      const p = await product("Abaya", { price_minor: 5000, inventory_quantity: 5 });
      const s = shop();
      await s.start();
      const sheila = (value: string) => [{ name: "Sheila", value }];
      await s
        .post("/cart/lines", {
          variant_id: p.variant_id,
          quantity: 2,
          properties: sheila("Standard"),
        })
        .expect(201);
      await s
        .post("/cart/lines", {
          variant_id: p.variant_id,
          quantity: 2,
          properties: sheila("Customized"),
        })
        .expect(201);
      // The same choice merges into its line.
      let cart = (
        await s
          .post("/cart/lines", { variant_id: p.variant_id, properties: sheila("Standard") })
          .expect(201)
      ).body.data;
      expect(
        cart.lines.map((l: { quantity: number; properties: unknown }) => [
          l.quantity,
          l.properties,
        ]),
      ).toEqual([
        [3, [{ name: "Sheila", value: "Standard" }]],
        [2, [{ name: "Sheila", value: "Customized" }]],
      ]);
      // Stock (5) is shared by both lines: nothing more fits, and the shopper is told.
      const full = (
        await s
          .post("/cart/lines", { variant_id: p.variant_id, properties: sheila("Customized") })
          .expect(201)
      ).body.data;
      expect(full.item_count).toBe(5);
      expect(full.notices[0]).toMatchObject({ kind: "quantity_reduced" });
      // Choices are checked: unique names, short values, at most five.
      await s
        .post("/cart/lines", {
          variant_id: p.variant_id,
          properties: [...sheila("A"), ...sheila("B")],
        })
        .expect(422);
      await s
        .post("/cart/lines", { variant_id: p.variant_id, properties: sheila("x".repeat(201)) })
        .expect(422);
      cart = (await s.get("/cart").expect(200)).body.data;
      expect(cart.item_count).toBe(5);

      await s.post("/checkout").expect(200);
      const ready = await s
        .patch("/checkout", {
          email: "sheila@example.com",
          shipping_address: US,
          shipping_method_id: standard.id,
          payment_method: "cod",
          custom_fields: { delivery: "Morning" },
          terms_accepted: true,
        })
        .expect(200);
      const total = ready.body.data.totals.total_minor;
      const order = (await s.complete(`sheila-${RUN}`, { expected_total_minor: total }).expect(201))
        .body.data;
      const detail = (await owner.get(`/orders/${order.order_id}`).expect(200)).body.data;
      expect(
        detail.lines.map((l: { quantity: number; properties: unknown }) => [
          l.quantity,
          l.properties,
        ]),
      ).toEqual([
        [3, [{ name: "Sheila", value: "Standard" }]],
        [2, [{ name: "Sheila", value: "Customized" }]],
      ]);
      expect((await level(p.variant_id)).on_hand).toBe(0);
    });

    it("prices add-ons server-side: fixed upgrades on the line, linked products as their own line", async () => {
      const abaya = await product("Addon abaya", { price_minor: 5000, inventory_quantity: 10 });
      const silk = await product("Silk sheila", { price_minor: 1500, inventory_quantity: 3 });
      // Only this test's product, so other tests' carts are untouched.
      const group = (
        await owner
          .post("/addons", {
            name: "Sheila",
            heading: "Choose your sheila",
            applies_to: "products",
            product_ids: [abaya.id],
            options: [
              { label: "Standard sheila", tag: "Complimentary", price_minor: 0, is_default: true },
              { label: "Customized sheila", price_minor: 700 },
              {
                label: "Silk sheila",
                kind: "product",
                price_minor: null,
                linked_variant_id: silk.variant_id,
              },
            ],
          })
          .expect(201)
      ).body.data;
      const [standardOpt, custom, linked] = group.options;
      expect(linked.linked).toMatchObject({ price_minor: 1500 });
      // Catalog staff can read; validation rejects a fixed option without a price.
      await catalogStaff.get("/addons").expect(200);
      await owner
        .post("/addons", { name: "Bad", options: [{ label: "x", price_minor: null }] })
        .expect(422);

      // The product page lists it in the shopper's currency.
      const page = (
        await request(app.getHttpServer())
          .get(`/api/v1/storefront/products/${abaya.handle}`)
          .set("X-Store-Id", MAIN)
          .expect(200)
      ).body.data;
      expect(page.addons).toHaveLength(1);
      expect(page.addons[0].options.map((o: { price_minor: number }) => o.price_minor)).toEqual([
        0, 700, 1500,
      ]);

      const s = shop();
      await s.start();
      // Nothing chosen → the default (included) option, recorded on the line.
      await s.post("/cart/lines", { variant_id: abaya.variant_id }).expect(201);
      // An upgrade costs more and is its own line.
      await s
        .post("/cart/lines", { variant_id: abaya.variant_id, addons: [custom.id] })
        .expect(201);
      // A linked product becomes a second line that follows the abaya.
      let cart = (
        await s
          .post("/cart/lines", { variant_id: abaya.variant_id, quantity: 2, addons: [linked.id] })
          .expect(201)
      ).body.data;
      const rows = cart.lines.map(
        (l: {
          unit_price_minor: number;
          quantity: number;
          properties: unknown;
          parent_line_id: string | null;
        }) => [l.unit_price_minor, l.quantity, l.properties, !!l.parent_line_id],
      );
      expect(rows).toEqual([
        [5000, 1, [{ name: "Sheila", value: "Standard sheila" }], false],
        [5700, 1, [{ name: "Sheila", value: "Customized sheila", price_minor: 700 }], false],
        [5000, 2, [], false],
        [1500, 2, [{ name: "Sheila", value: "Silk sheila" }], true],
      ]);
      expect(cart.subtotal_minor).toBe(5000 + 5700 + 10000 + 3000);
      const parent = cart.lines[2];
      const child = cart.lines[3];
      expect(child.parent_line_id).toBe(parent.id);

      // Unknown or two-per-group picks are refused; the add-on line can't be changed alone.
      await s
        .post("/cart/lines", { variant_id: abaya.variant_id, addons: [silk.variant_id] })
        .expect(422);
      await s
        .post("/cart/lines", { variant_id: abaya.variant_id, addons: [custom.id, standardOpt.id] })
        .expect(422);
      await s.patch(`/cart/lines/${child.id}`, { quantity: 1 }).expect(422);
      // The add-on follows its item; only 3 silk sheilas exist, so 4 abayas with silk can't check out.
      cart = (await s.patch(`/cart/lines/${parent.id}`, { quantity: 4 }).expect(200)).body.data;
      expect(cart.lines[3]).toMatchObject({ quantity: 4, available: false });
      expect(cart.ready).toBe(false);
      cart = (await s.patch(`/cart/lines/${parent.id}`, { quantity: 1 }).expect(200)).body.data;
      expect(cart.lines[3]).toMatchObject({ quantity: 1, available: true });

      // The merchant raises the upgrade price: the cart shows it and says so.
      await owner
        .put(`/addons/${group.id}`, {
          name: "Sheila",
          applies_to: "products",
          product_ids: [abaya.id],
          options: [
            { id: standardOpt.id, label: "Standard sheila", price_minor: 0, is_default: true },
            { id: custom.id, label: "Customized sheila", price_minor: 900 },
            {
              id: linked.id,
              label: "Silk sheila",
              kind: "product",
              price_minor: null,
              linked_variant_id: silk.variant_id,
            },
          ],
        })
        .expect(200);
      cart = (await s.get("/cart").expect(200)).body.data;
      expect(cart.lines[1].unit_price_minor).toBe(5900);
      expect(cart.notices.some((n: { kind: string }) => n.kind === "price_changed")).toBe(true);

      await s.post("/checkout").expect(200);
      const ready = await s
        .patch("/checkout", {
          email: "addons@example.com",
          shipping_address: US,
          shipping_method_id: standard.id,
          payment_method: "cod",
          custom_fields: { delivery: "Morning" },
          terms_accepted: true,
        })
        .expect(200);
      const total = ready.body.data.totals.total_minor;
      const order = (await s.complete(`addons-${RUN}`, { expected_total_minor: total }).expect(201))
        .body.data;
      const detail = (await owner.get(`/orders/${order.order_id}`).expect(200)).body.data;
      expect(detail.totals.subtotal_minor).toBe(5000 + 5900 + 5000 + 1500);
      const silkItem = detail.lines.find(
        (l: { variant_id: string }) => l.variant_id === silk.variant_id,
      );
      const abayaItem = detail.lines.find(
        (l: { variant_id: string; unit_price_minor: number; properties: unknown[] }) =>
          l.variant_id === abaya.variant_id && l.properties.length === 0,
      );
      expect(silkItem.parent_item_id).toBe(abayaItem.id);
      expect(
        detail.lines.find((l: { unit_price_minor: number }) => l.unit_price_minor === 5900)
          .properties,
      ).toEqual([{ name: "Sheila", value: "Customized sheila", price_minor: 900 }]);
      expect((await level(silk.variant_id)).on_hand).toBe(2);

      // Product page switch: off for this product, then the add-on is gone from its page.
      const off = (
        await owner
          .put(`/addons/products/${abaya.id}`, { group_id: group.id, enabled: false })
          .expect(200)
      ).body.data;
      expect(off.find((g: { group: { id: string } }) => g.group.id === group.id).enabled).toBe(
        false,
      );
      await owner.delete(`/addons/${group.id}`).expect(200);
      // Old orders keep what was bought.
      const after = (await owner.get(`/orders/${order.order_id}`).expect(200)).body.data;
      expect(after.lines).toHaveLength(4);
    });

    it("Settings → General: store details, defaults and the order ID format", async () => {
      const before = (await owner.get("/store").expect(200)).body.data;
      expect(before).toMatchObject({ order_prefix: "#", order_suffix: "", unit_system: "metric" });
      expect(before.domain).toContain(".");
      const body = {
        name: before.name,
        contact_email: "hello@cartforge.test",
        phone: "+92 300 1234567",
        legal_name: "Ali Raza",
        business_country: "pk",
        address: {
          address1: "12 Mall Road",
          city: "Lahore",
          region: "",
          postal_code: "54000",
          country: "PK",
        },
        timezone: "Asia/Karachi",
        unit_system: "metric",
        weight_unit: "kg",
        order_prefix: "SY-",
        order_suffix: "-PK",
      };
      try {
        // Only staff who may change settings; values are checked.
        await catalogStaff.put("/store", body).expect(403);
        await owner.put("/store", { ...body, timezone: "Mars/Olympus" }).expect(422);
        await owner.put("/store", { ...body, business_country: "XX" }).expect(422);
        await owner.put("/store", { ...body, order_prefix: "<b>" }).expect(422);
        const saved = (await owner.put("/store", body).expect(200)).body.data;
        expect(saved).toMatchObject({
          legal_name: "Ali Raza",
          business_country: "PK",
          timezone: "Asia/Karachi",
          address: { address1: "12 Mall Road", address2: null, city: "Lahore", country: "PK" },
        });

        // New orders use the format; the number itself stays sequential.
        const p = await product("Format", { price_minor: 1000 });
        const s = shop();
        await s.start();
        await s.post("/cart/lines", { variant_id: p.variant_id }).expect(201);
        await s.post("/checkout").expect(200);
        const ready = await s
          .patch("/checkout", {
            email: "format@example.com",
            shipping_address: US,
            shipping_method_id: standard.id,
            payment_method: "cod",
            custom_fields: { delivery: "Morning" },
            terms_accepted: true,
          })
          .expect(200);
        const placed = (
          await s
            .complete(`format-${RUN}`, { expected_total_minor: ready.body.data.totals.total_minor })
            .expect(201)
        ).body.data;
        expect(placed.name).toBe(`SY-${placed.number}-PK`);
        const detail = (await owner.get(`/orders/${placed.order_id}`).expect(200)).body.data;
        expect(detail.name).toBe(`SY-${placed.number}-PK`);
        const found = (await owner.get(`/orders?q=SY-${placed.number}-PK`).expect(200)).body.data;
        expect(found.map((o: { id: string }) => o.id)).toContain(placed.order_id);
        // Older orders keep the ID they were placed with.
        const list = (await owner.get("/orders?page_size=50").expect(200)).body.data;
        expect(list.some((o: { name: string }) => /^#\d+$/.test(o.name))).toBe(true);
      } finally {
        await owner
          .put("/store", {
            ...body,
            contact_email: before.contact_email ?? "",
            phone: "",
            legal_name: "",
            business_country: "",
            address: null,
            timezone: before.timezone,
            order_prefix: "#",
            order_suffix: "",
          })
          .expect(200);
      }
    });

    it("applies free-shipping thresholds and drops a method that no longer fits", async () => {
      const p = await product("Chair", { price_minor: 6000 });
      const s = shop();
      await s.start();
      await s.post("/cart/lines", { variant_id: p.variant_id, quantity: 2 }).expect(201);
      await s.post("/checkout").expect(200);
      const v = (
        await s
          .patch("/checkout", { shipping_address: US, shipping_method_id: standard.id })
          .expect(200)
      ).body.data;
      expect(v.shipping_options.find((o: { id: string }) => o.id === standard.id)).toMatchObject({
        price_minor: 0,
        free: true,
      });
      // Express doesn't go to Canada: switching country clears it silently.
      await s.patch("/checkout", { shipping_method_id: express.id }).expect(200);
      const ca = (
        await s
          .patch("/checkout", {
            shipping_address: { ...US, country: "CA", region: "ON", postal_code: "M5V 1J1" },
          })
          .expect(200)
      ).body.data;
      expect(ca.shipping_method_id).toBeNull();
      expect(ca.missing).toContain("shipping_method");
    });

    it("offers province-limited methods with per-item charge, order limits and estimate", async () => {
      // A province needs exactly one country, and the check also runs on partial updates.
      await owner
        .post("/shipping-methods", { name: "Bad", price_minor: 100, regions: ["Ontario"] })
        .expect(422);
      const local = (
        await owner
          .post("/shipping-methods", {
            name: `Ontario courier ${RUN}`,
            price_minor: 300,
            countries: ["CA"],
            regions: ["Ontario"],
            cities: ["Toronto", "Ottawa"],
            per_item_minor: 100,
            min_order_minor: 3000,
            max_order_minor: 50000,
            min_days: 1,
            max_days: 2,
          })
          .expect(201)
      ).body.data;
      expect(local).toMatchObject({ regions: ["Ontario"], per_item_minor: 100, min_days: 1 });
      await owner.patch(`/shipping-methods/${local.id}`, { countries: ["CA", "US"] }).expect(422);
      await owner.patch(`/shipping-methods/${local.id}`, { min_order_minor: 60000 }).expect(422);
      // A method without a description can still be edited.
      const ok = await owner.patch(`/shipping-methods/${local.id}`, { per_item_minor: 100 });
      expect(ok.body.data).toMatchObject({ per_item_minor: 100, description: null });
      // Partial edits keep the fields that weren't sent.
      const kept = (
        await owner.patch(`/shipping-methods/${local.id}`, { active: true }).expect(200)
      ).body.data;
      expect(kept).toMatchObject({
        regions: ["Ontario"],
        cities: ["Toronto", "Ottawa"],
        max_days: 2,
      });
      try {
        const p = await product("Lamp", { price_minor: 2000 });
        const s = shop();
        await s.start();
        const line = (
          await s.post("/cart/lines", { variant_id: p.variant_id, quantity: 1 }).expect(201)
        ).body.data.lines[0];
        await s.post("/checkout").expect(200);
        const toronto = {
          ...US,
          country: "CA",
          region: "ON",
          city: "toronto",
          postal_code: "M5V 1J1",
        };
        const ids = (v: { shipping_options: { id: string }[] }) =>
          v.shipping_options.map((o) => o.id);
        // Below the minimum order: not offered.
        let v = (await s.patch("/checkout", { shipping_address: toronto }).expect(200)).body.data;
        expect(ids(v)).not.toContain(local.id);
        await s.patch(`/cart/lines/${line.id}`, { quantity: 3 }).expect(200);
        v = (await s.post("/checkout").expect(200)).body.data;
        expect(v.shipping_options.find((o: { id: string }) => o.id === local.id)).toMatchObject({
          price_minor: 500, // 300 + 2 extra items × 100
          estimate: { min_days: 1, max_days: 2 },
        });
        // Another city or province in Canada: only the country-wide method.
        v = (
          await s
            .patch("/checkout", { shipping_address: { ...toronto, city: "Hamilton" } })
            .expect(200)
        ).body.data;
        expect(ids(v)).toEqual([standard.id]);
        v = (
          await s
            .patch("/checkout", {
              shipping_address: { ...toronto, region: "British Columbia", city: "Ottawa" },
            })
            .expect(200)
        ).body.data;
        expect(ids(v)).toEqual([standard.id]);
        // The address step asks before saving: same answers, nothing stored.
        const quote = async (a: Record<string, unknown>) =>
          (await s.post("/checkout/shipping-quotes", a).expect(200)).body.data.map(
            (o: { id: string }) => o.id,
          );
        expect(await quote({ country: "ca", region: "ON", city: "toronto" })).toContain(local.id);
        expect(await quote({ country: "CA", region: "ON", city: "Hamilton" })).toEqual([
          standard.id,
        ]);
        expect(await quote({ country: "FR", city: "Paris" })).toEqual([]); // not shipped to
        await s.post("/checkout/shipping-quotes", { country: "Canada" }).expect(422);
        expect((await s.post("/checkout").expect(200)).body.data.shipping_address.city).toBe(
          "Ottawa",
        );
        // Choosing it, then moving out of the area, clears the choice.
        await s
          .patch("/checkout", { shipping_address: toronto, shipping_method_id: local.id })
          .expect(200);
        v = (
          await s
            .patch("/checkout", { shipping_address: { ...toronto, city: "Hamilton" } })
            .expect(200)
        ).body.data;
        expect(v.shipping_method_id).toBeNull();
      } finally {
        await owner.delete(`/shipping-methods/${local.id}`).expect(204);
      }
    });

    it("taxes by province or country, most specific first, and records it on the order", async () => {
      const current = (await owner.get("/settings/checkout").expect(200)).body.data;
      // Two rules for the same province under different names are rejected.
      await owner
        .put("/settings/checkout", {
          ...current,
          tax_rules: [
            { country: "US", region: "IL", rate_bps: 625 },
            { country: "US", region: "Illinois", rate_bps: 700 },
          ],
        })
        .expect(422);
      await owner
        .put("/settings/checkout", {
          ...current,
          tax_rules: [
            { country: "US", region: "", rate_bps: 0, label: "" },
            { country: "US", region: "Illinois", rate_bps: 625, label: "IL sales tax" },
          ],
        })
        .expect(200);
      try {
        const p = await product("Kettle", { price_minor: 2000 });
        const s = shop();
        await s.start();
        await s.post("/cart/lines", { variant_id: p.variant_id, quantity: 1 }).expect(201);
        await s.post("/checkout").expect(200);
        // Illinois ("IL" in the address): the province rule.
        let v = (
          await s
            .patch("/checkout", { email: `tax-${RUN}@example.com`, shipping_address: US })
            .expect(200)
        ).body.data;
        expect(v.totals).toMatchObject({
          tax_minor: 125,
          tax_rate_bps: 625,
          tax_label: "IL sales tax",
        });
        // Elsewhere in the US: the country rule (0%) beats the store's 10%.
        v = (
          await s.patch("/checkout", { shipping_address: { ...US, region: "Ohio" } }).expect(200)
        ).body.data;
        expect(v.totals).toMatchObject({ tax_minor: 0, tax_rate_bps: 0, tax_label: "Sales tax" });
        // Canada has no rule: the store rate.
        v = (
          await s
            .patch("/checkout", {
              shipping_address: { ...US, country: "CA", region: "ON", postal_code: "M5V 1J1" },
            })
            .expect(200)
        ).body.data;
        expect(v.totals).toMatchObject({ tax_minor: 200, tax_rate_bps: 1000 });
        // The order keeps the rate it was charged.
        v = (
          await s
            .patch("/checkout", {
              shipping_address: US,
              shipping_method_id: standard.id,
              payment_method: "cod",
              terms_accepted: true,
              custom_fields: { delivery: "Morning" },
            })
            .expect(200)
        ).body.data;
        expect(v.missing).toEqual([]);
        const order = (await s.complete(`tax-${RUN}`).expect(201)).body.data;
        const saved = await prisma.order.findUniqueOrThrow({
          where: { id: order.order_id },
        });
        expect(saved).toMatchObject({ tax_rate_bps: 625, tax_label: "IL sales tax" });
        expect(Number(saved.tax_minor)).toBe(125);
      } finally {
        await owner.put("/settings/checkout", current).expect(200);
      }
    });

    it("holds the last unit for one shopper and releases it when the hold expires", async () => {
      const p = await product("Last one", { inventory_quantity: 1 });
      const a = shop();
      const b = shop();
      await a.start();
      await b.start();
      await a.post("/cart/lines", { variant_id: p.variant_id }).expect(201);
      await b.post("/cart/lines", { variant_id: p.variant_id }).expect(201);
      await a.post("/checkout").expect(200);
      // B can't hold it: the cart shows it sold out and checkout is blocked.
      const bv = (await b.post("/checkout").expect(200)).body.data;
      expect(bv.cart.lines[0].available).toBe(false);
      expect(bv.missing).toContain("items");
      const c = shop();
      await c.start();
      const sold = await c.post("/cart/lines", { variant_id: p.variant_id }).expect(422);
      expect(sold.body.error.code).toBe("INSUFFICIENT_STOCK");

      // A's hold lapses → the unit is free again.
      await prisma.inventoryReservation.updateMany({
        where: { variant_id: p.variant_id, status: "active" },
        data: { expires_at: new Date(Date.now() - 1000) },
      });
      await c.post("/cart/lines", { variant_id: p.variant_id }).expect(201);
      expect((await level(p.variant_id)).reserved).toBe(0);
      expect(
        await prisma.inventoryReservation.count({
          where: { variant_id: p.variant_id, status: "expired" },
        }),
      ).toBe(1);
    });

    it("never sells the same unit twice under concurrent completion", async () => {
      const p = await product("Contested", { inventory_quantity: 1 });
      const ready = async () => {
        const s = shop();
        await s.start();
        await s.post("/cart/lines", { variant_id: p.variant_id }).expect(201);
        await s.post("/checkout").expect(200);
        await s
          .patch("/checkout", {
            email: "race@example.com",
            shipping_address: US,
            shipping_method_id: standard.id,
            payment_method: "cod",
            custom_fields: { delivery: "Afternoon" },
            terms_accepted: true,
          })
          .expect(200);
        return s;
      };
      const a = await ready();
      // Second shopper prepared after A holds the unit; force A's hold to lapse so both compete.
      await prisma.inventoryReservation.updateMany({
        where: { variant_id: p.variant_id, status: "active" },
        data: { expires_at: new Date(Date.now() - 1000) },
      });
      const b = await ready();
      const results = await Promise.all([a.complete(`ra-${RUN}`), b.complete(`rb-${RUN}`)]);
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 422]);
      expect((await level(p.variant_id)).on_hand).toBe(0);
      expect(await prisma.orderItem.count({ where: { variant_id: p.variant_id } })).toBe(1);
    });

    it("places exactly one order when the same checkout is submitted twice at once", async () => {
      const p = await product("Double click");
      const s = shop();
      await s.start();
      await s.post("/cart/lines", { variant_id: p.variant_id }).expect(201);
      await s.post("/checkout").expect(200);
      const v = (
        await s
          .patch("/checkout", {
            email: "dup@example.com",
            shipping_address: US,
            shipping_method_id: standard.id,
            payment_method: "cod",
            custom_fields: { delivery: "Morning" },
            terms_accepted: true,
          })
          .expect(200)
      ).body.data;
      const [r1, r2] = await Promise.all([s.complete(`d1-${RUN}`), s.complete(`d2-${RUN}`)]);
      expect([r1.status, r2.status].filter((x) => x === 201)).toHaveLength(1);
      expect(await prisma.order.count({ where: { checkout_id: v.id } })).toBe(1);
    });

    it("sells untracked and oversell-allowed items without holds", async () => {
      const untracked = await product("Gift card", {
        inventory_tracking: false,
        inventory_quantity: undefined,
      });
      const oversell = await product("Made to order", {
        inventory_quantity: 0,
        continue_selling: true,
      });
      const s = shop();
      await s.start();
      await s.post("/cart/lines", { variant_id: untracked.variant_id, quantity: 5 }).expect(201);
      await s.post("/cart/lines", { variant_id: oversell.variant_id, quantity: 2 }).expect(201);
      await s.post("/checkout").expect(200);
      await s
        .patch("/checkout", {
          email: "made@example.com",
          shipping_address: US,
          shipping_method_id: standard.id,
          payment_method: "cod",
          custom_fields: { delivery: "Morning" },
          terms_accepted: true,
        })
        .expect(200);
      await s.complete(`u-${RUN}`).expect(201);
      expect((await level(oversell.variant_id)).on_hand).toBe(-2);
    });
  });
});
