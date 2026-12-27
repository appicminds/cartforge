import { Prisma } from "@cartforge/database";
import type { PrismaService } from "@cartforge/server-kit/prisma";

/** A variant's price and what can be sold now (null = not tracked, always available). */
export interface VariantStock {
  id: string;
  product_id: string;
  title: string;
  price_minor: number | null;
  available: number | null;
}

/**
 * Live variants of the given products with their store-currency price and sellable
 * stock: on hand minus held, at active locations that fulfil online orders (the same
 * rule as checkout and the back-in-stock sweep).
 */
export async function variantStock(
  prisma: PrismaService,
  storeId: string,
  productIds: string[],
): Promise<VariantStock[]> {
  if (!productIds.length) return [];
  const rows = await prisma.$queryRaw<
    {
      id: string;
      product_id: string;
      title: string;
      price_minor: bigint | null;
      available: bigint | number | null;
    }[]
  >`
    SELECT v.id, v.product_id, v.title, v.price_minor,
      CASE WHEN NOT v.inventory_tracking OR v.continue_selling THEN NULL
        ELSE (SELECT COALESCE(SUM(l.on_hand - l.reserved), 0) FROM inventory_levels l
                JOIN inventory_locations loc ON loc.id = l.location_id
                 AND loc.status = 'active' AND loc.fulfills_online_orders
               WHERE l.variant_id = v.id) END AS available
    FROM product_variants v
    WHERE v.store_id = ${storeId}::uuid AND v.deleted_at IS NULL
      AND v.product_id IN (${Prisma.join(productIds.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY v.position ASC, v.id ASC`;
  return rows.map((r) => ({
    id: r.id,
    product_id: r.product_id,
    title: r.title,
    price_minor: r.price_minor === null ? null : Number(r.price_minor),
    available: r.available === null ? null : Math.max(0, Number(r.available)),
  }));
}

/** Units that can be sold across a product's variants; null when any is untracked. */
export function productAvailable(variants: VariantStock[]): number | null {
  let total = 0;
  for (const v of variants) {
    if (v.available === null) return null;
    total += v.available;
  }
  return total;
}

/** The lowest store-currency price of a product's variants. */
export function productPrice(variants: VariantStock[]): number | null {
  const prices = variants.map((v) => v.price_minor).filter((p): p is number => p !== null);
  return prices.length ? Math.min(...prices) : null;
}

/** "M" for a size, null for a product's only ("Default") variant. */
export const variantLabel = (title: string) => (title && title !== "Default" ? title : null);
