import { randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import type { PosSalesReport, PosShiftRow } from "@cartforge/types";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN = SEED_STORES.main.id;
const tag = RUN.slice(-5)
  .toUpperCase()
  .replace(/[^A-Z0-9]/g, "X");

/** Days around today, so "today" is in range whatever the store's time zone. */
const day = (offset: number) =>
  new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
const RANGE = `from=${day(-1)}&to=${day(1)}`;

/**
 * POS-3 gate (docs/POS.md): an owner with two shops sees daily totals per shop and per
 * cashier, and the cash difference of each shift. Also register health, refresh and counts.
 */
describe("point of sale: reports and multi-shop control (POS-3)", () => {
  let app: INestApplication;
  let admin: ReturnType<typeof api>;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  let variantId: string;
  let adamId: string;
  let oliviaId: string;
  const shops: { id: string; register: string; token: string; code: string }[] = [];

  const dev = (token: string) => ({
    get: (path: string) =>
      request(app.getHttpServer())
        .get(`/api/v1/pos/device${path}`)
        .set("X-Pos-Device-Token", token),
    post: (path: string, body?: object) =>
      request(app.getHttpServer())
        .post(`/api/v1/pos/device${path}`)
        .set("X-Pos-Device-Token", token)
        .send(body),
  });
  const sync = async (token: string, events: object[]) =>
    (await dev(token).post("/sync", { events }).expect(200)).body.data.results as {
      status: string;
      error?: string;
    }[];
  const sale = (shift: string, staff: string, qty: number, kind: "cash" | "card") => ({
    type: "sale",
    data: {
      client_id: randomUUID(),
      shift_client_id: shift,
      staff_id: staff,
      receipt_number: `X-${randomUUID().slice(0, 8)}`,
      sold_at: new Date().toISOString(),
      lines: [
        {
          variant_id: variantId,
          product_title: `Lamp ${RUN}`,
          quantity: qty,
          unit_price_minor: 500,
        },
      ],
      subtotal_minor: 500 * qty,
      discount_minor: 0,
      tax_minor: 0,
      total_minor: 500 * qty,
      tenders: [{ kind, amount_minor: 500 * qty }],
    },
  });
  const shopLevel = async (locationId: string) =>
    (
      await prisma.inventoryLevel.findUniqueOrThrow({
        where: { variant_id_location_id: { variant_id: variantId, location_id: locationId } },
      })
    ).on_hand;

  beforeAll(async () => {
    app = await createTestApp();
    admin = api(app, await login(app, "admin@cartforge.test"), MAIN);
    adamId = (await prisma.user.findUniqueOrThrow({ where: { email: "admin@cartforge.test" } })).id;
    oliviaId = (await prisma.user.findUniqueOrThrow({ where: { email: "owner@cartforge.test" } }))
      .id;
    const product = await admin
      .post("/products", { title: `Lamp ${RUN}`, price_minor: 500, inventory_quantity: 40 })
      .expect(201);
    variantId = product.body.data.variants[0].id;
    await admin.post(`/products/${product.body.data.id}/publish`).expect(200);
    const main = (await admin.get("/inventory/locations").expect(200)).body.data[0];
    await admin.put("/pos/staff", { user_id: adamId, pin: "4826" }).expect(200);
    await admin.put("/pos/staff", { user_id: oliviaId, pin: "5937" }).expect(200);
    for (const n of [1, 2]) {
      const id = (
        await admin.post("/inventory/locations", { name: `Shop ${n} ${RUN}` }).expect(201)
      ).body.data.id;
      await admin
        .post("/inventory/transfers", {
          from_location_id: main.id,
          to_location_id: id,
          items: [{ variant_id: variantId, quantity: 10 }],
        })
        .expect(201);
      const code = `${n}${tag}`;
      const reg = await admin
        .post("/pos/registers", { name: `Till ${n} ${RUN}`, location_id: id, code })
        .expect(201);
      const pairing = (
        await admin.post(`/pos/registers/${reg.body.data.id}/pairing-code`).expect(201)
      ).body.data.code;
      const token = (
        await request(app.getHttpServer()).post("/api/v1/pos/device/pair").send({ code: pairing })
      ).body.data.token;
      shops.push({ id, register: reg.body.data.id, token, code });
    }
  });
  afterAll(async () => {
    await prisma.posRegister.updateMany({
      where: { code: { in: shops.map((s) => s.code) } },
      data: { status: "archived" },
    });
    await prisma.$disconnect();
    await app.close();
  });

  it("sells at two shops with two cashiers and closes the shifts", async () => {
    const [a, b] = shops as [(typeof shops)[0], (typeof shops)[0]];
    const shiftA = randomUUID();
    const shiftB = randomUUID();
    const open = (id: string, staff: string) => ({
      type: "shift_open",
      data: {
        client_id: id,
        staff_id: staff,
        opened_at: new Date().toISOString(),
        opening_float_minor: 1000,
      },
    });
    const close = (id: string, staff: string, counted: number) => ({
      type: "shift_close",
      data: {
        client_id: id,
        staff_id: staff,
        closed_at: new Date().toISOString(),
        counted_cash_minor: counted,
      },
    });
    // Shop 1: Adam sells 2 (cash) and Olivia 1 (card); the drawer is 100 short.
    const r1 = await sync(a.token, [
      open(shiftA, adamId),
      sale(shiftA, adamId, 2, "cash"),
      sale(shiftA, oliviaId, 1, "card"),
      close(shiftA, adamId, 1000 + 1000 - 100),
    ]);
    expect(r1.map((r) => r.status)).toEqual(["ok", "ok", "ok", "ok"]);
    // Shop 2: Olivia sells 3 (cash); the drawer is right.
    const r2 = await sync(b.token, [
      open(shiftB, oliviaId),
      sale(shiftB, oliviaId, 3, "cash"),
      close(shiftB, oliviaId, 1000 + 1500),
    ]);
    expect(r2.map((r) => r.status)).toEqual(["ok", "ok", "ok"]);
  });

  it("shows daily totals per shop", async () => {
    const res = await admin.get(`/pos/reports/sales?${RANGE}&group=day&split=location`).expect(200);
    const report = res.body.data as PosSalesReport;
    const mine = report.rows.filter((r) => shops.some((s) => s.id === r.split_key));
    expect(mine).toHaveLength(2);
    const byShop = Object.fromEntries(mine.map((r) => [r.split_label, r]));
    expect(byShop[`Shop 1 ${RUN}`]).toMatchObject({ orders: 2, items: 3, sales_minor: 1500 });
    expect(byShop[`Shop 2 ${RUN}`]).toMatchObject({ orders: 1, items: 3, sales_minor: 1500 });
    expect(mine[0]!.key).toBe(mine[1]!.key);
    expect(mine[0]!.key).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("shows totals per cashier, per register and per tender for one shop", async () => {
    const [a] = shops;
    const staff = (
      await admin.get(`/pos/reports/sales?${RANGE}&group=staff&location_id=${a!.id}`).expect(200)
    ).body.data as PosSalesReport;
    expect(staff.summary).toMatchObject({ orders: 2, sales_minor: 1500, average_sale_minor: 750 });
    expect(Object.fromEntries(staff.rows.map((r) => [r.label, r.sales_minor]))).toEqual({
      "Adam Admin": 1000,
      "Olivia Owner": 500,
    });
    const tender = (
      await admin
        .get(`/pos/reports/sales?${RANGE}&group=tender&register_id=${a!.register}`)
        .expect(200)
    ).body.data as PosSalesReport;
    expect(tender.rows.map((r) => [r.key, r.sales_minor])).toEqual([
      ["cash", 1000],
      ["card", 500],
    ]);
    const product = (
      await admin.get(`/pos/reports/sales?${RANGE}&group=product&location_id=${a!.id}`).expect(200)
    ).body.data as PosSalesReport;
    // Product rows add the line's tax where prices exclude it (other tests may switch tax on).
    expect(product.rows[0]).toMatchObject({ key: variantId, items: 3, orders: 2 });
    expect(product.rows[0]!.sales_minor).toBe(1500 + product.rows[0]!.tax_minor);
  });

  it("lists shifts with their cash difference", async () => {
    const rows = (
      await admin.get(`/pos/reports/shifts?${RANGE}&location_id=${shops[0]!.id}`).expect(200)
    ).body.data as PosShiftRow[];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: "closed",
      opened_by: "Adam Admin",
      sales_count: 2,
      sales_minor: 1500,
      cash_sales_minor: 1000,
      expected_cash_minor: 2000,
      counted_cash_minor: 1900,
      difference_minor: -100,
    });
  });

  it("puts in-store sales next to online orders, and tax by rate", async () => {
    const ch = (await admin.get(`/pos/reports/channels?${RANGE}`).expect(200)).body.data;
    expect(ch.rows).toHaveLength(3);
    expect(ch.totals.in_store_minor).toBeGreaterThanOrEqual(3000);
    const tax = (
      await admin.get(`/pos/reports/tax?${RANGE}&location_id=${shops[1]!.id}`).expect(200)
    ).body.data;
    expect(tax.rows).toEqual([
      expect.objectContaining({
        channel: "in_store",
        orders: 1,
        taxable_minor: 1500,
        tax_minor: 0,
      }),
    ]);
  });

  it("refuses bad ranges and is for POS managers only", async () => {
    await admin.get(`/pos/reports/sales?from=${day(1)}&to=${day(-1)}`).expect(422);
    await admin.get(`/pos/reports/sales?from=2024-01-01&to=2026-01-01`).expect(422);
    await admin.get(`/pos/reports/sales?${RANGE}&group=staff&split=location`).expect(422);
    const catalog = api(app, await login(app, "catalog@cartforge.test"), MAIN);
    await catalog.get(`/pos/reports/sales?${RANGE}`).expect(403);
  });

  it("records register health and asks a register to refresh", async () => {
    const [a] = shops;
    await dev(a!.token)
      .get("/catalog")
      .set("X-Pos-Pending", "4")
      .set("X-Pos-App-Version", "pos-3")
      .expect(200);
    let reg = (await admin.get(`/pos/registers/${a!.register}`).expect(200)).body.data;
    expect(reg.devices[0]).toMatchObject({
      pending_events: 4,
      app_version: "pos-3",
      refresh_requested_at: null,
    });
    expect(reg.devices[0].last_seen_at).not.toBeNull();

    await admin.post(`/pos/devices/${reg.devices[0].id}/refresh`).expect(200);
    const cat = await dev(a!.token).get("/catalog").set("X-Pos-Pending", "0").expect(200);
    expect(cat.body.data.refresh_requested).toBe(true);
    await dev(a!.token).post("/refreshed").expect(204);
    expect((await dev(a!.token).get("/catalog").expect(200)).body.data.refresh_requested).toBe(
      false,
    );
    reg = (await admin.get(`/pos/registers/${a!.register}`).expect(200)).body.data;
    expect(reg.devices[0]).toMatchObject({ pending_events: 0, refresh_requested_at: null });
  });

  it("counts stock at the shop, keeping sales made after the count", async () => {
    const [a] = shops;
    expect(await shopLevel(a!.id)).toBe(7);
    const countedAt = new Date().toISOString();
    await new Promise((r) => setTimeout(r, 20));
    // A sale reaches the server after the count was taken (offline register).
    const shift = randomUUID();
    await sync(a!.token, [
      {
        type: "shift_open",
        data: {
          client_id: shift,
          staff_id: adamId,
          opened_at: new Date().toISOString(),
          opening_float_minor: 0,
        },
      },
      sale(shift, adamId, 1, "card"),
    ]);
    expect(await shopLevel(a!.id)).toBe(6);
    const count = {
      type: "stock_count",
      data: {
        client_id: randomUUID(),
        staff_id: adamId,
        counted_at: countedAt,
        lines: [{ variant_id: variantId, counted: 5 }],
        note: "Shelf count",
      },
    };
    expect((await sync(a!.token, [count]))[0]!.status).toBe("ok");
    // Counted 5 before the sale of 1 → 4 now.
    expect(await shopLevel(a!.id)).toBe(4);
    expect((await sync(a!.token, [count]))[0]!.status).toBe("duplicate");
    expect(await shopLevel(a!.id)).toBe(4);
    const moves = await prisma.stockMovement.findMany({
      where: { variant_id: variantId, location_id: a!.id, reference_type: "pos_stock_count" },
    });
    expect(moves).toHaveLength(1);
    expect(moves[0]).toMatchObject({ movement_type: "correction", quantity_delta: -2 });
    expect(moves[0]!.reason).toContain("Shelf count");

    // Someone without inventory.adjust can't count.
    const cashier = await prisma.user.findUniqueOrThrow({
      where: { email: "catalog@cartforge.test" },
    });
    const [refused] = await sync(a!.token, [
      { ...count, data: { ...count.data, client_id: randomUUID(), staff_id: cashier.id } },
    ]);
    expect(refused).toMatchObject({ status: "rejected", error: expect.stringMatching(/may not/) });
  });

  it("lists what to reorder at a shop and low stock per shop", async () => {
    const [a] = shops;
    await prisma.inventoryLevel.update({
      where: { variant_id_location_id: { variant_id: variantId, location_id: a!.id } },
      data: { low_stock_threshold: 5 },
    });
    const rows = (await admin.get(`/pos/reports/reorder?location_id=${a!.id}`).expect(200)).body
      .data;
    const row = rows.find((r: { variant_id: string }) => r.variant_id === variantId);
    // 4 left, alert at 5, 4 sold in 30 days → 4 + 6 − 4 = 6.
    expect(row).toMatchObject({ available: 4, low_stock_threshold: 5, sold_30d: 4, suggested: 6 });
    const stock = (await admin.get("/pos/reports/stock").expect(200)).body.data;
    expect(stock.find((s: { location: { id: string } }) => s.location.id === a!.id)).toMatchObject({
      low: 1,
      out: 0,
    });
  });
});
