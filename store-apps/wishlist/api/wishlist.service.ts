import { Inject, Injectable } from "@nestjs/common";
import type { Prisma as PrismaNs } from "@cartforge/database";
import type {
  WishlistRequestView,
  WishlistStockState,
  WishlistWantedProduct,
} from "@cartforge/types";
import type {
  WishlistRequestsQuery,
  WishlistSettings,
  WishlistWantedQuery,
} from "@cartforge/validation";
import { AppException } from "@cartforge/server-kit/errors";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { STOCK_ALERTS, type StockAlerts } from "@cartforge/server-kit/host";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { productAvailable, variantLabel, variantStock } from "./wishlist-stock";

const DAY_MS = 86_400_000;
/** An order counts for an email when it is placed within this long after the email. */
export const WISHLIST_ATTRIBUTION_DAYS = 7;

/** Apps → Wishlist: Most wanted and Requests (docs/APPS.md §8.3). */
@Injectable()
export class WishlistService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly extensions: ExtensionsService,
    @Inject(STOCK_ALERTS) private readonly alerts: StockAlerts,
  ) {}

  async settings(storeId: string): Promise<WishlistSettings> {
    return (await this.extensions.settingsOf(storeId, "wishlist")) as WishlistSettings;
  }

  /** Products with saves or waiting requests, the most wanted first. */
  async mostWanted(
    storeId: string,
    q: WishlistWantedQuery,
    limit = 200,
  ): Promise<WishlistWantedProduct[]> {
    const [saves, waiting] = await Promise.all([
      this.prisma.$queryRaw<{ product_id: string; n: bigint; last: Date }[]>`
        SELECT product_id, COUNT(*) AS n, MAX(created_at) AS last FROM "wishlist"."wishlist_items"
        WHERE store_id = ${storeId}::uuid GROUP BY product_id`,
      this.prisma.$queryRaw<{ product_id: string; variant_id: string; n: bigint }[]>`
        SELECT v.product_id, a.variant_id, COUNT(*) AS n FROM stock_alerts a
        JOIN product_variants v ON v.id = a.variant_id
        WHERE a.store_id = ${storeId}::uuid AND a.notified_at IS NULL
        GROUP BY v.product_id, a.variant_id`,
    ]);
    const ids = [
      ...new Set([...saves.map((s) => s.product_id), ...waiting.map((w) => w.product_id)]),
    ];
    if (!ids.length) return [];
    const products = await this.prisma.product.findMany({
      where: {
        id: { in: ids },
        store_id: storeId,
        deleted_at: null,
        ...(q.q ? { title: { contains: q.q, mode: "insensitive" as const } } : {}),
      },
      select: { id: true, title: true },
    });
    const keep = products.map((p) => p.id);
    const [stock, images, settings] = await Promise.all([
      variantStock(this.prisma, storeId, keep),
      this.images(keep),
      this.settings(storeId),
    ]);
    const saveBy = new Map(saves.map((s) => [s.product_id, s]));
    const waitBy = new Map<string, Map<string, number>>();
    for (const w of waiting) {
      const m = waitBy.get(w.product_id) ?? new Map<string, number>();
      m.set(w.variant_id, Number(w.n));
      waitBy.set(w.product_id, m);
    }
    const rows = products.map((p): WishlistWantedProduct => {
      const variants = stock.filter((v) => v.product_id === p.id);
      const waits = waitBy.get(p.id) ?? new Map<string, number>();
      const waitingTotal = [...waits.values()].reduce((a, b) => a + b, 0);
      const soldOut = variants.filter((v) => v.available === 0 && (waits.get(v.id) ?? 0) > 0);
      const available = productAvailable(variants);
      const state: WishlistStockState =
        available === 0 || soldOut.length
          ? "sold_out"
          : available !== null && available <= settings.low_stock_at
            ? "low"
            : "in_stock";
      const mostAsked = [...soldOut].sort(
        (a, b) => (waits.get(b.id) ?? 0) - (waits.get(a.id) ?? 0),
      )[0];
      const s = saveBy.get(p.id);
      return {
        product_id: p.id,
        title: p.title,
        image_url: images.get(p.id) ?? null,
        variant_title: variantLabel((mostAsked ?? variants[0])?.title ?? ""),
        saves: Number(s?.n ?? 0),
        waiting: waitingTotal,
        stock: state,
        available,
        sold_out_variants: soldOut
          .map((v) => variantLabel(v.title))
          .filter((t): t is string => !!t),
        last_saved_at: s?.last ? new Date(s.last).toISOString() : null,
      };
    });
    return rows
      .filter(
        (r) =>
          q.filter === "all" ||
          (q.filter === "sold_out" ? r.stock === "sold_out" : r.stock === "low"),
      )
      .sort((a, b) => b.saves + b.waiting - (a.saves + a.waiting) || a.title.localeCompare(b.title))
      .slice(0, limit);
  }

  /** Notify me requests, newest first, with what happened after the email. */
  async requests(
    storeId: string,
    q: WishlistRequestsQuery,
  ): Promise<{ data: WishlistRequestView[]; total: number; waiting: number; sent: number }> {
    const where: PrismaNs.StockAlertWhereInput = {
      store_id: storeId,
      ...(q.status === "waiting"
        ? { notified_at: null }
        : q.status === "sent"
          ? { notified_at: { not: null } }
          : {}),
      ...(q.q
        ? {
            OR: [
              { email: { contains: q.q.toLowerCase() } },
              { variant: { product: { title: { contains: q.q, mode: "insensitive" } } } },
            ],
          }
        : {}),
    };
    const [rows, total, waiting, sent] = await Promise.all([
      this.prisma.stockAlert.findMany({
        where,
        orderBy: { created_at: "desc" },
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
        include: {
          variant: {
            select: { id: true, title: true, product: { select: { id: true, title: true } } },
          },
        },
      }),
      this.prisma.stockAlert.count({ where }),
      this.prisma.stockAlert.count({ where: { store_id: storeId, notified_at: null } }),
      this.prisma.stockAlert.count({ where: { store_id: storeId, notified_at: { not: null } } }),
    ]);
    return { data: await this.withOutcome(storeId, rows), total, waiting, sent };
  }

  /** Every request as CSV (Requests → Export). Shoppers' emails: this store's only. */
  async requestsCsv(storeId: string): Promise<string> {
    const rows = await this.prisma.stockAlert.findMany({
      where: { store_id: storeId },
      orderBy: { created_at: "desc" },
      take: 50_000,
      include: {
        variant: {
          select: { id: true, title: true, product: { select: { id: true, title: true } } },
        },
      },
    });
    const views = await this.withOutcome(storeId, rows);
    const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    // Spreadsheets run cells that start with = + - @ as formulas.
    const safe = (v: string) => cell(/^[=+\-@]/.test(v) ? `'${v}` : v);
    const lines = [
      "Email,Signed in,Product,Size,Asked,Emailed,Clicked,Ordered",
      ...views.map((r) =>
        [
          r.email,
          r.signed_in ? "Yes" : "No",
          r.product_title,
          variantLabel(r.variant_title) ?? "",
          r.created_at,
          r.notified_at ?? "",
          r.clicked_at ?? "",
          r.ordered ? "Yes" : "No",
        ]
          .map(safe)
          .join(","),
      ),
    ];
    return lines.join("\n") + "\n";
  }

  /**
   * "Email waiting now": emails everyone waiting for this product's sizes that are
   * buyable again, without waiting for the next check. Refused while still sold out.
   */
  async notifyNow(storeId: string, productId: string): Promise<{ sent: number }> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, store_id: storeId, deleted_at: null },
      select: { id: true },
    });
    if (!product) throw AppException.notFound("Product");
    const ready = (await variantStock(this.prisma, storeId, [productId])).filter(
      (v) => v.available === null || v.available > 0,
    );
    const waiting = ready.length
      ? await this.prisma.stockAlert.count({
          where: {
            store_id: storeId,
            notified_at: null,
            variant_id: { in: ready.map((v) => v.id) },
          },
        })
      : 0;
    if (!waiting)
      throw AppException.conflict(
        ready.length
          ? "Nobody is waiting for this product."
          : "It's still sold out. Add stock first.",
      );
    let sent = 0;
    for (const v of ready) sent += await this.alerts.notifyVariant(storeId, v.id, true);
    return { sent };
  }

  /** The 30-day purge after uninstall: wishlists, saved items and the email log. */
  async purgeStore(tx: PrismaNs.TransactionClient, storeId: string): Promise<void> {
    await tx.wishlistItem.deleteMany({ where: { store_id: storeId } });
    await tx.wishlist.deleteMany({ where: { store_id: storeId } });
    await tx.wishlistEmail.deleteMany({ where: { store_id: storeId } });
    // Unsubscribes are kept, so a reinstall never emails someone who said no.
  }

  private async withOutcome(
    storeId: string,
    rows: {
      id: string;
      email: string;
      customer_id: string | null;
      created_at: Date;
      notified_at: Date | null;
      variant: { id: string; title: string; product: { id: string; title: string } };
    }[],
  ): Promise<WishlistRequestView[]> {
    const sent = rows.filter((r) => r.notified_at);
    const emails = sent.length
      ? await this.prisma.wishlistEmail.findMany({
          where: {
            store_id: storeId,
            kind: "back_in_stock",
            email: { in: [...new Set(sent.map((r) => r.email))] },
            product_id: { in: [...new Set(sent.map((r) => r.variant.product.id))] },
          },
          select: { email: true, product_id: true, sent_at: true, clicked_at: true },
        })
      : [];
    const orders = sent.length
      ? await this.prisma.$queryRaw<{ email: string; product_id: string; placed_at: Date }[]>`
          SELECT lower(o.email) AS email, i.product_id, o.placed_at FROM orders o
          JOIN order_items i ON i.order_id = o.id
          WHERE o.store_id = ${storeId}::uuid AND o.email IS NOT NULL
            AND lower(o.email) = ANY(${[...new Set(sent.map((r) => r.email))]}::text[])
            AND i.product_id = ANY(${[...new Set(sent.map((r) => r.variant.product.id))]}::uuid[])
            AND o.placed_at >= ${new Date(Math.min(...sent.map((r) => r.notified_at!.getTime())))}`
      : [];
    return rows.map((r) => {
      const mail = emails.find((e) => e.email === r.email && e.product_id === r.variant.product.id);
      const sentAt = r.notified_at?.getTime();
      const ordered =
        sentAt !== undefined &&
        orders.some(
          (o) =>
            o.email === r.email &&
            o.product_id === r.variant.product.id &&
            o.placed_at.getTime() >= sentAt &&
            o.placed_at.getTime() < sentAt + WISHLIST_ATTRIBUTION_DAYS * DAY_MS,
        );
      return {
        id: r.id,
        email: r.email,
        signed_in: r.customer_id !== null,
        product_id: r.variant.product.id,
        product_title: r.variant.product.title,
        variant_id: r.variant.id,
        variant_title: r.variant.title,
        created_at: r.created_at.toISOString(),
        notified_at: r.notified_at?.toISOString() ?? null,
        clicked_at: mail?.clicked_at?.toISOString() ?? null,
        ordered,
      };
    });
  }

  /** Each product's first photo. */
  async images(productIds: string[]): Promise<Map<string, string>> {
    if (!productIds.length) return new Map();
    const media = await this.prisma.productMedia.findMany({
      where: { product_id: { in: productIds }, asset: { mime_type: { startsWith: "image/" } } },
      orderBy: [{ is_primary: "desc" }, { position: "asc" }],
      select: { product_id: true, asset: { select: { url: true } } },
    });
    const out = new Map<string, string>();
    for (const m of media) if (!out.has(m.product_id)) out.set(m.product_id, m.asset.url);
    return out;
  }
}
