import { randomBytes } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
import type { StockAlertView } from "@cartforge/types";
import { readAppSettings, type WishlistSettings } from "@cartforge/validation";
import { formatMoney } from "../common/money";
import { Mailer } from "../mail/mailer";
import { StoreBrand } from "../mail/store-brand";
import { DomainsService } from "../platform/domains.service";
import { PrismaService } from "../prisma/prisma.service";
// The back-in-stock email and the stock helpers belong to the Wishlist app (pure functions).
import { backInStockEmail, variantLabel, variantStock } from "@shopsyard-app/wishlist/api";

/** Storefront visits sweep for restocked variants at most this often per store. */
const SWEEP_MS = 5 * 60_000;
/** With the Wishlist app, the next batch for a short-stocked variant waits this long. */
const BATCH_GAP_MS = 86_400_000;
/** Requests kept per variant at most (guards against filling the table). */
const MAX_PER_VARIANT = 2000;

/** "Notify me when it's back": shoppers' requests, emailed once when the variant is buyable again. */
@Injectable()
export class StockAlertsService {
  private readonly log = new Logger(StockAlertsService.name);
  private readonly lastSweep = new Map<string, number>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly brands: StoreBrand,
    private readonly domains: DomainsService,
  ) {}

  /**
   * Saves a shopper's request; repeat requests for the same variant are merged.
   * `customerId`: a signed-in shopper (Wishlist app's one-tap Notify me).
   */
  async request(
    storeId: string,
    variantId: string,
    email: string,
    customerId?: string | null,
  ): Promise<boolean> {
    const variant = await this.prisma.productVariant.findFirst({
      where: {
        id: variantId,
        store_id: storeId,
        deleted_at: null,
        product: { status: "active", deleted_at: null },
      },
      select: { id: true },
    });
    if (!variant) return false;
    const pending = await this.prisma.stockAlert.count({
      where: { variant_id: variantId, notified_at: null },
    });
    if (pending >= MAX_PER_VARIANT) return true;
    await this.prisma.stockAlert.upsert({
      where: { variant_id_email: { variant_id: variantId, email: email.toLowerCase() } },
      create: {
        store_id: storeId,
        variant_id: variantId,
        email: email.toLowerCase(),
        customer_id: customerId ?? null,
      },
      update: {
        notified_at: null,
        created_at: new Date(),
        ...(customerId ? { customer_id: customerId } : {}),
      },
    });
    return true;
  }

  /** Waiting requests for the admin, newest first. */
  async list(storeId: string): Promise<StockAlertView[]> {
    const rows = await this.prisma.stockAlert.findMany({
      where: { store_id: storeId },
      orderBy: { created_at: "desc" },
      take: 500,
      include: {
        variant: {
          select: { id: true, title: true, product: { select: { id: true, title: true } } },
        },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      email: r.email,
      product_id: r.variant.product.id,
      product_title: r.variant.product.title,
      variant_id: r.variant.id,
      variant_title: r.variant.title,
      created_at: r.created_at.toISOString(),
      notified_at: r.notified_at?.toISOString() ?? null,
    }));
  }

  /**
   * Emails everyone waiting for a variant that is buyable again. Runs after stock
   * changes in the admin and, throttled, as shoppers browse. Never throws.
   */
  async sweep(storeId: string, force = false): Promise<number> {
    const now = Date.now();
    if (!force && now - (this.lastSweep.get(storeId) ?? 0) < SWEEP_MS) return 0;
    this.lastSweep.set(storeId, now);
    try {
      const ready = await this.prisma.$queryRaw<{ variant_id: string }[]>`
        SELECT DISTINCT a.variant_id FROM stock_alerts a
        JOIN product_variants v ON v.id = a.variant_id AND v.deleted_at IS NULL
        JOIN products p ON p.id = v.product_id AND p.status = 'active' AND p.deleted_at IS NULL
        WHERE a.store_id = ${storeId}::uuid AND a.notified_at IS NULL
          AND (NOT v.inventory_tracking OR v.continue_selling
               OR (SELECT COALESCE(SUM(l.on_hand - l.reserved), 0) FROM inventory_levels l
                     JOIN inventory_locations loc ON loc.id = l.location_id
                      AND loc.status = 'active' AND loc.fulfills_online_orders
                    WHERE l.variant_id = v.id) > 0)`;
      let sent = 0;
      for (const { variant_id } of ready) sent += await this.notifyVariant(storeId, variant_id);
      return sent;
    } catch (err) {
      this.log.error(`Back-in-stock sweep failed: ${(err as Error).message}`);
      return 0;
    }
  }

  /**
   * Emails everyone waiting for this variant, once each. Call only when it is buyable.
   * With the Wishlist app installed: its "Back in stock" switch applies, and when stock
   * is short only `batch_per_unit` shoppers per unit are emailed, first asked first; the
   * rest wait a day for the next batch. `force` (the admin's "Email waiting shoppers
   * now") skips the switch and the wait, not the batch size.
   */
  async notifyVariant(storeId: string, variantId: string, force = false): Promise<number> {
    const variant = await this.prisma.productVariant.findUnique({
      where: { id: variantId },
      select: {
        title: true,
        price_minor: true,
        product: { select: { id: true, title: true, handle: true } },
      },
    });
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { name: true, contact_email: true, currency: true },
    });
    if (!variant || !store) return 0;
    const app = await this.prisma.storeApp.findFirst({
      where: { store_id: storeId, app_key: "wishlist", status: "installed" },
      select: { settings: true },
    });
    const wl = app ? (readAppSettings("wishlist", app.settings) as WishlistSettings) : null;
    if (wl && !wl.back_in_stock_email && !force) return 0;
    let limit = MAX_PER_VARIANT;
    if (wl) {
      const units = (await variantStock(this.prisma, storeId, [variant.product.id])).find(
        (v) => v.id === variantId,
      )?.available;
      if (units !== null && units !== undefined) {
        limit = Math.min(limit, units * wl.batch_per_unit);
        if (!limit) return 0;
        if (!force) {
          const recent = await this.prisma.stockAlert.count({
            where: {
              variant_id: variantId,
              notified_at: { gt: new Date(Date.now() - BATCH_GAP_MS) },
            },
          });
          const waiting = await this.prisma.stockAlert.count({
            where: { variant_id: variantId, notified_at: null },
          });
          if (recent && waiting > limit) return 0;
        }
      }
    }
    // Claimed before sending, so two sweeps never email the same person twice.
    const claimed = await this.prisma.$queryRaw<{ id: string; email: string }[]>`
      UPDATE stock_alerts SET notified_at = now()
      WHERE id IN (
        SELECT id FROM stock_alerts
        WHERE variant_id = ${variantId}::uuid AND notified_at IS NULL
        ORDER BY created_at ASC, id ASC
        LIMIT ${limit}
        FOR UPDATE SKIP LOCKED)
      RETURNING id, email`;
    if (!claimed.length) return 0;
    const link =
      (await this.domains.storefrontLink(
        storeId,
        `/products/${variant.product.handle}?variant=${variantId}`,
      )) ?? undefined;
    const price =
      variant.price_minor === null ? "" : formatMoney(variant.price_minor, store.currency);
    const brand = await this.brands.of(storeId, store.name);
    for (const a of claimed) {
      // Logged for the Wishlist app's dashboard and daily email cap.
      const token = randomBytes(16).toString("hex");
      await this.prisma.wishlistEmail.create({
        data: {
          store_id: storeId,
          kind: "back_in_stock",
          email: a.email,
          product_id: variant.product.id,
          token,
        },
      });
      // With the app, the button and an open pixel go through the store's tracking links.
      const [click, pixel] = wl
        ? await Promise.all([
            this.domains.storefrontLink(storeId, `/wishlist/t/c/${token}`),
            this.domains.storefrontLink(storeId, `/wishlist/t/o/${token}`),
          ])
        : [null, null];
      // The merchant's words from Apps → Wishlist → Emails, when the app is installed.
      const mail = backInStockEmail(
        brand,
        {
          storeName: store.name,
          product: variant.product.title,
          variant: variantLabel(variant.title),
          price,
          link: link ? (click ?? link) : undefined,
          pixel: pixel ?? undefined,
        },
        wl?.emails,
      );
      await this.mailer.send({
        to: a.email,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        replyTo: store.contact_email ?? undefined,
        fromName: store.name,
        storeId,
      });
    }
    return claimed.length;
  }
}
