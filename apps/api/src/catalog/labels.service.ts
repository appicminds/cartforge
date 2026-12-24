import { HttpStatus, Injectable } from "@nestjs/common";
import type { Prisma } from "@cartforge/database";
import {
  AUTO_LABEL_KEYS,
  ERROR_CODES,
  LABEL_STYLES,
  LOW_STOCK_MAX,
  MAX_PRODUCT_LABELS,
  type AutoLabelKey,
  type CollectionLabelsView,
  type LabelStyle,
  type LabelView,
  type ProductLabelsView,
  type StorefrontLabel,
} from "@cartforge/types";
import {
  slugify,
  type BulkLabelInput,
  type CollectionLabelsInput,
  type LabelInput,
  type ProductLabelsInput,
} from "@cartforge/validation";
import { AuditService } from "../audit/audit.service";
import { AppException } from "../common/app-exception";
import { PrismaService } from "../prisma/prisma.service";
import type { CatalogActor } from "./categories.service";
import {
  DEFAULT_DAYS,
  DEFAULT_LABELS,
  isLowStock,
  resolveLabels,
  type LabelDef,
} from "./labels.resolve";
import { SELLABLE_LEVELS, sellableFree } from "../inventory/inventory.service";

type Client = Prisma.TransactionClient | PrismaService;

const LABEL_INCLUDE = {
  collections: { select: { collection_id: true } },
  _count: { select: { products: true } },
} as const satisfies Prisma.LabelInclude;
type LabelRow = Prisma.LabelGetPayload<{ include: typeof LABEL_INCLUDE }>;

/** What the label resolver needs to know about a product. */
export interface LabelSubject {
  id: string;
  published_at: string | null;
  variants: { id: string; available: boolean; stock_left?: number | null }[];
}

const DAY = 24 * 60 * 60 * 1000;
const isAuto = (k: string): k is AutoLabelKey => (AUTO_LABEL_KEYS as readonly string[]).includes(k);
const styleOf = (s: string): LabelStyle =>
  (LABEL_STYLES as readonly string[]).includes(s) ? (s as LabelStyle) : "neutral";
const daysOf = (row: { key: string; settings: Prisma.JsonValue }): number | null => {
  if (!isAuto(row.key) || DEFAULT_DAYS[row.key] === undefined) return null;
  const s = row.settings as { days?: unknown } | null;
  return typeof s?.days === "number" ? s.days : DEFAULT_DAYS[row.key]!;
};
/** Colours are kept only for the custom style. */
const colorsOf = (input: Pick<LabelInput, "style" | "bg_color" | "text_color">) =>
  input.style === "custom"
    ? { bg_color: input.bg_color, text_color: input.text_color }
    : { bg_color: null, text_color: null };

const def = (r: {
  id: string;
  key: string;
  name: string;
  style: string;
  bg_color: string | null;
  text_color: string | null;
  position: number;
  kind: string;
  enabled: boolean;
}): LabelDef => ({
  id: r.id,
  key: r.key,
  name: r.name,
  style: styleOf(r.style),
  bg_color: r.bg_color,
  text_color: r.text_color,
  position: r.position,
  kind: r.kind === "auto" ? "auto" : "manual",
  enabled: r.enabled,
});

/**
 * Product labels (docs/LABELS.md): a fixed list per store, picked on products (up to two),
 * shown through collection rules, or worked out automatically. The storefront always gets
 * the finished list, so every place a product appears agrees.
 */
@Injectable()
export class LabelsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  // ───────────── Admin ─────────────

  /** The store's labels; a store that has none gets the default list. */
  async list(storeId: string): Promise<LabelView[]> {
    await this.ensureDefaults(this.prisma, storeId);
    const rows = await this.prisma.label.findMany({
      where: { store_id: storeId },
      include: LABEL_INCLUDE,
      orderBy: [{ position: "asc" }, { created_at: "asc" }],
    });
    return rows.map((r) => this.view(r));
  }

  async ensureDefaults(client: Client, storeId: string): Promise<void> {
    const count = await client.label.count({ where: { store_id: storeId } });
    if (count) return;
    await client.label.createMany({
      data: DEFAULT_LABELS.map((l, position) => ({
        store_id: storeId,
        key: l.key,
        name: l.name,
        style: l.style,
        kind: l.kind,
        position,
        // Automatic labels change what shoppers see, so the merchant switches them on.
        enabled: l.kind === "manual",
        settings: l.days ? { days: l.days } : {},
      })),
      skipDuplicates: true,
    });
  }

  async get(storeId: string, id: string): Promise<LabelView> {
    return this.view(await this.row(this.prisma, storeId, id));
  }

  async create(input: LabelInput, actor: CatalogActor): Promise<LabelView> {
    return this.prisma.$transaction(async (tx) => {
      await this.ensureDefaults(tx, actor.store_id);
      await this.checkCollections(tx, actor.store_id, input.collection_ids);
      const existing = await tx.label.findMany({
        where: { store_id: actor.store_id },
        select: { key: true, position: true },
      });
      const used = new Set(existing.map((e) => e.key));
      const base = slugify(input.name, 34).replace(/-/g, "_") || "label";
      let key = base;
      for (let i = 2; used.has(key) || isAuto(key); i++) key = `${base}_${i}`;
      const l = await tx.label.create({
        data: {
          store_id: actor.store_id,
          key,
          name: input.name,
          style: input.style,
          ...colorsOf(input),
          kind: "manual",
          enabled: input.enabled,
          translations: input.translations,
          position: Math.max(-1, ...existing.map((e) => e.position)) + 1,
        },
      });
      await this.saveRules(tx, actor.store_id, l.id, input.collection_ids);
      await this.record(tx, "label.created", l.id, actor);
      return this.view(await this.row(tx, actor.store_id, l.id));
    });
  }

  async update(id: string, input: LabelInput, actor: CatalogActor): Promise<LabelView> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.row(tx, actor.store_id, id);
      await this.checkCollections(tx, actor.store_id, input.collection_ids);
      const days = daysOf(row) !== null && input.days !== null ? input.days : undefined;
      await tx.label.update({
        where: { id },
        data: {
          name: input.name,
          style: input.style,
          ...colorsOf(input),
          enabled: input.enabled,
          translations: input.translations,
          ...(days !== undefined ? { settings: { days } } : {}),
        },
      });
      await this.saveRules(tx, actor.store_id, id, input.collection_ids);
      await this.record(tx, "label.updated", id, actor);
      return this.view(await this.row(tx, actor.store_id, id));
    });
  }

  /** Automatic labels are switched off, not deleted (the platform owns their key). */
  async remove(id: string, actor: CatalogActor): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await this.row(tx, actor.store_id, id);
      if (row.kind === "auto")
        throw new AppException(
          ERROR_CODES.VALIDATION_FAILED,
          "Automatic labels can be switched off but not deleted.",
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      await tx.label.delete({ where: { id } });
      await this.record(tx, "label.deleted", id, actor);
    });
  }

  async reorder(storeId: string, ids: string[]): Promise<LabelView[]> {
    await this.prisma.$transaction(
      ids.map((id, position) =>
        this.prisma.label.updateMany({ where: { id, store_id: storeId }, data: { position } }),
      ),
    );
    return this.list(storeId);
  }

  /** Collection page: the labels shown on every product in this collection. */
  async forCollection(storeId: string, collectionId: string): Promise<CollectionLabelsView> {
    await this.collectionRow(this.prisma, storeId, collectionId);
    const rules = await this.prisma.labelCollectionRule.findMany({
      where: { collection_id: collectionId, store_id: storeId },
      select: { label_id: true, label: { select: { position: true } } },
    });
    return {
      label_ids: rules.sort((a, b) => a.label.position - b.label.position).map((r) => r.label_id),
    };
  }

  /** Collection page: replace the labels shown on every product in this collection. */
  async setForCollection(
    collectionId: string,
    input: CollectionLabelsInput,
    actor: CatalogActor,
  ): Promise<CollectionLabelsView> {
    await this.prisma.$transaction(async (tx) => {
      await this.collectionRow(tx, actor.store_id, collectionId);
      await this.checkLabels(tx, actor.store_id, input.label_ids);
      await tx.labelCollectionRule.deleteMany({
        where: { collection_id: collectionId, label_id: { notIn: input.label_ids } },
      });
      if (input.label_ids.length)
        await tx.labelCollectionRule.createMany({
          data: input.label_ids.map((label_id) => ({
            label_id,
            collection_id: collectionId,
            store_id: actor.store_id,
          })),
          skipDuplicates: true,
        });
      await this.audit.recordIn(tx, {
        action: "collection.labels_updated",
        resource_type: "collection",
        resource_id: collectionId,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { label_ids: input.label_ids },
        request_id: actor.request_id,
      });
    });
    return this.forCollection(actor.store_id, collectionId);
  }

  /** Product form: the labels picked on it and what shoppers see now. */
  async forProduct(storeId: string, productId: string): Promise<ProductLabelsView> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, store_id: storeId, deleted_at: null },
      select: {
        id: true,
        hide_auto_labels: true,
        labels: { orderBy: { position: "asc" }, select: { label_id: true } },
      },
    });
    if (!product) throw AppException.notFound("Product");
    const [subject] = await this.subjects(storeId, [productId]);
    const showing = subject
      ? ((await this.forStorefront(storeId, [subject])).get(productId) ?? [])
      : [];
    return {
      label_ids: product.labels.map((l) => l.label_id),
      hide_auto_labels: product.hide_auto_labels,
      showing,
    };
  }

  async setForProduct(
    productId: string,
    input: ProductLabelsInput,
    actor: CatalogActor,
  ): Promise<ProductLabelsView> {
    await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: productId, store_id: actor.store_id, deleted_at: null },
        select: { id: true },
      });
      if (!product) throw AppException.notFound("Product");
      if (input.label_ids.length) {
        const found = await tx.label.count({
          where: { id: { in: input.label_ids }, store_id: actor.store_id },
        });
        if (found !== input.label_ids.length)
          throw new AppException(
            ERROR_CODES.VALIDATION_FAILED,
            "Please check the highlighted fields.",
            HttpStatus.UNPROCESSABLE_ENTITY,
            [{ path: "label_ids", message: "A label was not found" }],
          );
      }
      await tx.productLabel.deleteMany({ where: { product_id: productId } });
      if (input.label_ids.length)
        await tx.productLabel.createMany({
          data: input.label_ids.map((label_id, position) => ({
            product_id: productId,
            label_id,
            store_id: actor.store_id,
            position,
          })),
        });
      await tx.product.update({
        where: { id: productId },
        data: { hide_auto_labels: input.hide_auto_labels },
      });
      await this.audit.recordIn(tx, {
        action: "product.labels_updated",
        resource_type: "product",
        resource_id: productId,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { label_ids: input.label_ids, hide_auto_labels: input.hide_auto_labels },
        request_id: actor.request_id,
      });
    });
    return this.forProduct(actor.store_id, productId);
  }

  /** Add a label to many products (skipping ones that already show two) or remove it. */
  async bulk(
    input: BulkLabelInput,
    actor: CatalogActor,
  ): Promise<{ updated: number; skipped: number }> {
    return this.prisma.$transaction(async (tx) => {
      await this.row(tx, actor.store_id, input.label_id);
      const ids = [...new Set(input.product_ids)];
      const products = await tx.product.findMany({
        where: { id: { in: ids }, store_id: actor.store_id, deleted_at: null },
        select: { id: true, labels: { select: { label_id: true, position: true } } },
      });
      let updated = 0;
      let skipped = ids.length - products.length;
      for (const p of products) {
        const has = p.labels.some((l) => l.label_id === input.label_id);
        if (input.action === "remove") {
          if (!has) continue;
          await tx.productLabel.delete({
            where: { product_id_label_id: { product_id: p.id, label_id: input.label_id } },
          });
          updated++;
        } else if (has) {
          continue;
        } else if (p.labels.length >= MAX_PRODUCT_LABELS) {
          skipped++;
        } else {
          await tx.productLabel.create({
            data: {
              product_id: p.id,
              label_id: input.label_id,
              store_id: actor.store_id,
              position: Math.max(-1, ...p.labels.map((l) => l.position)) + 1,
            },
          });
          updated++;
        }
      }
      await this.record(tx, `label.bulk_${input.action}`, input.label_id, actor, {
        updated,
        skipped,
      });
      return { updated, skipped };
    });
  }

  // ───────────── Storefront ─────────────

  /** Labels for each product (missing = none). One pass for a whole page of products. */
  async forStorefront(
    storeId: string,
    products: LabelSubject[],
    now = new Date(),
  ): Promise<Map<string, StorefrontLabel[]>> {
    const out = new Map<string, StorefrontLabel[]>();
    if (!products.length) return out;
    const labels = await this.prisma.label.findMany({
      where: { store_id: storeId, enabled: true },
      include: { collections: { select: { collection_id: true } } },
    });
    if (!labels.length) return out;
    const ids = products.map((p) => p.id);
    const byId = new Map(labels.map((l) => [l.id, l]));
    const auto = new Map(labels.filter((l) => l.kind === "auto").map((l) => [l.key, l]));
    const ruleCollections = [
      ...new Set(labels.flatMap((l) => l.collections.map((c) => c.collection_id))),
    ];

    const [own, flags, memberships, saleRows, restocked] = await Promise.all([
      this.prisma.productLabel.findMany({
        where: { product_id: { in: ids } },
        orderBy: { position: "asc" },
        select: { product_id: true, label_id: true },
      }),
      this.prisma.product.findMany({
        where: { id: { in: ids }, hide_auto_labels: true },
        select: { id: true },
      }),
      ruleCollections.length
        ? this.prisma.collectionProduct.findMany({
            where: { product_id: { in: ids }, collection_id: { in: ruleCollections } },
            select: { product_id: true, collection_id: true },
          })
        : [],
      auto.has("new_to_sale") || auto.has("further_reduction")
        ? this.prisma.saleItem.findMany({
            where: { product_id: { in: ids }, status: "active", sale: { status: "running" } },
            select: {
              product_id: true,
              created_at: true,
              old_price_minor: true,
              old_compare_minor: true,
              sale: { select: { existing: true } },
            },
          })
        : [],
      auto.has("back_in_stock")
        ? this.prisma.stockMovement.findMany({
            where: {
              store_id: storeId,
              variant_id: { in: products.flatMap((p) => p.variants.map((v) => v.id)) },
              quantity_before: { lte: 0 },
              quantity_after: { gt: 0 },
              created_at: {
                gte: new Date(now.getTime() - (daysOf(auto.get("back_in_stock")!) ?? 7) * DAY),
              },
            },
            select: { variant_id: true },
          })
        : [],
    ]);

    const hidden = new Set(flags.map((f) => f.id));
    const restockedVariants = new Set(restocked.map((r) => r.variant_id));
    const since = (key: AutoLabelKey) => {
      const l = auto.get(key);
      return l ? new Date(now.getTime() - (daysOf(l) ?? 0) * DAY) : null;
    };
    const newSince = since("new");
    const saleSince = since("new_to_sale");

    for (const p of products) {
      const ownDefs = own
        .filter((o) => o.product_id === p.id)
        .flatMap((o) => (byId.has(o.label_id) ? [def(byId.get(o.label_id)!)] : []));
      const inCollections = new Set(
        memberships.filter((m) => m.product_id === p.id).map((m) => m.collection_id),
      );
      const rules = labels
        .filter((l) => l.collections.some((c) => inCollections.has(c.collection_id)))
        .map(def);
      const autoKeys: AutoLabelKey[] = [];
      const sales = saleRows.filter((s) => s.product_id === p.id);
      const available = p.variants.some((v) => v.available);
      if (newSince && p.published_at && new Date(p.published_at) >= newSince) autoKeys.push("new");
      if (saleSince && sales.some((s) => s.created_at >= saleSince)) autoKeys.push("new_to_sale");
      if (
        auto.has("further_reduction") &&
        sales.some(
          (s) =>
            s.sale.existing === "current" &&
            s.old_compare_minor !== null &&
            s.old_compare_minor > s.old_price_minor,
        )
      )
        autoKeys.push("further_reduction");
      if (available && p.variants.some((v) => v.available && restockedVariants.has(v.id)))
        autoKeys.push("back_in_stock");
      if (auto.has("low_stock") && isLowStock(p.variants)) autoKeys.push("low_stock");

      const resolved = resolveLabels({
        own: ownDefs,
        rules,
        auto: autoKeys.flatMap((k) => (auto.has(k) ? [def(auto.get(k)!)] : [])),
        hideAuto: hidden.has(p.id),
      });
      if (resolved.length) out.set(p.id, resolved);
    }
    return out;
  }

  // ───────────── Internals ─────────────

  /** Products as the resolver sees them, read straight from the catalog (admin preview). */
  private async subjects(storeId: string, ids: string[]): Promise<LabelSubject[]> {
    const rows = await this.prisma.product.findMany({
      where: { id: { in: ids }, store_id: storeId, deleted_at: null },
      select: {
        id: true,
        published_at: true,
        variants: {
          where: { deleted_at: null },
          select: {
            id: true,
            inventory_tracking: true,
            continue_selling: true,
            inventory: {
              where: SELLABLE_LEVELS,
              select: { on_hand: true, reserved: true },
            },
          },
        },
      },
    });
    return rows.map((r) => ({
      id: r.id,
      published_at: r.published_at?.toISOString() ?? null,
      variants: r.variants.map((v) => {
        const left = sellableFree(v.inventory);
        const counted = v.inventory_tracking && !v.continue_selling;
        return {
          id: v.id,
          available: !counted || left > 0,
          stock_left: counted && left > 0 && left <= LOW_STOCK_MAX ? left : null,
        };
      }),
    }));
  }

  private async row(client: Client, storeId: string, id: string): Promise<LabelRow> {
    const l = await client.label.findFirst({
      where: { id, store_id: storeId },
      include: LABEL_INCLUDE,
    });
    if (!l) throw AppException.notFound("Label");
    return l;
  }

  private async collectionRow(client: Client, storeId: string, id: string) {
    const c = await client.collection.findFirst({
      where: { id, store_id: storeId },
      select: { id: true },
    });
    if (!c) throw AppException.notFound("Collection");
    return c;
  }

  private async checkLabels(client: Client, storeId: string, ids: string[]) {
    if (!ids.length) return;
    const found = await client.label.count({ where: { id: { in: ids }, store_id: storeId } });
    if (found !== ids.length)
      throw new AppException(
        ERROR_CODES.VALIDATION_FAILED,
        "Please check the highlighted fields.",
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ path: "label_ids", message: "A label was not found" }],
      );
  }

  private async checkCollections(client: Client, storeId: string, ids: string[]) {
    if (!ids.length) return;
    const c = await client.collection.count({ where: { id: { in: ids }, store_id: storeId } });
    if (c !== new Set(ids).size)
      throw new AppException(
        ERROR_CODES.VALIDATION_FAILED,
        "Please check the highlighted fields.",
        HttpStatus.UNPROCESSABLE_ENTITY,
        [{ path: "collection_ids", message: "A collection was not found" }],
      );
  }

  private async saveRules(client: Client, storeId: string, labelId: string, ids: string[]) {
    await client.labelCollectionRule.deleteMany({ where: { label_id: labelId } });
    if (ids.length)
      await client.labelCollectionRule.createMany({
        data: [...new Set(ids)].map((collection_id) => ({
          label_id: labelId,
          collection_id,
          store_id: storeId,
        })),
      });
  }

  private async record(
    tx: Client,
    action: string,
    id: string,
    actor: CatalogActor,
    metadata: Prisma.InputJsonObject = {},
  ) {
    await this.audit.recordIn(tx as Prisma.TransactionClient, {
      action,
      resource_type: "label",
      resource_id: id,
      store_id: actor.store_id,
      actor_user_id: actor.user_id,
      metadata,
      request_id: actor.request_id,
    });
  }

  view(l: LabelRow): LabelView {
    return {
      id: l.id,
      key: l.key,
      name: l.name,
      style: styleOf(l.style),
      bg_color: l.style === "custom" ? l.bg_color : null,
      text_color: l.style === "custom" ? l.text_color : null,
      position: l.position,
      kind: l.kind === "auto" ? "auto" : "manual",
      days: daysOf(l),
      enabled: l.enabled,
      collection_ids: l.collections.map((c) => c.collection_id),
      product_count: l._count.products,
      translations: (l.translations ?? {}) as Record<string, string>,
      updated_at: l.updated_at.toISOString(),
    };
  }
}
