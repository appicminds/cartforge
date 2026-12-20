import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createPrismaClient } from "@cartforge/database";
import { SEED_STORES } from "@cartforge/database/seed";
import { readTable } from "../src/imports/csv";
import { api, createTestApp, login, RUN } from "./app";
import { TEST_ENV } from "./test-env";

const MAIN = SEED_STORES.main.id;
const PRODUCTS = 20;
const SIZES = 32;
const COLORS = 64;
const PER_PRODUCT = SIZES * COLORS; // 2,048, the most one product can have
const TOTAL = PRODUCTS * PER_PRODUCT; // 40,960: more than PostgreSQL's 32,767 bind parameters

/**
 * Exports of a store with more variants than one query can list as bind parameters.
 * The catalog is written with SQL (the API would take minutes) and removed afterwards.
 */
describe("CSV export of a very large catalog", () => {
  let app: INestApplication;
  let owner: ReturnType<typeof api>;
  const prisma = createPrismaClient(TEST_ENV.DATABASE_URL);
  const prefix = `big-${RUN}-`;

  const cleanup = () =>
    prisma.$executeRaw`DELETE FROM products WHERE store_id = ${MAIN}::uuid AND handle LIKE ${`${prefix}%`}`;

  beforeAll(async () => {
    app = await createTestApp();
    owner = api(app, await login(app, "owner@cartforge.test"), MAIN);
    await cleanup();
    await prisma.$transaction(
      async (tx) => {
        // Products created a second apart, in reverse handle order, so order is by creation.
        await tx.$executeRaw`
          INSERT INTO products (id, store_id, title, handle, product_type, status, created_at, updated_at)
          SELECT gen_random_uuid(), ${MAIN}::uuid, 'Big ' || ${RUN} || ' ' || n,
                 ${prefix} || lpad(n::text, 2, '0'), 'variable', 'active',
                 now() - make_interval(secs => n), now()
          FROM generate_series(1, ${PRODUCTS}::int) n`;
        await tx.$executeRaw`
          INSERT INTO product_options (id, store_id, product_id, name, position, created_at, updated_at)
          SELECT gen_random_uuid(), p.store_id, p.id, o.name, o.position, now(), now()
          FROM products p, (VALUES ('Size', 0), ('Color', 1)) o(name, position)
          WHERE p.store_id = ${MAIN}::uuid AND p.handle LIKE ${`${prefix}%`}`;
        await tx.$executeRaw`
          INSERT INTO product_option_values (id, store_id, option_id, value, position, created_at)
          SELECT gen_random_uuid(), o.store_id, o.id,
                 CASE o.name WHEN 'Size' THEN 'S' ELSE 'C' END || n, n, now()
          FROM product_options o
          JOIN products p ON p.id = o.product_id
          CROSS JOIN generate_series(1, ${COLORS}::int) n
          WHERE p.store_id = ${MAIN}::uuid AND p.handle LIKE ${`${prefix}%`}
            AND (o.name = 'Color' OR n <= ${SIZES}::int)`;
        await tx.$executeRaw`
          INSERT INTO product_variants (id, store_id, product_id, title, sku, position, price_minor,
                                        option_signature, created_at, updated_at)
          SELECT gen_random_uuid(), p.store_id, p.id, s.value || ' / ' || c.value,
                 p.handle || '-' || s.value || '-' || c.value,
                 (s.position - 1) * ${COLORS}::int + c.position, 1000 + s.position,
                 s.id || ',' || c.id, now(), now()
          FROM products p
          JOIN product_options so ON so.product_id = p.id AND so.name = 'Size'
          JOIN product_option_values s ON s.option_id = so.id
          JOIN product_options co ON co.product_id = p.id AND co.name = 'Color'
          JOIN product_option_values c ON c.option_id = co.id
          WHERE p.store_id = ${MAIN}::uuid AND p.handle LIKE ${`${prefix}%`}`;
        await tx.$executeRaw`
          INSERT INTO product_variant_option_values (variant_id, option_value_id)
          SELECT v.id, unnest(string_to_array(v.option_signature, ','))::uuid
          FROM product_variants v JOIN products p ON p.id = v.product_id
          WHERE p.store_id = ${MAIN}::uuid AND p.handle LIKE ${`${prefix}%`}`;
        await tx.$executeRaw`
          INSERT INTO inventory_levels (id, store_id, variant_id, location_id, on_hand, created_at, updated_at)
          SELECT gen_random_uuid(), v.store_id, v.id, l.id, v.position % 7, now(), now()
          FROM product_variants v
          JOIN products p ON p.id = v.product_id
          JOIN inventory_locations l ON l.store_id = v.store_id AND l.is_default
          WHERE p.store_id = ${MAIN}::uuid AND p.handle LIKE ${`${prefix}%`}`;
      },
      { timeout: 120_000 },
    );
  }, 180_000);

  afterAll(async () => {
    await cleanup();
    await prisma.$disconnect();
    await app.close();
  });

  const download = async (path: string) => {
    const res = await owner.get(path).expect(200);
    const { headers, rows } = readTable(Buffer.from(res.text, "utf8"));
    return rows.map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ""])));
  };

  it("exports every variant, products in creation order", async () => {
    const all = await download("/exports/products.csv");
    const ours = all.filter((r) => r.Handle!.startsWith(prefix));
    expect(ours).toHaveLength(TOTAL);
    // Oldest first: the product created first has the highest number.
    const handles = [...new Set(ours.map((r) => r.Handle))];
    expect(handles).toEqual(
      Array.from(
        { length: PRODUCTS },
        (_, i) => `${prefix}${String(PRODUCTS - i).padStart(2, "0")}`,
      ),
    );
    const [first, second] = ours;
    expect(first).toMatchObject({
      Title: `Big ${RUN} ${PRODUCTS}`,
      "Option1 Name": "Size",
      "Option1 Value": "S1",
      "Option2 Name": "Color",
      "Option2 Value": "C1",
      "Variant Price": "10.01",
      "Variant Inventory Qty": "1",
    });
    expect(second).toMatchObject({ Title: "", "Option1 Value": "S1", "Option2 Value": "C2" });
    const last = ours[PER_PRODUCT - 1]!;
    expect(last).toMatchObject({
      "Option1 Value": `S${SIZES}`,
      "Option2 Value": `C${COLORS}`,
      "Variant SKU": `${handles[0]}-S${SIZES}-C${COLORS}`,
      "Variant Price": `10.${SIZES}`,
    });
    expect(ours[PER_PRODUCT]).toMatchObject({ Handle: handles[1], "Option1 Name": "Size" });
  }, 120_000);

  it("exports stock for every variant and location", async () => {
    const locations = await prisma.inventoryLocation.count({
      where: { store_id: MAIN, status: "active" },
    });
    const all = await download("/exports/inventory.csv");
    const ours = all.filter((r) => r.Handle!.startsWith(prefix));
    expect(ours).toHaveLength(TOTAL * locations);
    // Sorted by product title, then variant position.
    expect(ours[0]).toMatchObject({
      Title: `Big ${RUN} 1`,
      "Option1 Value": "S1",
      "Option2 Value": "C1",
      "On hand (current)": "1",
    });
  }, 120_000);
});
