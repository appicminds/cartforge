import { HttpStatus, Injectable } from "@nestjs/common";
import type { Cart, Prisma } from "@cartforge/database";
import {
  COMMERCE_ERROR_CODES,
  type CartLineView,
  type CartNotice,
  type LinePropertyView,
  type CartView,
} from "@cartforge/types";
import { convertPrice } from "@cartforge/checkout-engine";
import { MAX_LINE_QUANTITY, type LineProperty } from "@cartforge/validation";
import { AddonsService, type AddonOptionRow } from "../catalog/addons.service";
import { generateToken, sha256 } from "../auth/tokens";
import { AppException } from "../common/app-exception";
import { formatMinor } from "./format";
import { PrismaService } from "../prisma/prisma.service";
import { MarketsService, type ResolvedMarket } from "./markets/markets.service";
import { ReservationsService } from "./reservations.service";
import { SELLABLE_LEVELS, sellableFree } from "../inventory/inventory.service";

type Client = Prisma.TransactionClient;

/** A stored choice. option_id is set for add-ons (re-priced from the catalog on every read). */
export interface StoredProperty {
  name: string;
  value: string;
  option_id?: string;
}

const LINE_INCLUDE = {
  variant: {
    include: {
      product: {
        include: {
          media: {
            orderBy: [{ is_primary: "desc" }, { position: "asc" }],
            include: { asset: { include: { derivatives: true } } },
          },
        },
      },
      option_values: { include: { option_value: { include: { option: true } } } },
      inventory: { where: SELLABLE_LEVELS },
    },
  },
} as const satisfies Prisma.CartLineInclude;

type LineRow = Prisma.CartLineGetPayload<{ include: typeof LINE_INCLUDE }>;

export const cartNotFound = () =>
  new AppException(
    COMMERCE_ERROR_CODES.CART_NOT_FOUND,
    "Your cart has expired. Please add your items again.",
    HttpStatus.NOT_FOUND,
  );

const unavailable = () =>
  new AppException(
    COMMERCE_ERROR_CODES.ITEM_UNAVAILABLE,
    "This item is no longer available.",
    HttpStatus.UNPROCESSABLE_ENTITY,
  );

/** Stable key for a set of choices: the same variant with other choices is another line. */
export function propertiesKey(props: LineProperty[]): string {
  if (!props.length) return "";
  return sha256(JSON.stringify(props.map((p) => [p.name, p.value])));
}

/** Key for a line with add-ons: shopper choices plus every chosen option (fixed or linked). */
export function addonKey(props: StoredProperty[], linkedOptionIds: string[]): string {
  // Plain choices only (no add-ons): same key as before add-ons existed.
  if (!linkedOptionIds.length && props.every((p) => !p.option_id)) return propertiesKey(props);
  return sha256(
    JSON.stringify([
      props.map((p) => [p.name, p.value, p.option_id ?? ""]),
      [...linkedOptionIds].sort(),
    ]),
  );
}

/** Choices as stored (JSON) → a clean list; anything malformed is dropped. */
export function readProperties(json: unknown): StoredProperty[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((p) =>
    p && typeof p === "object" && typeof p.name === "string" && typeof p.value === "string"
      ? [
          {
            name: p.name,
            value: p.value,
            ...(typeof p.option_id === "string" ? { option_id: p.option_id } : {}),
          },
        ]
      : [],
  );
}

/** Stored order-line choices → the public shape (prices kept, ids dropped). */
export function readOrderProperties(json: unknown): LinePropertyView[] {
  if (!Array.isArray(json)) return [];
  return json.flatMap((p) =>
    p && typeof p === "object" && typeof p.name === "string" && typeof p.value === "string"
      ? [
          {
            name: p.name,
            value: p.value,
            ...(typeof p.price_minor === "number" && p.price_minor > 0
              ? { price_minor: p.price_minor }
              : {}),
          },
        ]
      : [],
  );
}

const addonError = (message: string) =>
  new AppException(COMMERCE_ERROR_CODES.ITEM_UNAVAILABLE, message, HttpStatus.UNPROCESSABLE_ENTITY);

export function purchasable(v: LineRow["variant"]): boolean {
  return (
    !v.deleted_at &&
    !v.product.deleted_at &&
    v.product.status === "active" &&
    v.price_minor !== null
  );
}

/** Most a shopper can buy of this variant right now (their own holds count as theirs). null = unlimited. */
export function maxQuantity(v: LineRow["variant"], ownHeld: number): number | null {
  if (!v.inventory_tracking || v.continue_selling) return MAX_LINE_QUANTITY;
  const free = sellableFree(v.inventory) + ownHeld;
  return Math.max(0, Math.min(MAX_LINE_QUANTITY, free));
}

/**
 * Guest carts (PRD §13.1). Every read re-validates each line against the live
 * catalog: availability, price and variant status. Changes are applied and
 * reported once as notices, so the shopper is never charged a price they
 * haven't seen.
 */
@Injectable()
export class CartService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reservations: ReservationsService,
    private readonly markets: MarketsService,
    private readonly addons: AddonsService,
  ) {}

  /** A cart priced in the shopper's market. */
  async create(storeId: string, market: ResolvedMarket): Promise<{ token: string; cart: Cart }> {
    const token = generateToken(32);
    const cart = await this.prisma.cart.create({
      data: {
        store_id: storeId,
        token_hash: sha256(token),
        currency: market.currency,
        market_id: market.id,
      },
    });
    return { token, cart };
  }

  /** The shopper changed country/currency: re-price the cart in that market. */
  async setMarket(cart: Cart, marketId: string | null): Promise<CartView> {
    return this.prisma.$transaction(async (tx) => {
      const market = await this.markets.resolve(cart.store_id, marketId, null, tx);
      const next = await tx.cart.update({
        where: { id: cart.id },
        data: { market_id: market.id, currency: market.currency, updated_at: new Date() },
      });
      // New currency: the shopper sees fresh prices, not "price changed" notices.
      if (next.currency !== cart.currency)
        await tx.cartLine.updateMany({
          where: { cart_id: cart.id },
          data: { seen_price_minor: null },
        });
      return this.viewIn(tx, next);
    });
  }

  /** The cart's market (falls back to primary if it went away) and prices for variants. */
  private async pricing(
    tx: Client,
    cart: Cart,
    variants: { id: string; price_minor: bigint | null; compare_at_minor: bigint | null }[],
  ) {
    const market = await this.markets.resolve(cart.store_id, cart.market_id, null, tx);
    const prices = await this.markets.priceVariants(
      market,
      variants.map((v) => ({
        id: v.id,
        price_minor: v.price_minor === null ? null : Number(v.price_minor),
        compare_at_minor: v.compare_at_minor === null ? null : Number(v.compare_at_minor),
      })),
      tx,
    );
    return { market, prices };
  }

  /** `allowConverted`: order completion must still find the cart to replay a retried request. */
  async resolve(
    storeId: string,
    token: string | undefined,
    opts: { allowConverted?: boolean } = {},
  ): Promise<Cart> {
    if (!token || token.length < 20 || token.length > 100) throw cartNotFound();
    const cart = await this.prisma.cart.findUnique({ where: { token_hash: sha256(token) } });
    if (!cart || cart.store_id !== storeId) throw cartNotFound();
    if (cart.status !== "active" && !opts.allowConverted) throw cartNotFound();
    return cart;
  }

  async addLine(
    cart: Cart,
    variantId: string,
    quantity: number,
    properties: LineProperty[] = [],
    addonIds: string[] = [],
  ): Promise<CartView> {
    return this.prisma.$transaction(async (tx) => {
      const v = await tx.productVariant.findFirst({
        where: { id: variantId, store_id: cart.store_id },
        include: LINE_INCLUDE.variant.include,
      });
      if (!v || !purchasable(v)) throw unavailable();
      const { market, prices } = await this.pricing(tx, cart, [v]);
      if (market.id && v.product.hidden_market_ids.includes(market.id))
        throw new AppException(
          COMMERCE_ERROR_CODES.ITEM_UNAVAILABLE,
          "This item isn't sold in your country.",
          HttpStatus.UNPROCESSABLE_ENTITY,
        );

      // Add-ons: one option per group (the shopper's pick, else the default).
      const picks = await this.pickAddons(tx, cart.store_id, v.product.id, addonIds);
      const stored: StoredProperty[] = [
        ...properties,
        ...picks
          .filter((p) => p.option.kind !== "product")
          .map((p) => ({ name: p.group, value: p.option.label, option_id: p.option.id })),
      ];
      const linked = picks.filter((p) => p.option.kind === "product");
      const key = addonKey(
        stored,
        linked.map((p) => p.option.id),
      );

      const held = await this.ownHeld(tx, cart.id);
      const max = maxQuantity(v, held.get(v.id) ?? 0) ?? MAX_LINE_QUANTITY;
      if (max <= 0) {
        throw new AppException(
          COMMERCE_ERROR_CODES.INSUFFICIENT_STOCK,
          "This item is sold out.",
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      const unique = {
        cart_id_variant_id_properties_key: {
          cart_id: cart.id,
          variant_id: v.id,
          properties_key: key,
        },
      };
      const existing = await tx.cartLine.findUnique({ where: unique });
      // Stock is shared by every line of this variant (with other choices).
      const others = await tx.cartLine.aggregate({
        where: { cart_id: cart.id, variant_id: v.id, NOT: { id: existing?.id } },
        _sum: { quantity: true },
      });
      let room = Math.max(0, max - (others._sum.quantity ?? 0));
      if (room <= 0) {
        throw new AppException(
          COMMERCE_ERROR_CODES.INSUFFICIENT_STOCK,
          `You already have all available stock of ${v.product.title} in your cart.`,
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      // A linked add-on product limits how many can be bought with it.
      let limitedBy: string | null = null;
      for (const p of linked) {
        const lv = p.variant!;
        const lmax = maxQuantity(lv, held.get(lv.id) ?? 0) ?? MAX_LINE_QUANTITY;
        const lothers = await tx.cartLine.aggregate({
          where: {
            cart_id: cart.id,
            variant_id: lv.id,
            ...(existing ? { NOT: { parent_line_id: existing.id } } : {}),
          },
          _sum: { quantity: true },
        });
        const lroom = Math.max(0, lmax - (lothers._sum.quantity ?? 0));
        if (lroom <= 0)
          throw addonError(
            `${p.option.label} is sold out. Choose another ${p.group.toLowerCase()}.`,
          );
        if (lroom < room) {
          room = lroom;
          limitedBy = p.option.label;
        }
      }
      const wanted = (existing?.quantity ?? 0) + quantity;
      const next = Math.min(wanted, room);
      const extra = picks
        .filter((p) => p.option.kind !== "product")
        .reduce((a, p) => a + convertPrice(Number(p.option.price_minor ?? 0), market.pricing), 0);
      const seen = BigInt(prices.get(v.id)!.price_minor! + extra);
      const line = await tx.cartLine.upsert({
        where: unique,
        create: {
          cart_id: cart.id,
          store_id: cart.store_id,
          variant_id: v.id,
          quantity: next,
          seen_price_minor: seen,
          properties: stored as unknown as Prisma.InputJsonValue,
          properties_key: key,
        },
        update: { quantity: next, seen_price_minor: seen },
      });
      for (const p of linked) {
        const lv = p.variant!;
        const lprice = await this.linkedPrice(tx, cart, p.option, lv);
        const childUnique = {
          cart_id_variant_id_properties_key: {
            cart_id: cart.id,
            variant_id: lv.id,
            properties_key: sha256(`addon:${line.id}:${p.option.id}`),
          },
        };
        await tx.cartLine.upsert({
          where: childUnique,
          create: {
            cart_id: cart.id,
            store_id: cart.store_id,
            variant_id: lv.id,
            quantity: next,
            seen_price_minor: BigInt(lprice),
            parent_line_id: line.id,
            properties: [{ name: p.group, value: p.option.label, option_id: p.option.id }],
            properties_key: childUnique.cart_id_variant_id_properties_key.properties_key,
          },
          update: { quantity: next, seen_price_minor: BigInt(lprice) },
        });
      }
      await tx.cart.update({ where: { id: cart.id }, data: { updated_at: new Date() } });
      const view = await this.viewIn(tx, cart);
      if (next < wanted) {
        view.notices.unshift({
          kind: "quantity_reduced",
          line_id: null,
          title: v.product.title,
          message: limitedBy
            ? `Only ${room} of ${limitedBy} available — your cart has ${next} ${v.product.title} with it.`
            : existing && existing.quantity >= room
              ? `You already have all available stock of ${v.product.title} in your cart.`
              : `Only ${max} of ${v.product.title} available — your cart has ${next}.`,
        });
      }
      return view;
    });
  }

  /**
   * The shopper's add-on picks, checked against the groups shown on this product.
   * A group left out gets its default option; an unknown option is refused.
   */
  private async pickAddons(tx: Client, storeId: string, productId: string, ids: string[]) {
    const groups = await this.addons.applicable(tx, storeId, productId);
    const chosen = new Set(ids);
    const known = new Set(groups.flatMap((g) => g.options.map((o) => o.id)));
    if (ids.some((id) => !known.has(id)))
      throw addonError("That option isn't available for this item any more. Please choose again.");
    const picks: { group: string; option: AddonOptionRow; variant: LineRow["variant"] | null }[] =
      [];
    for (const g of groups) {
      const inGroup = g.options.filter((o) => chosen.has(o.id));
      if (inGroup.length > 1) throw addonError(`Choose one ${g.name.toLowerCase()}.`);
      const option = inGroup[0] ?? g.options.find((o) => o.is_default) ?? g.options[0]!;
      let variant: LineRow["variant"] | null = null;
      if (option.kind === "product") {
        variant = await tx.productVariant.findFirst({
          where: { id: option.linked_variant_id!, store_id: storeId },
          include: LINE_INCLUDE.variant.include,
        });
        if (!variant || !purchasable(variant))
          throw addonError(
            `${option.label} isn't available right now. Choose another ${g.name.toLowerCase()}.`,
          );
      }
      picks.push({ group: g.name, option, variant });
    }
    return picks;
  }

  /** Price per item of a linked add-on product: the merchant's add-on price, else its market price. */
  private async linkedPrice(
    tx: Client,
    cart: Cart,
    option: Pick<AddonOptionRow, "price_minor">,
    v: { id: string; price_minor: bigint | null; compare_at_minor: bigint | null },
  ): Promise<number> {
    const { market, prices } = await this.pricing(tx, cart, [v]);
    if (option.price_minor !== null)
      return convertPrice(Number(option.price_minor), market.pricing);
    return prices.get(v.id)!.price_minor ?? 0;
  }

  async updateLine(cart: Cart, lineId: string, quantity: number): Promise<CartView> {
    return this.prisma.$transaction(async (tx) => {
      const line = await tx.cartLine.findFirst({ where: { id: lineId, cart_id: cart.id } });
      if (!line) throw this.lineNotFound();
      if (line.parent_line_id) throw this.followsParent();
      if (quantity === 0)
        await tx.cartLine.delete({ where: { id: line.id } }); // add-ons go with it
      else {
        await tx.cartLine.update({ where: { id: line.id }, data: { quantity } });
        await tx.cartLine.updateMany({ where: { parent_line_id: line.id }, data: { quantity } });
      }
      return this.viewIn(tx, cart); // clamps to stock and reports it
    });
  }

  async removeLine(cart: Cart, lineId: string): Promise<CartView> {
    return this.prisma.$transaction(async (tx) => {
      const line = await tx.cartLine.findFirst({ where: { id: lineId, cart_id: cart.id } });
      if (!line) throw this.lineNotFound();
      if (line.parent_line_id) throw this.followsParent();
      await tx.cartLine.delete({ where: { id: line.id } }); // add-ons go with it
      return this.viewIn(tx, cart);
    });
  }

  view(cart: Cart): Promise<CartView> {
    return this.prisma.$transaction((tx) => this.viewIn(tx, cart));
  }

  /** Re-validates every line (applying and reporting changes) and builds the view. */
  async viewIn(tx: Client, cart: Cart): Promise<CartView> {
    const all = await tx.cartLine.findMany({
      where: { cart_id: cart.id },
      include: LINE_INCLUDE,
      orderBy: { created_at: "asc" },
    });
    // Each add-on line right after its item.
    const rows = all
      .filter((r) => !r.parent_line_id)
      .flatMap((r) => [r, ...all.filter((c) => c.parent_line_id === r.id)]);
    const { market, prices } = await this.pricing(
      tx,
      cart,
      rows.map((r) => r.variant),
    );
    // The market went away (deleted, paused, rate unavailable): continue in the primary one.
    if (market.currency !== cart.currency || market.id !== cart.market_id) {
      // In place, so the caller's cart object follows the switch too.
      Object.assign(
        cart,
        await tx.cart.update({
          where: { id: cart.id },
          data: { market_id: market.id, currency: market.currency },
        }),
      );
      await tx.cartLine.updateMany({
        where: { cart_id: cart.id },
        data: { seen_price_minor: null },
      });
      for (const r of rows) r.seen_price_minor = null;
    }
    const options = await this.addons.options(
      tx,
      cart.store_id,
      rows.flatMap((r) =>
        readProperties(r.properties).flatMap((p) => (p.option_id ? [p.option_id] : [])),
      ),
    );
    const held = await this.ownHeld(tx, cart.id);
    const notices: CartNotice[] = [];
    const lines: CartLineView[] = [];
    /** Quantity already counted per variant (several lines can share one, with other choices). */
    const used = new Map<string, number>();
    /** Kept item lines and their quantities (add-on lines follow them). */
    const kept = new Map<string, number>();
    for (const row of rows) {
      const v = row.variant;
      const title = v.product.title;
      const remove = async (message: string) => {
        await tx.cartLine.delete({ where: { id: row.id } }).catch(() => undefined);
        notices.push({ kind: "removed_unavailable", line_id: null, title, message });
      };
      if (row.parent_line_id && !kept.has(row.parent_line_id)) {
        await tx.cartLine.delete({ where: { id: row.id } }).catch(() => undefined);
        continue; // its item was removed (and reported) above
      }
      if (!purchasable(v) || (market.id && v.product.hidden_market_ids.includes(market.id))) {
        await remove(
          purchasable(v)
            ? `${title} isn't sold in your country and was removed from your cart.`
            : `${title} is no longer available and was removed from your cart.`,
        );
        continue;
      }
      // Add-ons are re-read from the catalog: a removed or changed option takes the line out.
      const props = readProperties(row.properties);
      const views: LinePropertyView[] = [];
      let extra = 0;
      let gone: string | null = null;
      for (const p of props) {
        if (!p.option_id) {
          views.push({ name: p.name, value: p.value });
          continue;
        }
        const o = options.get(p.option_id);
        const stillLinked = row.parent_line_id
          ? o?.kind === "product" && o.linked_variant_id === v.id
          : o?.kind === "fixed";
        if (!o || !o.group.active || !stillLinked) {
          gone = p.value;
          break;
        }
        const price = row.parent_line_id
          ? null
          : convertPrice(Number(o.price_minor ?? 0), market.pricing);
        if (price !== null) extra += price;
        views.push({
          name: o.group.name,
          value: o.label,
          ...(price ? { price_minor: price } : {}),
        });
      }
      if (gone !== null) {
        await remove(
          row.parent_line_id
            ? `${gone} is no longer offered and was removed from your cart.`
            : `${title} with ${gone} is no longer offered. Please add it again.`,
        );
        continue;
      }
      let price = prices.get(v.id)!.price_minor! + extra;
      if (row.parent_line_id) {
        const o = options.get(props.find((p) => p.option_id)?.option_id ?? "");
        if (o && o.price_minor !== null)
          price = convertPrice(Number(o.price_minor), market.pricing);
      }
      const variantMax = maxQuantity(v, held.get(v.id) ?? 0);
      const max = variantMax === null ? null : Math.max(0, variantMax - (used.get(v.id) ?? 0));
      let quantity = row.quantity;
      const patch: Prisma.CartLineUpdateInput = {};
      let available = max === null || max > 0;
      if (row.parent_line_id) {
        // Same quantity as its item; not enough stock blocks checkout until the item is lowered.
        const want = kept.get(row.parent_line_id)!;
        if (quantity !== want) {
          quantity = want;
          patch.quantity = want;
        }
        if (max !== null && max < quantity) {
          available = false;
          notices.push({
            kind: "sold_out",
            line_id: row.id,
            title,
            message:
              max === 0
                ? `${title} (add-on) just sold out. Remove the item it goes with to continue.`
                : `Only ${max} of ${title} (add-on) available. Lower the quantity to ${max} to continue.`,
          });
        }
      } else {
        if (max !== null && max > 0 && quantity > max) {
          quantity = max;
          patch.quantity = max;
          notices.push({
            kind: "quantity_reduced",
            line_id: row.id,
            title,
            message: `Only ${max} of ${title} available — we updated your cart.`,
          });
        }
        if (max === 0) {
          notices.push({
            kind: "sold_out",
            line_id: row.id,
            title,
            message: `${title} just sold out. Remove it to continue.`,
          });
        }
      }
      if (row.seen_price_minor !== null && Number(row.seen_price_minor) !== price) {
        notices.push({
          kind: "price_changed",
          line_id: row.id,
          title,
          message: `The price of ${title} changed from ${formatMinor(Number(row.seen_price_minor), cart.currency)} to ${formatMinor(price, cart.currency)}.`,
        });
      }
      if (row.seen_price_minor === null || Number(row.seen_price_minor) !== price)
        patch.seen_price_minor = BigInt(price);
      if (Object.keys(patch).length)
        await tx.cartLine.update({ where: { id: row.id }, data: patch });
      used.set(v.id, (used.get(v.id) ?? 0) + (available ? quantity : 0));
      if (!row.parent_line_id) kept.set(row.id, quantity);
      lines.push({ ...this.toLine(row, quantity, price, max), properties: views, available });
    }
    const subtotal = lines.reduce((a, l) => a + l.line_total_minor, 0);
    return {
      id: cart.id,
      currency: cart.currency,
      lines,
      item_count: lines.reduce((a, l) => a + l.quantity, 0),
      subtotal_minor: subtotal,
      requires_shipping: lines.some((l) => l.requires_shipping),
      notices,
      ready: lines.length > 0 && lines.every((l) => l.available),
    };
  }

  private async ownHeld(tx: Client, cartId: string): Promise<Map<string, number>> {
    const checkout = await tx.checkout.findUnique({
      where: { cart_id: cartId },
      select: { id: true },
    });
    return checkout ? this.reservations.heldBy(tx, checkout.id) : new Map();
  }

  private toLine(row: LineRow, quantity: number, price: number, max: number | null): CartLineView {
    const v = row.variant;
    const media =
      v.product.media.find((m) => m.media_asset_id === v.media_asset_id) ?? v.product.media[0];
    const asset = media?.asset ?? null;
    const thumb = asset
      ? (asset.derivatives.find((d) => d.name === "thumb")?.url ?? asset.url)
      : null;
    return {
      id: row.id,
      variant_id: v.id,
      product_id: v.product.id,
      product_handle: v.product.handle,
      product_title: v.product.title,
      variant_title: v.product.product_type === "simple" ? "" : v.title,
      options: [...v.option_values]
        .sort((a, b) => a.option_value.option.position - b.option_value.option.position)
        .map((ov) => ({ option: ov.option_value.option.name, value: ov.option_value.value })),
      properties: [],
      parent_line_id: row.parent_line_id,
      image: thumb ? { url: thumb, alt: media?.alt_text ?? asset?.alt_text ?? null } : null,
      quantity,
      unit_price_minor: price,
      compare_at_minor: v.compare_at_minor === null ? null : Number(v.compare_at_minor),
      line_total_minor: price * quantity,
      requires_shipping: v.product.requires_shipping,
      available: max === null || max > 0,
      max_quantity: max,
    };
  }

  private followsParent() {
    return new AppException(
      COMMERCE_ERROR_CODES.CART_LINE_NOT_FOUND,
      "This add-on goes with its item. Change or remove the item instead.",
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }

  private lineNotFound() {
    return new AppException(
      COMMERCE_ERROR_CODES.CART_LINE_NOT_FOUND,
      "That item isn't in your cart any more.",
      HttpStatus.NOT_FOUND,
    );
  }
}
