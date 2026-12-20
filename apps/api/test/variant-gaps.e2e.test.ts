import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN = SEED_STORES.main.id;
// Locations are tested in the second store so other test files (which run alongside
// and expect one location in the main store) aren't affected.
const SECOND = SEED_STORES.second.id;

type Variant = {
  id: string;
  title: string;
  price_minor: number | null;
  inventory: { on_hand: number; reserved: number; available: number };
  levels: { location_id: string; location_name: string; on_hand: number; available: number }[];
  weight: number | null;
  weight_unit: string;
  country_of_origin: string | null;
  hs_code: string | null;
};
type Product = {
  id: string;
  options: {
    name: string;
    linked: string | null;
    values: { value: string; swatch?: string | null }[];
  }[];
  variants: Variant[];
};
const titles = (p: Product) => p.variants.map((v) => v.title);
const values = (p: Product) => p.options.map((o) => [o.name, o.values.map((v) => v.value)]);

/**
 * What the product page needs to match Shopify's variant flow: deleting one variant,
 * up to 2,048 variants, category-linked options, more than one stock location and the
 * variant page's shipping and customs fields.
 */
describe("variants: the remaining Shopify gaps", () => {
  let app: INestApplication;
  let admin: ReturnType<typeof api>;
  let catalog: ReturnType<typeof api>;
  let other: ReturnType<typeof api>;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);

  beforeAll(async () => {
    app = await createTestApp();
    admin = api(app, await login(app, "admin@cartforge.test"), MAIN);
    catalog = api(app, await login(app, "catalog@cartforge.test"), MAIN);
    other = api(app, await login(app, "other@cartforge.test"), SECOND);
  });
  afterAll(async () => {
    await prisma.$disconnect();
    await app.close();
  });

  const grid = (title: string, store = admin) =>
    store
      .post("/products", {
        title: `${title} ${RUN}`,
        product_type: "variable",
        variant_setup: {
          options: [
            { name: "Color", values: ["White", "Navy"] },
            { name: "Size", values: ["S", "M"] },
          ],
          variants: [{ combination: ["White", "S"], price_minor: 2000 }],
        },
      })
      .expect(201)
      .then((r) => r.body.data as Product);

  const save = (p: Product, setup: object, store = admin) =>
    store.patch(`/products/${p.id}`, { variant_setup: setup });

  describe("deleting one variant", () => {
    it("removes just that variant, and later saves don't bring it back", async () => {
      const p = await grid("Delete one");
      const options = p.options.map((o) => ({
        name: o.name,
        values: o.values.map((v) => v.value),
      }));

      // Needs confirmation like any removal.
      const ask = await save(p, { options, deleted: [["Navy", "S"]] }).expect(409);
      expect(ask.body.error.code).toBe("VARIANT_REMOVAL_REQUIRES_CONFIRMATION");

      let after = (
        await save(p, { options, deleted: [["Navy", "S"]], confirm_removals: true }).expect(200)
      ).body.data as Product;
      expect(titles(after)).toEqual(["White / S", "White / M", "Navy / M"]);

      // Saving the same options again keeps the gap.
      after = (await save(after, { options }).expect(200)).body.data;
      expect(titles(after)).toEqual(["White / S", "White / M", "Navy / M"]);

      // A new size makes its variants only where the color is in use.
      after = (
        await save(after, {
          options: [options[0], { name: "Size", values: ["S", "M", "XL"] }],
        }).expect(200)
      ).body.data;
      expect(titles(after)).toEqual([
        "White / S",
        "White / M",
        "White / XL",
        "Navy / M",
        "Navy / XL",
      ]);
    });

    it("drops a value once its last variant is deleted", async () => {
      const p = await grid("Drop value");
      const options = p.options.map((o) => ({
        name: o.name,
        values: o.values.map((v) => v.value),
      }));
      const after = (
        await save(p, {
          options,
          deleted: [
            ["Navy", "S"],
            ["Navy", "M"],
          ],
          confirm_removals: true,
        }).expect(200)
      ).body.data as Product;
      expect(values(after)).toEqual([
        ["Color", ["White"]],
        ["Size", ["S", "M"]],
      ]);
    });

    it("won't delete every variant", async () => {
      const p = await grid("Keep one");
      const options = p.options.map((o) => ({
        name: o.name,
        values: o.values.map((v) => v.value),
      }));
      const res = await save(p, {
        options,
        deleted: [
          ["White", "S"],
          ["White", "M"],
          ["Navy", "S"],
          ["Navy", "M"],
        ],
        confirm_removals: true,
      }).expect(422);
      expect(res.body.error.fields[0].message).toMatch(/at least one variant/);
    });
  });

  it("creates 2,048 variants in one save, with prices", async () => {
    const sizes = Array.from({ length: 32 }, (_, i) => `S${i + 1}`);
    const colors = Array.from({ length: 64 }, (_, i) => `C${i + 1}`);
    const started = Date.now();
    const res = await admin
      .post("/products", {
        title: `Huge grid ${RUN}`,
        product_type: "variable",
        price_minor: undefined,
        variant_setup: {
          options: [
            { name: "Size", values: sizes },
            { name: "Color", values: colors },
          ],
          variants: sizes.flatMap((s, i) =>
            colors.map((c) => ({ combination: [s, c], price_minor: 1000 + i })),
          ),
        },
      })
      .expect(201);
    const p = res.body.data as Product;
    // Removed afterwards so repeated runs don't pile thousands of variants into the test store.
    onTestFinished(async () => {
      await prisma.product.delete({ where: { id: p.id } });
    });
    expect(p.variants).toHaveLength(2048);
    expect(p.variants[2047]).toMatchObject({ title: "S32 / C64", price_minor: 1031 });
    expect(Date.now() - started).toBeLessThan(60_000);

    // One more would be too many.
    const tooMany = await admin
      .post("/products", {
        title: `Too many ${RUN}`,
        product_type: "variable",
        variant_setup: {
          options: [
            { name: "Size", values: [...sizes, "S33"] },
            { name: "Color", values: colors },
          ],
        },
      })
      .expect(422);
    expect(JSON.stringify(tooMany.body.error)).toMatch(/2048/);
  }, 120_000);

  describe("category-linked options", () => {
    it("keeps the link, uses the list's spelling and refuses values not on the list", async () => {
      const res = await admin
        .post("/products", {
          title: `Linked ${RUN}`,
          product_type: "variable",
          variant_setup: {
            options: [{ name: "Color", linked: "color", values: ["black", "Navy"] }],
          },
        })
        .expect(201);
      const p = res.body.data as Product;
      expect(p.options[0]).toMatchObject({ name: "Color", linked: "color" });
      expect(p.options[0]!.values.map((v) => v.value)).toEqual(["Black", "Navy"]);

      const bad = await save(p, {
        options: [{ name: "Color", linked: "color", values: ["Black", "Midnight sparkle"] }],
      }).expect(422);
      expect(bad.body.error.fields[0]).toMatchObject({ path: "options.0.values" });
      expect(bad.body.error.fields[0].message).toMatch(/Midnight sparkle/);

      // A colour of its own (with a swatch) can join the list's, and the link stays.
      const own = (
        await save(p, {
          options: [
            {
              name: "Color",
              linked: "color",
              values: ["Black", "Navy", "Midnight sparkle"],
              swatches: { "Midnight sparkle": "#1b1f3b" },
            },
          ],
        }).expect(200)
      ).body.data as Product;
      expect(own.options[0]!.linked).toBe("color");
      expect(own.options[0]!.values.map((v) => v.value)).toContain("Midnight sparkle");

      await save(p, {
        options: [{ name: "Color", linked: "no-such-thing", values: ["Black"] }],
      }).expect(422);

      // Unlinked, any value goes.
      const free = (
        await save(p, {
          options: [{ name: "Color", values: ["Black", "Midnight sparkle"] }],
          confirm_removals: true,
        }).expect(200)
      ).body.data as Product;
      expect(free.options[0]!.linked).toBeNull();
    });
  });

  describe("colour swatches", () => {
    it("saves a picked colour per value, keeps it on later saves and shows it in the store", async () => {
      const options = [
        { name: "Color", values: ["Teal Dream", "Navy"], swatches: { "teal dream": "#16807A" } },
        { name: "Size", values: ["S", "M"] },
      ];
      const created = await admin
        .post("/products", {
          title: `Swatches ${RUN}`,
          product_type: "variable",
          variant_setup: {
            options,
            variants: [{ combination: ["Teal Dream", "S"], price_minor: 2000 }],
          },
        })
        .expect(201);
      const p = created.body.data as Product & { handle: string };
      // Matched without regard to case, stored lower-case; values without one stay null.
      expect(p.options[0]!.values.map((v) => [v.value, v.swatch])).toEqual([
        ["Teal Dream", "#16807a"],
        ["Navy", null],
      ]);

      // It joins the store's colour library, to be offered again.
      const lib = await admin.get("/colors").expect(200);
      expect(lib.body.data.find((c: { name: string }) => c.name === "Teal Dream")).toBeTruthy();

      // The storefront gets it next to the values.
      for (const v of p.variants)
        await admin.patch(`/variants/${v.id}`, { price_minor: 2000 }).expect(200);
      await admin.patch(`/products/${p.id}`, { status: "active" }).expect(200);
      const page = await request(app.getHttpServer())
        .get(`/api/v1/storefront/products/${p.handle}`)
        .set("X-Store-Id", MAIN)
        .expect(200);
      expect(page.body.data.options[0]).toMatchObject({
        name: "Color",
        swatches: { "Teal Dream": "#16807a" },
      });
      expect(page.body.data.options[1].swatches).toBeUndefined();

      // A changed colour is saved; a bad one is refused.
      const changed = (
        await save(p, {
          options: [{ ...options[0], swatches: { "Teal Dream": "#0e5c57" } }, options[1]],
        }).expect(200)
      ).body.data as typeof p;
      expect(changed.options[0]!.values[0]!.swatch).toBe("#0e5c57");
      await save(p, {
        options: [{ ...options[0], swatches: { "Teal Dream": "teal" } }, options[1]],
      }).expect(422);
    });
  });

  describe("colour library", () => {
    type Color = { id: string; name: string; hex: string; base_colors: string[]; products: number };
    const find = async (name: string) =>
      ((await admin.get("/colors").expect(200)).body.data as Color[]).find((c) => c.name === name);

    it("adds, recolours and renames a colour on every product; base colours are guessed", async () => {
      const crimson = `Crimson ${RUN}`;
      const made = await admin.post("/colors", { name: crimson, hex: "#B0102A" }).expect(201);
      const color = made.body.data as Color;
      expect(color).toMatchObject({ hex: "#b0102a", base_colors: ["Red"], products: 0 });
      await admin.post("/colors", { name: crimson.toUpperCase(), hex: "#000000" }).expect(409);
      await admin.post("/colors", { name: "X", hex: "#000000", base_colors: ["Teal"] }).expect(422);

      // A product that names the colour without a swatch takes the library's.
      const options = [
        { name: "Colour", values: [crimson, "Black"] },
        { name: "Size", values: ["S", "M"] },
      ];
      const p = (
        await admin
          .post("/products", {
            title: `Library ${RUN}`,
            product_type: "variable",
            variant_setup: {
              options,
              variants: [{ combination: [crimson, "S"], price_minor: 2000 }],
            },
          })
          .expect(201)
      ).body.data as Product;
      expect(p.options[0]!.values[0]!.swatch).toBe("#b0102a");
      expect((await find(crimson))!.products).toBe(1);

      // Recolour and rename: the product's value and its variants' titles follow.
      const renamed = `Ruby ${RUN}`;
      const upd = await admin
        .patch(`/colors/${color.id}`, {
          name: renamed,
          hex: "#9b111e",
          base_colors: ["Red", "Pink"],
        })
        .expect(200);
      expect(upd.body.data).toMatchObject({
        name: renamed,
        base_colors: ["Red", "Pink"],
        products: 1,
      });
      const after = (await admin.get(`/products/${p.id}`).expect(200)).body.data as Product;
      expect(after.options[0]!.values[0]).toMatchObject({ value: renamed, swatch: "#9b111e" });
      expect(titles(after)).toContain(`${renamed} / S`);
      expect(titles(after)).not.toContain(`${crimson} / S`);

      // Shoppers find it by a base colour its name doesn't mention.
      for (const v of after.variants)
        await admin.patch(`/variants/${v.id}`, { price_minor: 2000 }).expect(200);
      await admin.patch(`/products/${p.id}`, { status: "active" }).expect(200);
      const found = await request(app.getHttpServer())
        .get(`/api/v1/storefront/products?q=${encodeURIComponent(`pink ${RUN}`)}`)
        .set("X-Store-Id", MAIN)
        .expect(200);
      expect(found.body.data.map((x: { id: string }) => x.id)).toContain(p.id);

      // Renaming to a value the product already has would make it appear twice.
      const black = (
        await admin.post("/colors", { name: `Jet ${RUN}`, hex: "#0a0a0a" }).expect(201)
      ).body.data as Color;
      await save(after, {
        options: [{ name: "Colour", values: [renamed, "Black", `Jet ${RUN}`] }, options[1]],
      }).expect(200);
      await admin.patch(`/colors/${black.id}`, { name: renamed.toLowerCase() }).expect(409);

      // Deleting leaves products as they are.
      await admin.delete(`/colors/${color.id}`).expect(200);
      expect(await find(renamed)).toBeUndefined();
      const kept = (await admin.get(`/products/${p.id}`).expect(200)).body.data as Product;
      expect(kept.options[0]!.values[0]).toMatchObject({ value: renamed, swatch: "#9b111e" });

      // Another store can't see or change it.
      await other.patch(`/colors/${black.id}`, { hex: "#ffffff" }).expect(404);
    });
  });

  describe("variant page fields", () => {
    it("saves weight, country of origin and HS code; new variants copy them", async () => {
      const p = await grid("Shipping");
      const v = p.variants[0]!;
      const res = await admin
        .patch(`/variants/${v.id}`, {
          weight: 0.45,
          weight_unit: "kg",
          country_of_origin: "ae",
          hs_code: "6204.43",
        })
        .expect(200);
      const saved = (res.body.data as Product).variants.find((x) => x.id === v.id)!;
      expect(saved).toMatchObject({
        weight: 0.45,
        weight_unit: "kg",
        country_of_origin: "AE",
        hs_code: "620443",
      });

      await admin.patch(`/variants/${v.id}`, { hs_code: "12" }).expect(422);
      await admin.patch(`/variants/${v.id}`, { weight: -1 }).expect(422);

      // From the variants table too.
      const options = p.options.map((o) => ({
        name: o.name,
        values: o.values.map((x) => x.value),
      }));
      const after = (
        await save(p, {
          options,
          variants: [{ combination: ["Navy", "M"], weight: 300, weight_unit: "g" }],
        }).expect(200)
      ).body.data as Product;
      expect(after.variants.find((x) => x.title === "Navy / M")).toMatchObject({
        weight: 300,
        weight_unit: "g",
      });
    });
  });

  describe("more than one location", () => {
    let warehouse: { id: string; name: string };
    let main: { id: string };

    it("adds, renames and lists locations (settings permission to change them)", async () => {
      // Runs that stopped early can leave their locations behind in the shared store.
      await prisma.inventoryLocation.updateMany({
        where: { store_id: SECOND, is_default: false, status: "active" },
        data: { status: "archived" },
      });
      await prisma.inventoryLocation.updateMany({
        where: { store_id: SECOND, is_default: true },
        data: { fulfills_online_orders: true },
      });
      const list = (await other.get("/locations").expect(200)).body.data;
      main = list.find((l: { is_default: boolean }) => l.is_default);
      expect(main).toBeTruthy();

      warehouse = (
        await other
          .post("/locations", { name: `Warehouse ${RUN}`, city: "Dubai", country_code: "ae" })
          .expect(201)
      ).body.data;
      expect(warehouse).toMatchObject({
        is_default: false,
        status: "active",
        country_code: "AE",
        fulfills_online_orders: true,
        on_hand: 0,
      });
      const dup = await other.post("/locations", { name: `warehouse ${RUN}` }).expect(409);
      expect(dup.body.error.fields[0].path).toBe("name");

      await catalog.get("/locations").expect(200);
      await catalog.post("/locations", { name: "Nope" }).expect(403);
    });

    it("keeps stock per location; products and the storefront add up the active ones", async () => {
      const p = await grid("Two places", other);
      const options = p.options.map((o) => ({
        name: o.name,
        values: o.values.map((v) => v.value),
      }));
      const after = (
        await save(
          p,
          {
            options,
            variants: [
              {
                combination: ["White", "S"],
                on_hand: 2,
                levels: [{ location_id: warehouse.id, on_hand: 5 }],
              },
            ],
          },
          other,
        ).expect(200)
      ).body.data as Product;
      const v = after.variants.find((x) => x.title === "White / S")!;
      expect(v.inventory).toMatchObject({ on_hand: 7, available: 7 });
      // (Only the two locations this test knows: an earlier run may have left others.)
      const mine = (ls: Variant["levels"]) =>
        ls.filter((l) => l.location_id === main.id || l.location_id === warehouse.id);
      expect(mine(v.levels).map((l) => [l.location_id, l.on_hand])).toEqual([
        [main.id, 2],
        [warehouse.id, 5],
      ]);

      // Variant page: set one location's count.
      const set = (
        await other
          .patch(`/variants/${v.id}`, { levels: [{ location_id: warehouse.id, on_hand: 4 }] })
          .expect(200)
      ).body.data as Product;
      expect(set.variants.find((x) => x.id === v.id)!.inventory.on_hand).toBe(6);

      // Inventory page: one location, or all added up.
      const all = (
        await other.get(`/inventory?q=${encodeURIComponent(`Two places ${RUN}`)}`).expect(200)
      ).body.data;
      expect(all.find((r: { variant_id: string }) => r.variant_id === v.id)).toMatchObject({
        on_hand: 6,
        location_name: "All locations",
      });
      const one = (
        await other
          .get(
            `/inventory?q=${encodeURIComponent(`Two places ${RUN}`)}&location_id=${warehouse.id}`,
          )
          .expect(200)
      ).body.data;
      expect(one.find((r: { variant_id: string }) => r.variant_id === v.id)).toMatchObject({
        on_hand: 4,
        location_id: warehouse.id,
      });

      // Publish it and hold 5 at checkout: 2 from the main location, 3 from the warehouse.
      const variantIds = after.variants.map((x) => x.id);
      await other
        .patch(`/products/${p.id}`, {
          status: "active",
          variant_setup: {
            options,
            variants: after.variants.map((x) => ({
              combination: x.title.split(" / "),
              price_minor: 1500,
            })),
          },
        })
        .expect(200);
      expect(variantIds).toContain(v.id);

      const sf = (path: string) =>
        request(app.getHttpServer()).get(`/api/v1/storefront${path}`).set("X-Store-Id", SECOND);
      const handle = (await other.get(`/products/${p.id}`).expect(200)).body.data.handle;
      const page = (await sf(`/products/${handle}`).expect(200)).body.data;
      expect(page.variants.find((x: { id: string }) => x.id === v.id).available).toBe(true);

      const cart = await request(app.getHttpServer())
        .post("/api/v1/storefront/cart")
        .set("X-Store-Id", SECOND)
        .expect(201);
      const token = cart.body.data.token;
      const shop = (method: "post" | "patch", path: string, body: object = {}) => {
        const server = request(app.getHttpServer());
        return server[method](`/api/v1/storefront${path}`)
          .set("X-Store-Id", SECOND)
          .set("X-Cart-Token", token)
          .send(body);
      };
      await shop("post", "/cart/lines", { variant_id: v.id, quantity: 5 }).expect(201);
      await shop("post", "/checkout");
      const holds = await prisma.inventoryReservation.findMany({
        where: { variant_id: v.id, status: "active" },
      });
      if (holds.length) {
        const byLocation = Object.fromEntries(holds.map((h) => [h.location_id, h.quantity]));
        expect(byLocation).toEqual({ [main.id]: 2, [warehouse.id]: 3 });
        await prisma.inventoryReservation.updateMany({
          where: { variant_id: v.id, status: "active" },
          data: { status: "released" },
        });
        await prisma.inventoryLevel.updateMany({
          where: { variant_id: v.id },
          data: { reserved: 0 },
        });
      }

      // A location with stock can't be deactivated; the main one never.
      const busy = await other
        .patch(`/locations/${warehouse.id}`, { status: "archived" })
        .expect(409);
      expect(busy.body.error.code).toBe("LOCATION_IN_USE");
      await other.patch(`/locations/${main.id}`, { status: "archived" }).expect(409);

      // Not fulfilling online orders: the storefront stops counting it.
      await other
        .patch(`/locations/${warehouse.id}`, { fulfills_online_orders: false })
        .expect(200);
      // Some active location has to keep fulfilling online orders.
      const lastOnline = await other
        .patch(`/locations/${main.id}`, { fulfills_online_orders: false })
        .expect(422);
      expect(lastOnline.body.error.fields[0].path).toBe("fulfills_online_orders");
      await other
        .patch(`/variants/${v.id}`, { levels: [{ location_id: main.id, on_hand: 0 }] })
        .expect(200);
      const page2 = (await sf(`/products/${handle}`).expect(200)).body.data;
      expect(page2.variants.find((x: { id: string }) => x.id === v.id).available).toBe(false);

      // Emptied, it can be deactivated; then the product stops showing it.
      await other
        .patch(`/variants/${v.id}`, { levels: [{ location_id: warehouse.id, on_hand: 0 }] })
        .expect(200);
      await other.patch(`/locations/${warehouse.id}`, { status: "archived" }).expect(200);
      const last = (await other.get(`/products/${p.id}`).expect(200)).body.data as Product;
      expect(last.variants[0]!.levels.map((l) => l.location_id)).not.toContain(warehouse.id);
    });

    it("moves the main location", async () => {
      const second = (await other.post("/locations", { name: `Shop ${RUN}` }).expect(201)).body
        .data;
      const moved = (await other.patch(`/locations/${second.id}`, { is_default: true }).expect(200))
        .body.data;
      expect(moved.is_default).toBe(true);
      const list = (await other.get("/locations").expect(200)).body.data;
      expect(list.filter((l: { is_default: boolean }) => l.is_default)).toHaveLength(1);
      // Put it back so later runs start from the seeded main location.
      await other.patch(`/locations/${main.id}`, { is_default: true }).expect(200);
      await other.patch(`/locations/${second.id}`, { status: "archived" }).expect(200);
    });
  });
});
