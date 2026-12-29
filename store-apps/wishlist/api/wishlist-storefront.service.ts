import { createHash, randomBytes } from "node:crypto";
import { Inject, Injectable } from "@nestjs/common";
import {
  maskEmail,
  type StorefrontNotifyResult,
  type StorefrontSharedWishlist,
  type StorefrontWishlist,
  type StorefrontWishlistConfig,
  type StorefrontWishlistItem,
} from "@cartforge/types";
import {
  wishlistGuestKeySchema,
  type StorefrontNotifyInput,
  type StorefrontWishlistAddInput,
  type WishlistSettings,
} from "@cartforge/validation";
import { AppException } from "@cartforge/server-kit/errors";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { PrismaService } from "@cartforge/server-kit/prisma";
import {
  CUSTOMER_SESSIONS,
  STOCK_ALERTS,
  STOREFRONT_CATALOG,
  type CustomerSessions,
  type StockAlerts,
  type StorefrontCatalog,
  type StorefrontMarket,
} from "@cartforge/server-kit/host";
import { productPrice, variantLabel, variantStock } from "./wishlist-stock";

/** Saved products per list at most (guards against filling the table). */
export const WISHLIST_MAX_ITEMS = 200;
const DAY_MS = 86_400_000;

/** Who is asking: a signed-in customer's token and/or a guest browser's key. */
export interface WishlistShopper {
  customerToken?: string;
  guestKey?: string;
}

type Owner = { customerId: string | null; guestHash: string | null };

const hashKey = (key: string) => createHash("sha256").update(key).digest("hex");

/** The Wishlist app on the storefront (docs/APPS.md §8.2). Never shows other shoppers' data. */
@Injectable()
export class WishlistStorefrontService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly extensions: ExtensionsService,
    @Inject(CUSTOMER_SESSIONS) private readonly accounts: CustomerSessions,
    @Inject(STOREFRONT_CATALOG) private readonly storefront: StorefrontCatalog,
    @Inject(STOCK_ALERTS) private readonly alerts: StockAlerts,
  ) {}

  /** The app's settings; 404 while it isn't installed, so the theme draws no hearts. */
  async settings(storeId: string): Promise<WishlistSettings> {
    const s = await this.extensions.settingsOf(storeId, "wishlist");
    if (!s) throw AppException.notFound("Wishlist");
    return s as WishlistSettings;
  }

  async config(storeId: string): Promise<StorefrontWishlistConfig> {
    const s = await this.settings(storeId);
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { name: true },
    });
    return {
      enabled: true,
      card_heart: s.card_heart,
      card_corner: s.card_corner,
      product_heart: s.product_heart,
      header_heart: s.header_heart,
      icon: s.icon,
      guests: s.guests,
      share: s.share,
      show_count: s.show_count,
      one_tap_notify: s.one_tap_notify,
      notify_consent: s.notify_consent,
      notify_add_to_wishlist: s.notify_add_to_wishlist,
      consent_text: `Send me news and offers from ${store?.name ?? "this store"}. Unsubscribe any time.`,
    };
  }

  async get(
    storeId: string,
    market: StorefrontMarket,
    who: WishlistShopper,
  ): Promise<StorefrontWishlist> {
    const s = await this.settings(storeId);
    const owner = await this.owner(storeId, who, s);
    const list = await this.find(storeId, owner);
    if (!list)
      return { items: [], product_ids: [], share_token: null, signed_in: !!owner.customerId };
    const items = await this.prisma.wishlistItem.findMany({
      where: { wishlist_id: list.id },
      orderBy: { created_at: "desc" },
    });
    const email = list.customer?.email ?? list.email ?? null;
    return {
      items: await this.view(storeId, market, items, email),
      product_ids: items.map((i) => i.product_id),
      share_token: s.share ? list.share_token : null,
      signed_in: !!owner.customerId,
    };
  }

  /** Saves a product (again: no change). Guests need the store to allow guest lists. */
  async add(
    storeId: string,
    market: StorefrontMarket,
    who: WishlistShopper,
    body: StorefrontWishlistAddInput,
  ): Promise<StorefrontWishlist> {
    const s = await this.settings(storeId);
    const owner = await this.owner(storeId, who, s);
    const product = await this.prisma.product.findFirst({
      where: { id: body.product_id, store_id: storeId, status: "active", deleted_at: null },
      select: { id: true },
    });
    if (!product) throw AppException.notFound("Product");
    const stock = await variantStock(this.prisma, storeId, [product.id]);
    if (body.variant_id && !stock.some((v) => v.id === body.variant_id))
      throw AppException.notFound("Variant");
    const list = await this.findOrCreate(storeId, owner);
    const count = await this.prisma.wishlistItem.count({ where: { wishlist_id: list.id } });
    const exists = await this.prisma.wishlistItem.findUnique({
      where: { wishlist_id_product_id: { wishlist_id: list.id, product_id: product.id } },
      select: { id: true },
    });
    if (!exists && count >= WISHLIST_MAX_ITEMS)
      throw AppException.conflict(`A wishlist holds up to ${WISHLIST_MAX_ITEMS} products.`);
    const price =
      stock.find((v) => v.id === body.variant_id)?.price_minor ?? productPrice(stock) ?? 0;
    await this.prisma.wishlistItem.upsert({
      where: { wishlist_id_product_id: { wishlist_id: list.id, product_id: product.id } },
      create: {
        store_id: storeId,
        wishlist_id: list.id,
        product_id: product.id,
        variant_id: body.variant_id ?? null,
        saved_price_minor: BigInt(price),
      },
      update: body.variant_id ? { variant_id: body.variant_id } : {},
    });
    return this.get(storeId, market, who);
  }

  async remove(
    storeId: string,
    market: StorefrontMarket,
    who: WishlistShopper,
    productId: string,
  ): Promise<StorefrontWishlist> {
    const s = await this.settings(storeId);
    const list = await this.find(storeId, await this.owner(storeId, who, s));
    if (list)
      await this.prisma.wishlistItem.deleteMany({
        where: { wishlist_id: list.id, product_id: productId },
      });
    return this.get(storeId, market, who);
  }

  /** On sign-in: the guest browser's list joins the customer's, then the guest list goes. */
  async merge(
    storeId: string,
    market: StorefrontMarket,
    who: WishlistShopper,
  ): Promise<StorefrontWishlist> {
    await this.settings(storeId); // 404 while the app isn't installed
    const customerId = who.customerToken
      ? await this.accounts.resolve(storeId, who.customerToken)
      : null;
    if (!customerId) throw AppException.unauthenticated("Sign in first.");
    const key =
      who.guestKey && wishlistGuestKeySchema.safeParse(who.guestKey).success ? who.guestKey : null;
    if (key) {
      const guest = await this.find(storeId, { customerId: null, guestHash: hashKey(key) });
      if (guest) {
        const mine = await this.findOrCreate(storeId, { customerId, guestHash: null });
        const items = await this.prisma.wishlistItem.findMany({ where: { wishlist_id: guest.id } });
        const have = new Set(
          (
            await this.prisma.wishlistItem.findMany({
              where: { wishlist_id: mine.id },
              select: { product_id: true },
            })
          ).map((i) => i.product_id),
        );
        const room = Math.max(0, WISHLIST_MAX_ITEMS - have.size);
        const move = items.filter((i) => !have.has(i.product_id)).slice(0, room);
        await this.prisma.$transaction([
          ...move.map((i) =>
            this.prisma.wishlistItem.update({
              where: { id: i.id },
              data: { wishlist_id: mine.id },
            }),
          ),
          this.prisma.wishlist.delete({ where: { id: guest.id } }),
        ]);
      }
    }
    return this.get(storeId, market, { customerToken: who.customerToken });
  }

  /** A read-only link to the list (made once, then the same one). */
  async share(storeId: string, who: WishlistShopper): Promise<{ share_token: string }> {
    const s = await this.settings(storeId);
    if (!s.share) throw AppException.notFound("Wishlist");
    const list = await this.find(storeId, await this.owner(storeId, who, s));
    if (!list) throw AppException.conflict("Save something first.");
    if (list.share_token) return { share_token: list.share_token };
    const token = randomBytes(16).toString("base64url").slice(0, 22);
    await this.prisma.wishlist.update({ where: { id: list.id }, data: { share_token: token } });
    return { share_token: token };
  }

  /** A shared list: products only, never who made it. */
  async shared(
    storeId: string,
    market: StorefrontMarket,
    token: string,
  ): Promise<StorefrontSharedWishlist> {
    const s = await this.settings(storeId);
    const list = s.share
      ? await this.prisma.wishlist.findFirst({
          where: { store_id: storeId, share_token: token },
          select: { id: true },
        })
      : null;
    if (!list) throw AppException.notFound("Wishlist");
    const items = await this.prisma.wishlistItem.findMany({
      where: { wishlist_id: list.id },
      orderBy: { created_at: "desc" },
    });
    return {
      items: (await this.view(storeId, market, items, null)).map((i) => ({
        ...i,
        label: i.label === "back_in_stock" ? null : i.label,
      })),
    };
  }

  /**
   * Notify me on a sold-out size. A signed-in shopper sends no email: their account's
   * is used (one tap). A guest types theirs once.
   */
  async notify(
    storeId: string,
    market: StorefrontMarket,
    who: WishlistShopper,
    body: StorefrontNotifyInput,
  ): Promise<StorefrontNotifyResult> {
    const s = await this.settings(storeId);
    const customerId = who.customerToken
      ? await this.accounts.resolve(storeId, who.customerToken)
      : null;
    const customer = customerId
      ? await this.prisma.customer.findUnique({
          where: { id: customerId },
          select: { email: true },
        })
      : null;
    const email = (
      customer && (s.one_tap_notify || !body.email) ? customer.email : body.email
    )?.toLowerCase();
    if (!email)
      throw AppException.validation(
        [{ path: "email", message: "Enter your email address." }],
        "Enter your email address.",
      );
    // Bots fill the hidden field; they get the same answer and nothing is saved.
    if (body.website) return { email_hint: maskEmail(email), added_to_wishlist: false };
    const variant = await this.prisma.productVariant.findFirst({
      where: { id: body.variant_id, store_id: storeId, deleted_at: null },
      select: { product_id: true },
    });
    if (!variant || !(await this.alerts.request(storeId, body.variant_id, email, customerId)))
      throw AppException.notFound("Variant");

    let added = false;
    if (body.add_to_wishlist && (customerId || (s.guests && who.guestKey))) {
      await this.add(storeId, market, customerId ? { customerToken: who.customerToken } : who, {
        product_id: variant.product_id,
        variant_id: body.variant_id,
      });
      added = true;
      if (!customerId && who.guestKey) {
        // The guest's email, for wishlist emails about this list.
        await this.prisma.wishlist.updateMany({
          where: { store_id: storeId, guest_key_hash: hashKey(who.guestKey) },
          data: { email },
        });
      }
    }
    if (body.marketing && s.notify_consent && !customerId) {
      await this.prisma.customer.upsert({
        where: { store_id_email: { store_id: storeId, email } },
        create: { store_id: storeId, email, accepts_marketing: true },
        update: { accepts_marketing: true },
        // Only the id back: app_wishlist may not read the rest of a customer.
        select: { id: true },
      });
    }
    return { email_hint: maskEmail(email), added_to_wishlist: added };
  }

  /** The list's owner: the signed-in customer, else the guest key (when guests may save). */
  private async owner(storeId: string, who: WishlistShopper, s: WishlistSettings): Promise<Owner> {
    const customerId = who.customerToken
      ? await this.accounts.resolve(storeId, who.customerToken)
      : null;
    if (customerId) return { customerId, guestHash: null };
    if (!s.guests) throw AppException.unauthenticated("Sign in to save products.");
    if (!who.guestKey || !wishlistGuestKeySchema.safeParse(who.guestKey).success)
      throw AppException.validation([], "Missing wishlist key.");
    return { customerId: null, guestHash: hashKey(who.guestKey) };
  }

  private find(storeId: string, o: Owner) {
    return this.prisma.wishlist.findFirst({
      where: o.customerId
        ? { store_id: storeId, customer_id: o.customerId }
        : { store_id: storeId, guest_key_hash: o.guestHash, customer_id: null },
      include: { customer: { select: { email: true } } },
    });
  }

  private async findOrCreate(storeId: string, o: Owner) {
    const found = await this.find(storeId, o);
    if (found) return found;
    try {
      return await this.prisma.wishlist.create({
        data: { store_id: storeId, customer_id: o.customerId, guest_key_hash: o.guestHash },
        include: { customer: { select: { email: true } } },
      });
    } catch {
      // Two saves at once: the other one made it.
      const again = await this.find(storeId, o);
      if (!again) throw AppException.conflict("Try again.");
      return again;
    }
  }

  /** Saved items as cards with today's price and a label. */
  private async view(
    storeId: string,
    market: StorefrontMarket,
    items: {
      product_id: string;
      variant_id: string | null;
      saved_price_minor: bigint;
      created_at: Date;
    }[],
    email: string | null,
  ): Promise<StorefrontWishlistItem[]> {
    if (!items.length) return [];
    const ids = items.map((i) => i.product_id);
    const [cards, stock, back] = await Promise.all([
      this.storefront.byIds(storeId, market, ids),
      variantStock(this.prisma, storeId, ids),
      email
        ? this.prisma.stockAlert.findMany({
            where: {
              store_id: storeId,
              email,
              notified_at: { gte: new Date(Date.now() - 14 * DAY_MS) },
              variant: { product_id: { in: ids } },
            },
            select: { variant: { select: { product_id: true } } },
          })
        : Promise.resolve([]),
    ]);
    const backIds = new Set(back.map((b) => b.variant.product_id));
    const byId = new Map(cards.map((c) => [c.id, c]));
    const out: StorefrontWishlistItem[] = [];
    for (const i of items) {
      const c = byId.get(i.product_id);
      if (!c) continue;
      const variants = stock.filter((v) => v.product_id === i.product_id);
      const now = productPrice(variants);
      // A saved size that is sold out counts, even when other sizes are in stock.
      const savedVariant = i.variant_id ? variants.find((v) => v.id === i.variant_id) : undefined;
      const available = savedVariant ? savedVariant.available !== 0 : c.available;
      const saved = Number(i.saved_price_minor);
      const img = c.images[0];
      out.push({
        product_id: c.id,
        variant_id: i.variant_id,
        variant_title: savedVariant ? variantLabel(savedVariant.title) : null,
        handle: c.handle,
        title: c.title,
        image_url: img?.url ?? null,
        image_alt: img?.alt ?? null,
        price_minor: c.price_min_minor ?? 0,
        compare_at_minor: c.compare_at_min_minor,
        currency: c.currency,
        saved_price_minor: saved,
        available,
        label: !available
          ? "sold_out"
          : now !== null && saved > 0 && now < saved
            ? "price_dropped"
            : backIds.has(c.id)
              ? "back_in_stock"
              : null,
        saved_at: i.created_at.toISOString(),
      });
    }
    return out;
  }
}
