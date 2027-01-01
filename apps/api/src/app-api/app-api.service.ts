import { Injectable } from "@nestjs/common";
import { Prisma } from "@cartforge/database";
import { PrismaService } from "../prisma/prisma.service";

/** A variant as an app sees it. `available` is left out without inventory:read. */
export interface AppApiVariant {
  id: string;
  title: string;
  sku: string | null;
  price_minor: number | null;
  compare_at_minor: number | null;
  currency: string | null;
  /** null: not tracked or sold when out of stock, so it never runs out. */
  available?: number | null;
}

export interface AppApiProduct {
  id: string;
  title: string;
  handle: string;
  status: string;
  vendor: string | null;
  product_type: string;
  updated_at: string;
  variants: AppApiVariant[];
}

export interface AppApiStock {
  variant_id: string;
  product_id: string;
  available: number | null;
}

const money = (v: bigint | null) => (v === null ? null : Number(v));

/**
 * What the app API reads from the main system. It returns only fields an app may see: never
 * costs, password hashes, staff notes or anything about other stores.
 */
@Injectable()
export class AppApiService {
  constructor(private readonly prisma: PrismaService) {}

  async store(storeId: string) {
    const s = await this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: {
        id: true,
        name: true,
        currency: true,
        locale: true,
        timezone: true,
        contact_email: true,
        business_country: true,
        weight_unit: true,
      },
    });
    return s;
  }

  /** By ids (in the order asked, missing ones left out), or a page ordered by id. */
  async products(
    storeId: string,
    q: { ids?: string[]; after?: string; limit: number },
    withStock: boolean,
  ): Promise<{ data: AppApiProduct[]; next: string | null }> {
    const rows = await this.prisma.product.findMany({
      where: {
        store_id: storeId,
        deleted_at: null,
        ...(q.ids ? { id: { in: q.ids } } : q.after ? { id: { gt: q.after } } : {}),
      },
      orderBy: { id: "asc" },
      take: q.ids ? q.ids.length : q.limit + 1,
      select: {
        id: true,
        title: true,
        handle: true,
        status: true,
        vendor: true,
        product_type: true,
        updated_at: true,
        variants: {
          where: { deleted_at: null },
          orderBy: [{ position: "asc" }, { id: "asc" }],
          select: {
            id: true,
            title: true,
            sku: true,
            price_minor: true,
            compare_at_minor: true,
            currency: true,
          },
        },
      },
    });
    const more = !q.ids && rows.length > q.limit;
    const page = more ? rows.slice(0, q.limit) : rows;
    const stock = withStock
      ? new Map(
          (
            await this.inventory(
              storeId,
              page.flatMap((p) => p.variants.map((v) => v.id)),
            )
          ).map((s) => [s.variant_id, s.available]),
        )
      : null;
    const data = page.map((p) => ({
      id: p.id,
      title: p.title,
      handle: p.handle,
      status: p.status,
      vendor: p.vendor,
      product_type: p.product_type,
      updated_at: p.updated_at.toISOString(),
      variants: p.variants.map((v) => ({
        id: v.id,
        title: v.title,
        sku: v.sku,
        price_minor: money(v.price_minor),
        compare_at_minor: money(v.compare_at_minor),
        currency: v.currency,
        ...(stock ? { available: stock.get(v.id) ?? null } : {}),
      })),
    }));
    if (q.ids) {
      const order = new Map(q.ids.map((id, i) => [id, i]));
      data.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    }
    return { data, next: more ? page.at(-1)!.id : null };
  }

  /**
   * Stock as the storefront counts it: on hand less reserved, over active locations that
   * fulfil online orders. Untracked variants, and those sold when out of stock, are null.
   */
  async inventory(storeId: string, variantIds: string[]): Promise<AppApiStock[]> {
    if (!variantIds.length) return [];
    const rows = await this.prisma.$queryRaw<
      { id: string; product_id: string; available: bigint | number | null }[]
    >`
      SELECT v.id, v.product_id,
        CASE WHEN NOT v.inventory_tracking OR v.continue_selling THEN NULL
          ELSE (SELECT COALESCE(SUM(l.on_hand - l.reserved), 0) FROM inventory_levels l
                  JOIN inventory_locations loc ON loc.id = l.location_id
                   AND loc.status = 'active' AND loc.fulfills_online_orders
                 WHERE l.variant_id = v.id) END AS available
      FROM product_variants v
      WHERE v.store_id = ${storeId}::uuid AND v.deleted_at IS NULL
        AND v.id IN (${Prisma.join(variantIds.map((id) => Prisma.sql`${id}::uuid`))})
      ORDER BY v.id`;
    return rows.map((r) => ({
      variant_id: r.id,
      product_id: r.product_id,
      available: r.available === null ? null : Number(r.available),
    }));
  }

  async customer(storeId: string, by: { id: string } | { email: string }) {
    const where =
      "id" in by
        ? { id: by.id, store_id: storeId }
        : { store_id: storeId, email: by.email.trim().toLowerCase() };
    const c = await this.prisma.customer.findFirst({
      where,
      select: {
        id: true,
        email: true,
        first_name: true,
        last_name: true,
        accepts_marketing: true,
        created_at: true,
      },
    });
    return c ? { ...c, created_at: c.created_at.toISOString() } : null;
  }
}
