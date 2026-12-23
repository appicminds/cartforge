import { Injectable } from "@nestjs/common";
import { Prisma } from "@cartforge/database";
import {
  BASE_COLORS,
  guessBaseColors,
  type BaseColor,
  type StoreColorView,
} from "@cartforge/types";
import type { StoreColorInput, StoreColorUpdateInput } from "@cartforge/validation";
import { AuditService } from "../audit/audit.service";
import { AppException } from "../common/app-exception";
import { PrismaService } from "../prisma/prisma.service";
import type { CatalogActor } from "./categories.service";

type Client = Prisma.TransactionClient | PrismaService;

/** Option names that mean colour, as in isColorOption (@cartforge/types). */
const COLOR_OPTION = Prisma.sql`o.name ~* '^\\s*(colou?r|shade)s?\\s*$'`;

const key = (name: string) => name.trim().toLowerCase();
const bases = (a: string[]): BaseColor[] =>
  a.filter((b): b is BaseColor => (BASE_COLORS as readonly string[]).includes(b));

/**
 * Colours a product saved with a swatch join the library when it doesn't have them yet,
 * so they're offered on the next product. An existing entry is left as it is.
 */
export async function addToColorLibrary(
  client: Client,
  storeId: string,
  colors: { name: string; hex: string }[],
): Promise<void> {
  const seen = new Set<string>();
  const rows = colors.filter(
    (c) => c.name.trim() && !seen.has(key(c.name)) && seen.add(key(c.name)),
  );
  if (!rows.length) return;
  await client.storeColor.createMany({
    data: rows.map((c) => ({
      store_id: storeId,
      name: c.name.trim(),
      name_key: key(c.name),
      hex: c.hex.toLowerCase(),
      base_colors: guessBaseColors(c.name, c.hex),
    })),
    skipDuplicates: true,
  });
}

/**
 * The store's colour library (like Shopify's colour entries). Products keep a copy of the
 * name and swatch on their option values; changing an entry here updates every copy.
 */
@Injectable()
export class ColorsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(storeId: string): Promise<StoreColorView[]> {
    const rows = await this.prisma.$queryRaw<
      {
        id: string;
        name: string;
        hex: string;
        base_colors: string[] | null;
        products: number;
        created_at: Date;
        updated_at: Date;
      }[]
    >`
      SELECT c.id, c.name, c.hex, c.base_colors, c.created_at, c.updated_at,
             (SELECT count(DISTINCT o.product_id)::int
                FROM product_option_values v
                JOIN product_options o ON o.id = v.option_id
                JOIN products p ON p.id = o.product_id AND p.deleted_at IS NULL
               WHERE o.store_id = c.store_id AND ${COLOR_OPTION} AND lower(v.value) = c.name_key
             ) AS products
        FROM store_colors c
       WHERE c.store_id = ${storeId}::uuid
       ORDER BY lower(c.name)`;
    // Colours carried over from products (the migration) get their base colours once.
    for (const r of rows.filter((x) => !x.base_colors?.length)) {
      r.base_colors = guessBaseColors(r.name, r.hex);
      await this.prisma.storeColor.update({
        where: { id: r.id },
        data: { base_colors: r.base_colors },
      });
    }
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      hex: r.hex,
      base_colors: bases(r.base_colors ?? []),
      products: r.products,
      created_at: r.created_at.toISOString(),
      updated_at: r.updated_at.toISOString(),
    }));
  }

  private async view(storeId: string, id: string): Promise<StoreColorView> {
    const found = (await this.list(storeId)).find((c) => c.id === id);
    if (!found) throw AppException.notFound("Color");
    return found;
  }

  private taken(name: string) {
    return AppException.conflict(`There's already a color called "${name.trim()}".`, [
      { path: "name", message: `There's already a color called "${name.trim()}".` },
    ]);
  }

  async create(input: StoreColorInput, actor: CatalogActor): Promise<StoreColorView> {
    const id = await this.prisma.$transaction(async (tx) => {
      const dupe = await tx.storeColor.findUnique({
        where: { store_id_name_key: { store_id: actor.store_id, name_key: key(input.name) } },
      });
      if (dupe) throw this.taken(input.name);
      const row = await tx.storeColor.create({
        data: {
          store_id: actor.store_id,
          name: input.name,
          name_key: key(input.name),
          hex: input.hex,
          base_colors: input.base_colors ?? guessBaseColors(input.name, input.hex),
        },
      });
      // Products that already have a value by this name take the colour.
      await this.applyToProducts(tx, actor.store_id, row.name_key, { hex: row.hex });
      await this.audit.recordIn(tx, {
        action: "color.created",
        resource_type: "color",
        resource_id: row.id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { name: row.name, hex: row.hex },
        request_id: actor.request_id,
      });
      return row.id;
    });
    return this.view(actor.store_id, id);
  }

  async update(
    id: string,
    input: StoreColorUpdateInput,
    actor: CatalogActor,
  ): Promise<StoreColorView> {
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.storeColor.findFirst({ where: { id, store_id: actor.store_id } });
      if (!row) throw AppException.notFound("Color");
      const name = input.name ?? row.name;
      const newKey = key(name);
      if (newKey !== row.name_key) {
        const dupe = await tx.storeColor.findUnique({
          where: { store_id_name_key: { store_id: actor.store_id, name_key: newKey } },
        });
        if (dupe) throw this.taken(name);
        // A product with both names would end up with the same value twice.
        const [{ clash } = { clash: 0 }] = await tx.$queryRaw<{ clash: number }[]>`
          SELECT count(DISTINCT o.product_id)::int AS clash
            FROM product_options o
            JOIN product_option_values a ON a.option_id = o.id AND lower(a.value) = ${row.name_key}
            JOIN product_option_values b ON b.option_id = o.id AND lower(b.value) = ${newKey}
           WHERE o.store_id = ${actor.store_id}::uuid AND ${COLOR_OPTION}`;
        if (clash)
          throw AppException.conflict(
            `${clash === 1 ? "A product already has" : `${clash} products already have`} both "${row.name}" and "${name}". Remove one of them from ${clash === 1 ? "it" : "them"} first.`,
            [{ path: "name", message: `Some products already have a color called "${name}".` }],
          );
      }
      const hex = input.hex ?? row.hex;
      await tx.storeColor.update({
        where: { id },
        data: {
          name,
          name_key: newKey,
          hex,
          ...(input.base_colors ? { base_colors: input.base_colors } : {}),
        },
      });
      await this.applyToProducts(tx, actor.store_id, row.name_key, {
        hex,
        rename: name !== row.name ? name : undefined,
      });
      await this.audit.recordIn(tx, {
        action: "color.updated",
        resource_type: "color",
        resource_id: id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { from: { name: row.name, hex: row.hex }, to: { name, hex } },
        request_id: actor.request_id,
      });
    });
    return this.view(actor.store_id, id);
  }

  /** Products keep their values and swatches; the colour is just no longer offered. */
  async remove(id: string, actor: CatalogActor): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.storeColor.findFirst({ where: { id, store_id: actor.store_id } });
      if (!row) throw AppException.notFound("Color");
      await tx.storeColor.delete({ where: { id } });
      await this.audit.recordIn(tx, {
        action: "color.deleted",
        resource_type: "color",
        resource_id: id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { name: row.name },
        request_id: actor.request_id,
      });
    });
  }

  /**
   * Every colour option value called `nameKey` (any case) takes the swatch, and the new
   * name when renamed; renamed values' variants get their titles ("Crimson / M") again.
   */
  private async applyToProducts(
    tx: Prisma.TransactionClient,
    storeId: string,
    nameKey: string,
    change: { hex: string; rename?: string },
  ): Promise<void> {
    const changed = await tx.$queryRaw<{ id: string }[]>`
      UPDATE product_option_values v
         SET swatch = ${change.hex}, value = COALESCE(${change.rename ?? null}::varchar, v.value)
        FROM product_options o
       WHERE o.id = v.option_id AND o.store_id = ${storeId}::uuid AND ${COLOR_OPTION}
         AND lower(v.value) = ${nameKey}
      RETURNING v.id`;
    if (!change.rename || !changed.length) return;
    const ids = changed.map((r) => r.id);
    await tx.$executeRaw`
      UPDATE product_variants pv
         SET title = t.title, updated_at = now()
        FROM (SELECT vov.variant_id, string_agg(val.value, ' / ' ORDER BY o.position) AS title
                FROM product_variant_option_values vov
                JOIN product_option_values val ON val.id = vov.option_value_id
                JOIN product_options o ON o.id = val.option_id
               WHERE vov.variant_id IN (SELECT variant_id FROM product_variant_option_values
                                         WHERE option_value_id = ANY(${ids}::uuid[]))
               GROUP BY vov.variant_id) t
       WHERE pv.id = t.variant_id`;
  }
}
