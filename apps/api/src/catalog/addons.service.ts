import { HttpStatus, Injectable } from "@nestjs/common";
import type { Prisma } from "@cartforge/database";
import { convertPrice } from "@cartforge/checkout-engine";
import {
  ERROR_CODES,
  type AddonGroupView,
  type FieldError,
  type ProductAddonView,
  type StorefrontAddonGroup,
} from "@cartforge/types";
import type { AddonGroupInput, ProductAddonsInput } from "@cartforge/validation";
import { AuditService } from "../audit/audit.service";
import { AppException } from "../common/app-exception";
import type { ResolvedMarket } from "../commerce/markets/markets.service";
import { PrismaService } from "../prisma/prisma.service";
import type { CatalogActor } from "./categories.service";
import { SELLABLE_LEVELS, sellableFree } from "../inventory/inventory.service";

type Client = Prisma.TransactionClient | PrismaService;

const GROUP_INCLUDE = {
  options: {
    orderBy: { position: "asc" },
    include: {
      linked_variant: {
        include: {
          inventory: { where: SELLABLE_LEVELS },
          product: {
            include: {
              media: {
                orderBy: [{ is_primary: "desc" }, { position: "asc" }],
                take: 1,
                include: { asset: { include: { derivatives: true } } },
              },
            },
          },
        },
      },
    },
  },
} as const satisfies Prisma.AddonGroupInclude;

export type AddonGroupRow = Prisma.AddonGroupGetPayload<{ include: typeof GROUP_INCLUDE }>;
export type AddonOptionRow = AddonGroupRow["options"][number];

const n = (v: bigint | null) => (v === null ? null : Number(v));

/** Why a group shows on a product, or null when it doesn't. */
export function appliesVia(
  g: Pick<AddonGroupRow, "applies_to" | "collection_ids" | "product_ids" | "excluded_product_ids">,
  productId: string,
  collectionIds: string[],
): "all" | "collections" | "products" | null {
  if (g.excluded_product_ids.includes(productId)) return null;
  if (g.product_ids.includes(productId)) return "products";
  if (g.applies_to === "all") return "all";
  if (g.applies_to === "collections" && g.collection_ids.some((c) => collectionIds.includes(c)))
    return "collections";
  return null;
}

/** A linked product option can be offered right now (live, priced, not deleted). */
export function linkedUsable(o: AddonOptionRow): boolean {
  if (o.kind !== "product") return true;
  const v = o.linked_variant;
  return (
    !!v &&
    !v.deleted_at &&
    !v.product.deleted_at &&
    v.product.status === "active" &&
    v.price_minor !== null
  );
}

/** Store-currency price of an option per item (the linked product's own price unless overridden). */
export function optionStorePrice(o: AddonOptionRow): number {
  if (o.kind === "product") return Number(o.price_minor ?? o.linked_variant?.price_minor ?? 0);
  return Number(o.price_minor ?? 0);
}

/**
 * Product add-ons: choices shown on product pages (e.g. Sheila: Standard included /
 * Customized +AED 50, or a linked "Silk sheila" product). Store-level, so they work
 * with any theme. Prices are always worked out here, never taken from the shopper.
 */
@Injectable()
export class AddonsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ───────────── Admin ─────────────

  async list(storeId: string): Promise<AddonGroupView[]> {
    const rows = await this.prisma.addonGroup.findMany({
      where: { store_id: storeId },
      include: GROUP_INCLUDE,
      orderBy: [{ position: "asc" }, { created_at: "asc" }],
    });
    return rows.map((r) => this.view(r));
  }

  async get(storeId: string, id: string): Promise<AddonGroupView> {
    return this.view(await this.row(this.prisma, storeId, id));
  }

  async create(input: AddonGroupInput, actor: CatalogActor): Promise<AddonGroupView> {
    return this.prisma.$transaction(async (tx) => {
      await this.check(tx, actor.store_id, input);
      const last = await tx.addonGroup.aggregate({
        where: { store_id: actor.store_id },
        _max: { position: true },
      });
      const g = await tx.addonGroup.create({
        data: {
          store_id: actor.store_id,
          ...this.groupData(input),
          position: (last._max.position ?? -1) + 1,
        },
      });
      await this.saveOptions(tx, actor.store_id, g.id, input);
      await this.record(tx, "addon_group.created", g.id, actor);
      return this.view(await this.row(tx, actor.store_id, g.id));
    });
  }

  async update(id: string, input: AddonGroupInput, actor: CatalogActor): Promise<AddonGroupView> {
    return this.prisma.$transaction(async (tx) => {
      await this.row(tx, actor.store_id, id);
      await this.check(tx, actor.store_id, input);
      await tx.addonGroup.update({ where: { id }, data: this.groupData(input) });
      await this.saveOptions(tx, actor.store_id, id, input);
      await this.record(tx, "addon_group.updated", id, actor);
      return this.view(await this.row(tx, actor.store_id, id));
    });
  }

  async remove(id: string, actor: CatalogActor): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.row(tx, actor.store_id, id);
      await tx.addonGroup.delete({ where: { id } });
      await this.record(tx, "addon_group.deleted", id, actor);
    });
  }

  async reorder(storeId: string, ids: string[]): Promise<AddonGroupView[]> {
    await this.prisma.$transaction(
      ids.map((id, position) =>
        this.prisma.addonGroup.updateMany({ where: { id, store_id: storeId }, data: { position } }),
      ),
    );
    return this.list(storeId);
  }

  /** Admin product page: every group, with whether it shows on this product. */
  async forProduct(storeId: string, productId: string): Promise<ProductAddonView[]> {
    const collections = await this.productCollections(this.prisma, productId);
    const groups = await this.list(storeId);
    return groups.map((group) => {
      const via = appliesVia(group, productId, collections);
      return { group, enabled: via !== null, via };
    });
  }

  /** Switch a group on or off for one product. */
  async setForProduct(
    productId: string,
    input: ProductAddonsInput,
    actor: CatalogActor,
  ): Promise<ProductAddonView[]> {
    await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, store_id: actor.store_id, deleted_at: null },
        select: { id: true },
      });
      if (!product) throw AppException.notFound("Product");
      const g = await this.row(tx, actor.store_id, input.group_id);
      const collections = await this.productCollections(tx, productId);
      const without = (list: string[]) => list.filter((x) => x !== productId);
      let product_ids = without(g.product_ids);
      let excluded = without(g.excluded_product_ids);
      const inherited = appliesVia(
        { ...g, product_ids, excluded_product_ids: [] },
        productId,
        collections,
      );
      if (input.enabled && !inherited) product_ids = [...product_ids, productId];
      if (!input.enabled && inherited) excluded = [...excluded, productId];
      await tx.addonGroup.update({
        where: { id: g.id },
        data: { product_ids, excluded_product_ids: excluded },
      });
      await this.record(tx, "addon_group.updated", g.id, actor);
    });
    return this.forProduct(actor.store_id, productId);
  }

  // ───────────── Storefront and cart ─────────────

  /** Active groups shown on a product, options in order (unusable linked options left out). */
  async applicable(client: Client, storeId: string, productId: string): Promise<AddonGroupRow[]> {
    const groups = await client.addonGroup.findMany({
      where: { store_id: storeId, active: true },
      include: GROUP_INCLUDE,
      orderBy: [{ position: "asc" }, { created_at: "asc" }],
    });
    if (!groups.length) return [];
    const collections = await this.productCollections(client, productId);
    return groups
      .filter((g) => appliesVia(g, productId, collections))
      .map((g) => ({ ...g, options: g.options.filter(linkedUsable) }))
      .filter((g) => g.options.length > 0);
  }

  /** Options by id (any group of the store), for re-pricing cart lines. */
  async options(
    client: Client,
    storeId: string,
    ids: string[],
  ): Promise<Map<string, AddonOptionRow & { group: { name: string; active: boolean } }>> {
    if (!ids.length) return new Map();
    const rows = await client.addonOption.findMany({
      where: { id: { in: ids }, store_id: storeId },
      include: {
        ...GROUP_INCLUDE.options.include,
        group: { select: { name: true, active: true } },
      },
    });
    return new Map(rows.map((r) => [r.id, r]));
  }

  /** Product page: groups priced in the shopper's market. */
  async storefront(
    storeId: string,
    productId: string,
    market: ResolvedMarket,
    variantPrices: (
      ids: { id: string; price_minor: number | null }[],
    ) => Promise<Map<string, number | null>>,
  ): Promise<StorefrontAddonGroup[]> {
    const groups = await this.applicable(this.prisma, storeId, productId);
    // Linked products without a price override use their market price (fixed or converted).
    const linked = groups.flatMap((g) =>
      g.options.flatMap((o) =>
        o.kind === "product" && o.price_minor === null && o.linked_variant
          ? [{ id: o.linked_variant.id, price_minor: n(o.linked_variant.price_minor) }]
          : [],
      ),
    );
    const linkedPrices = linked.length
      ? await variantPrices(linked)
      : new Map<string, number | null>();
    return groups.map((g) => ({
      id: g.id,
      name: g.name,
      heading: g.heading,
      style: g.style === "list" ? "list" : "cards",
      options: g.options.map((o) => {
        const v = o.linked_variant;
        const asset = o.kind === "product" ? v?.product.media[0]?.asset : null;
        const price =
          o.kind === "product" && o.price_minor === null && v
            ? (linkedPrices.get(v.id) ?? 0)
            : convertPrice(Number(o.price_minor ?? 0), market.pricing);
        return {
          id: o.id,
          label: o.label,
          description: o.description,
          tag: o.tag,
          kind: o.kind === "product" ? ("product" as const) : ("fixed" as const),
          price_minor: price ?? 0,
          is_default: o.is_default,
          available: o.kind === "product" ? linkedInStock(o) : true,
          image: asset
            ? {
                url: asset.derivatives.find((d) => d.name === "thumb")?.url ?? asset.url,
                alt: asset.alt_text ?? null,
              }
            : null,
          product_handle: o.kind === "product" ? (v?.product.handle ?? null) : null,
        };
      }),
    }));
  }

  // ───────────── Internals ─────────────

  private async productCollections(client: Client, productId: string): Promise<string[]> {
    const rows = await client.collectionProduct.findMany({
      where: { product_id: productId },
      select: { collection_id: true },
    });
    return rows.map((r) => r.collection_id);
  }

  private async row(client: Client, storeId: string, id: string): Promise<AddonGroupRow> {
    const g = await client.addonGroup.findFirst({
      where: { id, store_id: storeId },
      include: GROUP_INCLUDE,
    });
    if (!g) throw AppException.notFound("Add-on");
    return g;
  }

  private groupData(input: AddonGroupInput) {
    return {
      name: input.name,
      heading: input.heading,
      style: input.style,
      applies_to: input.applies_to,
      collection_ids: [...new Set(input.collection_ids)],
      product_ids: [...new Set(input.product_ids)],
      excluded_product_ids: [...new Set(input.excluded_product_ids)],
      active: input.active,
    };
  }

  /** Linked variants and chosen collections/products must belong to this store. */
  private async check(tx: Client, storeId: string, input: AddonGroupInput): Promise<void> {
    const fields: FieldError[] = [];
    const variantIds = input.options.flatMap((o) =>
      o.kind === "product" && o.linked_variant_id ? [o.linked_variant_id] : [],
    );
    if (variantIds.length) {
      const found = await tx.productVariant.findMany({
        where: { id: { in: variantIds }, store_id: storeId, deleted_at: null },
        select: { id: true },
      });
      const ok = new Set(found.map((f) => f.id));
      input.options.forEach((o, i) => {
        if (o.kind === "product" && o.linked_variant_id && !ok.has(o.linked_variant_id))
          fields.push({ path: `options.${i}.linked_variant_id`, message: "Choose a product" });
      });
    }
    if (input.collection_ids.length) {
      const c = await tx.collection.count({
        where: { id: { in: input.collection_ids }, store_id: storeId },
      });
      if (c !== new Set(input.collection_ids).size)
        fields.push({ path: "collection_ids", message: "A collection was not found" });
    }
    const productIds = [...new Set([...input.product_ids, ...input.excluded_product_ids])];
    if (productIds.length) {
      const c = await tx.product.count({ where: { id: { in: productIds }, store_id: storeId } });
      if (c !== productIds.length)
        fields.push({ path: "product_ids", message: "A product was not found" });
    }
    if (fields.length)
      throw new AppException(
        ERROR_CODES.VALIDATION_FAILED,
        "Please check the highlighted fields.",
        HttpStatus.UNPROCESSABLE_ENTITY,
        fields,
      );
  }

  /** Replaces the options: kept ids are updated (old cart lines still find them), others removed. */
  private async saveOptions(tx: Client, storeId: string, groupId: string, input: AddonGroupInput) {
    const existing = await tx.addonOption.findMany({
      where: { group_id: groupId },
      select: { id: true },
    });
    const known = new Set(existing.map((e) => e.id));
    const keep = new Set(input.options.flatMap((o) => (o.id && known.has(o.id) ? [o.id] : [])));
    await tx.addonOption.deleteMany({ where: { group_id: groupId, id: { notIn: [...keep] } } });
    // No default chosen: the first option is the default.
    const defaultIndex = Math.max(
      0,
      input.options.findIndex((o) => o.is_default),
    );
    for (const [position, o] of input.options.entries()) {
      const data = {
        label: o.label,
        description: o.description,
        tag: o.tag,
        kind: o.kind,
        price_minor: o.price_minor === null ? null : BigInt(o.price_minor),
        linked_variant_id: o.kind === "product" ? o.linked_variant_id : null,
        is_default: position === defaultIndex,
        position,
      };
      if (o.id && keep.has(o.id)) await tx.addonOption.update({ where: { id: o.id }, data });
      else await tx.addonOption.create({ data: { ...data, store_id: storeId, group_id: groupId } });
    }
  }

  private async record(tx: Client, action: string, id: string, actor: CatalogActor) {
    await this.audit.recordIn(tx as Prisma.TransactionClient, {
      action,
      resource_type: "addon_group",
      resource_id: id,
      store_id: actor.store_id,
      actor_user_id: actor.user_id,
      metadata: {},
      request_id: actor.request_id,
    });
  }

  view(g: AddonGroupRow): AddonGroupView {
    return {
      id: g.id,
      name: g.name,
      heading: g.heading,
      style: g.style === "list" ? "list" : "cards",
      applies_to:
        (["all", "collections", "products"] as const).find((a) => a === g.applies_to) ?? "all",
      collection_ids: g.collection_ids,
      product_ids: g.product_ids,
      excluded_product_ids: g.excluded_product_ids,
      active: g.active,
      position: g.position,
      updated_at: g.updated_at.toISOString(),
      options: g.options.map((o) => ({
        id: o.id,
        label: o.label,
        description: o.description,
        tag: o.tag,
        kind: o.kind === "product" ? "product" : "fixed",
        price_minor: n(o.price_minor),
        linked_variant_id: o.linked_variant_id,
        linked:
          o.linked_variant && !o.linked_variant.deleted_at
            ? {
                product_id: o.linked_variant.product.id,
                product_title: o.linked_variant.product.title,
                variant_title:
                  o.linked_variant.product.product_type === "simple" ? "" : o.linked_variant.title,
                price_minor: n(o.linked_variant.price_minor),
              }
            : null,
        is_default: o.is_default,
      })),
    };
  }
}

/** Stock check for the product page (the cart does the exact one, counting the shopper's own holds). */
function linkedInStock(o: AddonOptionRow): boolean {
  const v = o.linked_variant;
  if (!v) return false;
  if (!v.inventory_tracking || v.continue_selling) return true;
  return sellableFree(v.inventory) > 0;
}
