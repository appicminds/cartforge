import { randomBytes } from "node:crypto";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@cartforge/database";
import { wishlistEmailAllowance } from "@cartforge/types";
import { readAppSettings, type WishlistSettings } from "@cartforge/validation";
import { formatMoney } from "@cartforge/server-kit/money";
import { Mailer } from "@cartforge/server-kit/mail/mailer";
import { STOREFRONT_LINKS, type StorefrontLinks } from "@cartforge/server-kit/host";
import { StoreBrand } from "@cartforge/server-kit/mail/store-brand";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { wishlistEmail, type WishlistAutoEmail } from "./wishlist-emails";
import { variantLabel, variantStock, type VariantStock } from "./wishlist-stock";

const DAY = 86_400_000;
/** Items in one email at most; the rest wait for another day. */
const MAX_ITEMS = 4;
/** Saved items looked at per store per run (oldest due first). */
const SCAN = 5000;
/** The only kinds that count against the plan's allowance. */
const COUNTED: WishlistAutoEmail[] = ["price_drop", "low_stock", "reminder"];
/** Which item column marks each kind as sent. */
const STAMP = {
  price_drop: "price_emailed_at",
  low_stock: "low_emailed_at",
  reminder: "reminded_at",
} as const;

export interface WishlistCronResult {
  price_drop: number;
  low_stock: number;
  reminder: number;
  /** Shoppers with something due but held back by the monthly allowance. */
  waiting: number;
}

type Candidate = {
  id: string;
  product_id: string;
  variant_id: string | null;
  saved_price_minor: bigint;
  created_at: Date;
  price_emailed_at: Date | null;
  low_emailed_at: Date | null;
  reminded_at: Date | null;
  email: string;
  first_name: string | null;
  title: string;
  handle: string;
};

type Due = { item: Candidate; price: number; left: number | null; variant: string | null };

/**
 * The Wishlist app's own emails (docs/APPS.md §8): price drop, low stock and the
 * reminder. Run by the cron. Rules, in order:
 *   - only shoppers who said yes to the store's emails (accepts_marketing) and haven't
 *     unsubscribed from these;
 *   - at most one Wishlist email a day per shopper, back in stock included;
 *   - never over the plan's monthly allowance: what's due waits until the 1st;
 *   - each item gets each kind once.
 * One email carries up to 4 items of one kind: price drop first, then low stock, then
 * the reminder.
 */
@Injectable()
export class WishlistEmailsService {
  private readonly log = new Logger(WishlistEmailsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly brands: StoreBrand,
    @Inject(STOREFRONT_LINKS) private readonly domains: StorefrontLinks,
  ) {}

  async run(now = new Date(), onlyStoreId?: string): Promise<WishlistCronResult> {
    const result: WishlistCronResult = { price_drop: 0, low_stock: 0, reminder: 0, waiting: 0 };
    const apps = await this.prisma.storeApp.findMany({
      where: {
        app_key: "wishlist",
        status: "installed",
        ...(onlyStoreId && { store_id: onlyStoreId }),
      },
      select: { store_id: true, settings: true },
    });
    for (const a of apps) {
      const s = readAppSettings("wishlist", a.settings) as WishlistSettings;
      if (!s.price_drop_email && !s.low_stock_email && !s.reminder_email) continue;
      try {
        await this.runStore(a.store_id, s, now, result);
      } catch (err) {
        this.log.error(`Wishlist emails failed for a store: ${(err as Error).message}`);
      }
    }
    return result;
  }

  private async runStore(
    storeId: string,
    s: WishlistSettings,
    now: Date,
    result: WishlistCronResult,
  ): Promise<void> {
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { name: true, currency: true, plan: true, contact_email: true, status: true },
    });
    if (!store || store.status !== "active") return;
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const used = await this.prisma.wishlistEmail.count({
      where: { store_id: storeId, kind: { in: COUNTED }, sent_at: { gte: monthStart } },
    });
    let left = wishlistEmailAllowance(store.plan) - used;

    const dayAgo = new Date(now.getTime() - DAY);
    const rows = await this.prisma.$queryRaw<Candidate[]>`
      SELECT i.id, i.product_id, i.variant_id, i.saved_price_minor, i.created_at,
             i.price_emailed_at, i.low_emailed_at, i.reminded_at,
             lower(COALESCE(c.email, w.email)) AS email, c.first_name, p.title, p.handle
      FROM "wishlist"."wishlist_items" i
      JOIN "wishlist"."wishlists" w ON w.id = i.wishlist_id
      LEFT JOIN customers c ON c.id = w.customer_id
      JOIN products p ON p.id = i.product_id AND p.status = 'active' AND p.deleted_at IS NULL
      WHERE i.store_id = ${storeId}::uuid
        AND COALESCE(c.email, w.email) IS NOT NULL
        AND (i.price_emailed_at IS NULL OR i.low_emailed_at IS NULL OR i.reminded_at IS NULL)
        AND EXISTS (SELECT 1 FROM customers m WHERE m.store_id = i.store_id
                      AND m.email = lower(COALESCE(c.email, w.email)) AND m.accepts_marketing)
        AND NOT EXISTS (SELECT 1 FROM "wishlist"."wishlist_unsubscribes" u WHERE u.store_id = i.store_id
                      AND u.email = lower(COALESCE(c.email, w.email)))
        AND NOT EXISTS (SELECT 1 FROM "wishlist"."wishlist_emails" e WHERE e.store_id = i.store_id
                      AND e.email = lower(COALESCE(c.email, w.email)) AND e.sent_at > ${dayAgo})
      ORDER BY i.created_at ASC
      LIMIT ${SCAN}`;
    if (!rows.length) return;

    const stock = await variantStock(this.prisma, storeId, [
      ...new Set(rows.map((r) => r.product_id)),
    ]);
    const byProduct = new Map<string, VariantStock[]>();
    for (const v of stock) byProduct.set(v.product_id, [...(byProduct.get(v.product_id) ?? []), v]);

    // What is due, per shopper and kind.
    const due = new Map<string, Record<WishlistAutoEmail, Due[]>>();
    for (const r of rows) {
      const variants = byProduct.get(r.product_id) ?? [];
      const saved = r.variant_id ? variants.filter((v) => v.id === r.variant_id) : variants;
      if (!saved.length) continue;
      const prices = saved.map((v) => v.price_minor).filter((p): p is number => p !== null);
      if (!prices.length) continue;
      const price = Math.min(...prices);
      const untracked = saved.some((v) => v.available === null);
      const units = untracked ? null : saved.reduce((n, v) => n + (v.available ?? 0), 0);
      if (units === 0) continue; // sold out: back in stock covers it
      const d: Due = {
        item: r,
        price,
        left: units,
        variant: r.variant_id ? variantLabel(saved[0]!.title) : null,
      };
      const mine = due.get(r.email) ?? { price_drop: [], low_stock: [], reminder: [] };
      const savedPrice = Number(r.saved_price_minor);
      if (
        s.price_drop_email &&
        !r.price_emailed_at &&
        price < savedPrice &&
        price * 100 <= savedPrice * (100 - s.price_drop_percent)
      )
        mine.price_drop.push(d);
      else if (s.low_stock_email && !r.low_emailed_at && units !== null && units <= s.low_stock_at)
        mine.low_stock.push(d);
      else if (
        s.reminder_email &&
        !r.reminded_at &&
        r.created_at.getTime() <= now.getTime() - s.reminder_days * DAY
      )
        mine.reminder.push(d);
      else continue;
      due.set(r.email, mine);
    }

    const brand = await this.brands.of(storeId, store.name);
    for (const [email, kinds] of due) {
      const kind = (["price_drop", "low_stock", "reminder"] as const).find((k) => kinds[k].length);
      if (!kind) continue;
      let items = kinds[kind];
      if (kind === "reminder") items = await this.notBought(storeId, email, items);
      if (!items.length) continue;
      if (left <= 0) {
        result.waiting += 1;
        continue;
      }
      items = items.slice(0, MAX_ITEMS);
      if (await this.send(storeId, store, brand, email, kind, items, s.emails)) {
        result[kind] += 1;
        left -= 1;
      }
    }
  }

  /** Reminders skip what the shopper has ordered since saving it. */
  private async notBought(storeId: string, email: string, items: Due[]): Promise<Due[]> {
    const since = new Date(Math.min(...items.map((d) => d.item.created_at.getTime())));
    const bought = await this.prisma.$queryRaw<{ product_id: string }[]>`
      SELECT DISTINCT oi.product_id FROM orders o
      JOIN order_items oi ON oi.order_id = o.id
      WHERE o.store_id = ${storeId}::uuid AND lower(o.email) = ${email}
        AND o.status <> 'canceled' AND o.placed_at >= ${since}
        AND oi.product_id IN (${Prisma.join(items.map((d) => Prisma.sql`${d.item.product_id}::uuid`))})`;
    const got = new Set(bought.map((b) => b.product_id));
    const left = items.filter((d) => !got.has(d.item.product_id));
    // Bought ones never get a reminder.
    const done = items.filter((d) => got.has(d.item.product_id)).map((d) => d.item.id);
    if (done.length)
      await this.prisma.wishlistItem.updateMany({
        where: { id: { in: done }, reminded_at: null },
        data: { reminded_at: new Date() },
      });
    return left;
  }

  private async send(
    storeId: string,
    store: { name: string; currency: string; contact_email: string | null },
    brand: Awaited<ReturnType<StoreBrand["of"]>>,
    email: string,
    kind: WishlistAutoEmail,
    items: Due[],
    emails: WishlistSettings["emails"],
  ): Promise<boolean> {
    const token = randomBytes(16).toString("hex");
    const single = items.length === 1 && kind !== "reminder";
    const [click, pixel, unsubscribe, pics] = await Promise.all([
      this.domains.storefrontLink(storeId, `/wishlist/t/c/${token}`),
      this.domains.storefrontLink(storeId, `/wishlist/t/o/${token}`),
      this.domains.storefrontLink(storeId, `/wishlist/unsubscribe/${token}`),
      this.brands.itemImages(
        storeId,
        items.map((d) => ({
          id: d.item.id,
          product_id: d.item.product_id,
          variant_id: d.item.variant_id,
        })),
      ),
    ]);
    if (!click || !unsubscribe) return false;
    // Claimed before sending, so two runs never send the same thing twice.
    const column = STAMP[kind];
    const ids = items.map((d) => d.item.id);
    const claimed = await this.prisma.wishlistItem.updateMany({
      where: { id: { in: ids }, [column]: null },
      data: { [column]: new Date() },
    });
    if (claimed.count !== ids.length) return false;
    await this.prisma.wishlistEmail.create({
      data: {
        store_id: storeId,
        kind,
        email,
        product_id: single ? items[0]!.item.product_id : null,
        token,
      },
    });
    const money = (m: number | bigint) => formatMoney(BigInt(m), store.currency);
    const mail = wishlistEmail(
      kind,
      brand,
      {
        storeName: store.name,
        firstName: items[0]!.item.first_name,
        items: items.map((d) => ({
          title: d.item.title,
          variant: d.variant,
          price: money(d.price),
          ...(kind === "price_drop" && { was: money(d.item.saved_price_minor) }),
          ...(kind === "low_stock" && d.left !== null && { left: d.left }),
          image: pics.get(d.item.id),
        })),
        link: click,
        unsubscribe,
        pixel: pixel ?? undefined,
      },
      emails,
    );
    await this.mailer.send({
      to: email,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      fromName: store.name,
      storeId,
      replyTo: store.contact_email ?? undefined,
      headers: { "List-Unsubscribe": `<${unsubscribe}>` },
    });
    return true;
  }

  /**
   * An open (pixel) or click (button) from any Wishlist email. A click answers with
   * where to go: the product for a one-item email, else the wishlist page.
   */
  async event(
    storeId: string,
    token: string,
    kind: "open" | "click",
  ): Promise<{ path: string } | null> {
    const row = await this.prisma.wishlistEmail.findFirst({
      where: { store_id: storeId, token },
      select: { id: true, product_id: true, opened_at: true, clicked_at: true },
    });
    if (!row) return null;
    const now = new Date();
    if (!row.opened_at || (kind === "click" && !row.clicked_at))
      await this.prisma.wishlistEmail.update({
        where: { id: row.id },
        data: {
          opened_at: row.opened_at ?? now,
          ...(kind === "click" && { clicked_at: row.clicked_at ?? now }),
        },
      });
    if (row.product_id) {
      const p = await this.prisma.product.findFirst({
        where: { id: row.product_id, store_id: storeId, deleted_at: null, status: "active" },
        select: { handle: true },
      });
      if (p) return { path: `/products/${p.handle}` };
    }
    return { path: "/wishlist" };
  }

  /** The unsubscribe page: whether this email's address is already out. Null = unknown link. */
  async unsubscribed(storeId: string, token: string): Promise<boolean | null> {
    const row = await this.prisma.wishlistEmail.findFirst({
      where: { store_id: storeId, token },
      select: { email: true },
    });
    if (!row) return null;
    return !!(await this.prisma.wishlistUnsubscribe.findUnique({
      where: { store_id_email: { store_id: storeId, email: row.email } },
      select: { id: true },
    }));
  }

  /** No more price-drop, low-stock or reminder emails to this address (back in stock still goes: they asked). */
  async unsubscribe(storeId: string, token: string): Promise<boolean> {
    const row = await this.prisma.wishlistEmail.findFirst({
      where: { store_id: storeId, token },
      select: { email: true },
    });
    if (!row) return false;
    await this.prisma.wishlistUnsubscribe.upsert({
      where: { store_id_email: { store_id: storeId, email: row.email } },
      create: { store_id: storeId, email: row.email },
      update: {},
    });
    return true;
  }
}
