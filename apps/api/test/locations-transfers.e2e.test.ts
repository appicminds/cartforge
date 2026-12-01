import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN = SEED_STORES.main.id;
const SECOND = SEED_STORES.second.id;

interface Location {
  id: string;
  name: string;
  kind: string;
  code: string | null;
  is_default: boolean;
  status: string;
  units_on_hand: number;
}

describe("locations + stock transfers (POS-0)", () => {
  let app: INestApplication;
  let admin: ReturnType<typeof api>;
  let catalog: ReturnType<typeof api>;
  let ownerSecond: ReturnType<typeof api>;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  let main: Location;
  let shop: Location;
  let variantId: string;

  beforeAll(async () => {
    app = await createTestApp();
    admin = api(app, await login(app, "admin@cartforge.test"), MAIN);
    catalog = api(app, await login(app, "catalog@cartforge.test"), MAIN);
    ownerSecond = api(app, await login(app, "owner@cartforge.test"), SECOND);
    const product = await admin
      .post("/products", { title: `Transfer me ${RUN}`, price_minor: 900, inventory_quantity: 20 })
      .expect(201);
    variantId = product.body.data.variants[0].id;
  });
  afterAll(async () => {
    // Keep the shared test database under the location limit across runs.
    await prisma.inventoryLocation.updateMany({
      where: { name: { contains: RUN }, is_default: false },
      data: { status: "archived" },
    });
    await prisma.$disconnect();
    await app.close();
  });

  it("lists the default location first", async () => {
    const res = await admin.get("/inventory/locations").expect(200);
    main = res.body.data[0];
    expect(main).toMatchObject({ is_default: true, status: "active" });
  });

  it("adds a shop; names are unique per store, case-insensitively", async () => {
    const res = await admin
      .post("/inventory/locations", {
        name: `Gulberg shop ${RUN}`,
        code: "gul",
        address: { city: "Lahore", country: "pk" },
      })
      .expect(201);
    shop = res.body.data;
    expect(shop).toMatchObject({
      kind: "shop",
      code: "GUL",
      is_default: false,
      units_on_hand: 0,
      address: { city: "Lahore", country: "PK" },
    });
    const dup = await admin
      .post("/inventory/locations", { name: `GULBERG SHOP ${RUN}` })
      .expect(409);
    expect(dup.body.error.code).toBe("LOCATION_NAME_TAKEN");
    // Another store may use the same name.
    await ownerSecond.post("/inventory/locations", { name: `Gulberg shop ${RUN}` }).expect(201);
  });

  it("needs locations.write to add or change locations", async () => {
    await catalog.post("/inventory/locations", { name: `Nope ${RUN}` }).expect(403);
    await catalog.get("/inventory/locations").expect(200);
  });

  it("moves stock between locations with a pair of movements", async () => {
    const res = await admin
      .post("/inventory/transfers", {
        from_location_id: main.id,
        to_location_id: shop.id,
        items: [{ variant_id: variantId, quantity: 5 }],
        note: "Opening stock",
      })
      .expect(201);
    expect(res.body.data).toMatchObject({
      number: expect.stringMatching(/^T\d+$/),
      from_location: { id: main.id },
      to_location: { id: shop.id },
      total_units: 5,
      items: [{ variant_id: variantId, quantity: 5 }],
      created_by: { name: "Adam Admin" },
    });

    const levels = await admin.get(`/inventory/levels?variant_id=${variantId}`).expect(200);
    const at = Object.fromEntries(
      levels.body.data.map((l: { location_id: string; on_hand: number }) => [
        l.location_id,
        l.on_hand,
      ]),
    );
    expect(at[main.id]).toBe(15);
    expect(at[shop.id]).toBe(5);

    const moves = await prisma.stockMovement.findMany({
      where: { variant_id: variantId, reference_id: res.body.data.id },
      orderBy: { quantity_delta: "asc" },
    });
    expect(moves.map((m) => [m.movement_type, m.location_id, m.quantity_delta])).toEqual([
      ["transfer_out", main.id, -5],
      ["transfer_in", shop.id, 5],
    ]);

    const list = await admin.get(`/inventory/transfers?location_id=${shop.id}`).expect(200);
    expect(list.body.data[0].id).toBe(res.body.data.id);
  });

  it("lists inventory at a chosen location", async () => {
    const res = await admin
      .get(`/inventory?location_id=${shop.id}&q=${encodeURIComponent(`Transfer me ${RUN}`)}`)
      .expect(200);
    expect(res.body.data).toEqual([
      expect.objectContaining({ variant_id: variantId, location_id: shop.id, on_hand: 5 }),
    ]);
    const def = await admin
      .get(`/inventory?q=${encodeURIComponent(`Transfer me ${RUN}`)}`)
      .expect(200);
    expect(def.body.data[0]).toMatchObject({ location_id: main.id, on_hand: 15 });
  });

  it("refuses to move more than is available, leaving stock untouched", async () => {
    const res = await admin
      .post("/inventory/transfers", {
        from_location_id: shop.id,
        to_location_id: main.id,
        items: [{ variant_id: variantId, quantity: 6 }],
      })
      .expect(422);
    expect(res.body.error).toMatchObject({
      code: "TRANSFER_INSUFFICIENT_STOCK",
      fields: [expect.objectContaining({ path: "items.0.quantity" })],
    });
    const level = await prisma.inventoryLevel.findUniqueOrThrow({
      where: { variant_id_location_id: { variant_id: variantId, location_id: shop.id } },
    });
    expect(level.on_hand).toBe(5);
  });

  it("needs inventory.adjust to transfer", async () => {
    await catalog
      .post("/inventory/transfers", {
        from_location_id: main.id,
        to_location_id: shop.id,
        items: [{ variant_id: variantId, quantity: 1 }],
      })
      .expect(403);
  });

  it("keeps stores apart", async () => {
    await ownerSecond.get(`/inventory/locations/${shop.id}`).expect(404);
    const res = await ownerSecond.get("/inventory/locations").expect(200);
    const second = res.body.data[0] as Location;
    const cross = await ownerSecond
      .post("/inventory/transfers", {
        from_location_id: second.id,
        to_location_id: shop.id,
        items: [{ variant_id: variantId, quantity: 1 }],
      })
      .expect(404);
    expect(cross.body.error.code).toBe("LOCATION_NOT_FOUND");
    await ownerSecond.get(`/inventory?location_id=${shop.id}`).expect(404);
  });

  it("won't archive the default location or one with stock", async () => {
    const def = await admin.post(`/inventory/locations/${main.id}/archive`).expect(409);
    expect(def.body.error.code).toBe("LOCATION_IS_DEFAULT");
    const held = await admin.post(`/inventory/locations/${shop.id}/archive`).expect(409);
    expect(held.body.error.code).toBe("LOCATION_HAS_STOCK");
  });

  it("archives an empty location and restores it", async () => {
    await admin
      .post("/inventory/transfers", {
        from_location_id: shop.id,
        to_location_id: main.id,
        items: [{ variant_id: variantId, quantity: 5 }],
      })
      .expect(201);
    const archived = await admin.post(`/inventory/locations/${shop.id}/archive`).expect(200);
    expect(archived.body.data.status).toBe("archived");
    const active = await admin.get("/inventory/locations").expect(200);
    expect(active.body.data.map((l: Location) => l.id)).not.toContain(shop.id);
    const transfer = await admin
      .post("/inventory/transfers", {
        from_location_id: main.id,
        to_location_id: shop.id,
        items: [{ variant_id: variantId, quantity: 1 }],
      })
      .expect(409);
    expect(transfer.body.error.code).toBe("LOCATION_ARCHIVED");
    const restored = await admin.post(`/inventory/locations/${shop.id}/restore`).expect(200);
    expect(restored.body.data.status).toBe("active");
  });

  it("switches the default location and back", async () => {
    const res = await admin.post(`/inventory/locations/${shop.id}/make-default`).expect(200);
    expect(res.body.data.is_default).toBe(true);
    const list = await admin.get("/inventory/locations").expect(200);
    expect(list.body.data.filter((l: Location) => l.is_default).map((l: Location) => l.id)).toEqual(
      [shop.id],
    );
    // Other tests share this store: online orders must keep using the seeded default.
    await admin.post(`/inventory/locations/${main.id}/make-default`).expect(200);
  });

  it("renames a location and records it in the audit log", async () => {
    const res = await admin
      .patch(`/inventory/locations/${shop.id}`, {
        name: `DHA shop ${RUN}`,
        kind: "warehouse",
        code: null,
      })
      .expect(200);
    expect(res.body.data).toMatchObject({ name: `DHA shop ${RUN}`, kind: "warehouse", code: null });
    const audit = await prisma.auditLog.findMany({
      where: { resource_id: shop.id },
      select: { action: true },
    });
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        "location.created",
        "location.archived",
        "location.restored",
        "location.default_changed",
        "location.updated",
      ]),
    );
  });
});
