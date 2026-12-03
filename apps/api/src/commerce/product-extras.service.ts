import { Injectable } from "@nestjs/common";
import { convertAmount, shipsTo } from "@cartforge/checkout-engine";
import type { StorefrontOffer, StorefrontProductExtras } from "@cartforge/types";
import { StockAlertsService } from "../inventory/stock-alerts.service";
import { PrismaService } from "../prisma/prisma.service";
import { asTarget, discountStatus, type BuyJson } from "./discounts/discounts.service";
import type { ResolvedMarket } from "./markets/markets.service";
import { CommerceSettingsService, toShippingConfig } from "./settings.service";

/** "N people have ordered this" stays hidden below this many orders. */
export const MIN_ORDER_COUNT = 10;

/**
 * Product page extras (Foundry product page): the delivery estimate and live
 * offers in the shopper's market.
 */
@Injectable()
export class ProductExtrasService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: CommerceSettingsService,
    private readonly alerts: StockAlertsService,
  ) {}

  async extras(
    storeId: string,
    market: ResolvedMarket,
    productId: string,
  ): Promise<StorefrontProductExtras> {
    const [delivery, offers, order_count] = await Promise.all([
      this.delivery(storeId, market),
      this.offers(storeId, market, productId),
      this.orderCount(storeId, productId),
    ]);
    // Restocked variants are emailed as shoppers browse (throttled); never blocks the page.
    void this.alerts.sweep(storeId);
    return { delivery, offers, order_count };
  }

  /** Real orders that included the product, or null below MIN_ORDER_COUNT. */
  private async orderCount(storeId: string, productId: string): Promise<number | null> {
    const rows = await this.prisma.$queryRaw<{ n: bigint }[]>`
      SELECT count(DISTINCT oi.order_id)::bigint AS n
      FROM order_items oi JOIN orders o ON o.id = oi.order_id
      WHERE oi.store_id = ${storeId}::uuid AND oi.product_id = ${productId}::uuid
        AND o.status NOT IN ('canceled', 'refunded')`;
    const n = Number(rows[0]?.n ?? 0);
    return n >= MIN_ORDER_COUNT ? n : null;
  }

  /** The cheapest active method to the shopper's country (provinces and cities aside). */
  private async delivery(
    storeId: string,
    market: ResolvedMarket,
  ): Promise<StorefrontProductExtras["delivery"]> {
    const methods = (await this.settings.shippingMethods(storeId))
      .map(toShippingConfig)
      .filter((m) => m.active);
    if (!methods.length) return null;
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { business_country: true },
    });
    const country =
      (market.countries.length === 1 ? market.countries[0] : null) ??
      (store?.business_country &&
      (!market.countries.length || market.countries.includes(store.business_country))
        ? store.business_country
        : null) ??
      market.countries[0] ??
      methods.find((m) => m.countries.length)?.countries[0] ??
      null;
    // Region- or city-only methods don't promise delivery to the whole country.
    const usable = methods.filter(
      (m) =>
        !m.regions?.length &&
        !m.cities?.length &&
        (country ? shipsTo(m, { country }) : !m.countries.length) &&
        m.min_order_minor == null,
    );
    if (!usable.length) return null;
    const best = [...usable].sort((a, b) => a.price_minor - b.price_minor)[0]!;
    const frees = usable
      .map((m) => m.free_over_minor)
      .filter((v): v is number => v !== null && v !== undefined);
    const fx = (v: number) => convertAmount(v, market.pricing);
    return {
      country: country ?? "",
      price_minor: fx(best.price_minor),
      free_over_minor: frees.length ? fx(Math.min(...frees)) : null,
      min_days: best.min_days ?? null,
      max_days: best.max_days ?? null,
    };
  }

  /** Live automatic discounts that include this product. */
  private async offers(
    storeId: string,
    market: ResolvedMarket,
    productId: string,
  ): Promise<StorefrontOffer[]> {
    const rows = await this.prisma.discount.findMany({
      where: {
        store_id: storeId,
        method: "automatic",
        enabled: true,
        kind: { in: ["order", "products", "bxgy"] },
      },
      orderBy: { created_at: "asc" },
    });
    const now = new Date();
    const live = rows.filter(
      (d) =>
        discountStatus(d, now) === "active" &&
        (!d.market_ids.length || (market.id !== null && d.market_ids.includes(market.id))),
    );
    if (!live.length) return [];
    const collections = new Set(
      (
        await this.prisma.collectionProduct.findMany({
          where: { product_id: productId },
          select: { collection_id: true },
        })
      ).map((c) => c.collection_id),
    );
    const covers = (raw: unknown) => {
      const t = asTarget(raw);
      return (
        t.all ||
        t.product_ids.includes(productId) ||
        t.collection_ids.some((c) => collections.has(c))
      );
    };
    const fx = (v: bigint | number) => convertAmount(Number(v), market.pricing);
    return live.flatMap((d): StorefrontOffer[] => {
      const buy = d.kind === "bxgy" ? (d.buy as unknown as BuyJson | null) : null;
      if (d.kind === "products" && !covers(d.target)) return [];
      if (buy && !covers(buy.target)) return [];
      return [
        {
          id: d.id,
          title: d.title,
          kind: d.kind as StorefrontOffer["kind"],
          value_type: d.value_type === "fixed" ? "fixed" : "percent",
          value: d.value_type === "fixed" ? fx(d.value) : Number(d.value),
          min_quantity: buy ? buy.quantity : d.min_quantity,
          min_subtotal_minor: d.min_subtotal_minor === null ? null : fx(d.min_subtotal_minor),
          get_quantity: buy ? buy.get_quantity : null,
        },
      ];
    });
  }
}
