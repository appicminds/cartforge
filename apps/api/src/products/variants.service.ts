import { randomUUID } from "node:crypto";
import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma, storeScoped, type ProductVariant } from "@cartforge/database";
import {
  isColorOption,
  CATALOG_ERROR_CODES,
  ERROR_CODES,
  type FieldError,
  type VariantPlan,
} from "@cartforge/types";
import {
  MAX_VARIANTS,
  type OptionRenames,
  type ProductOptionsApply,
  type ProductOptionsInput,
  type VariantBulkUpdate,
  type VariantDraft,
  type VariantUpdate,
  type WeightUnit,
} from "@cartforge/validation";
import { AuditService } from "../audit/audit.service";
import { addToColorLibrary } from "../catalog/colors.service";
import { attribute } from "../catalog/taxonomy";
import { AppException } from "../common/app-exception";
import { InventoryService } from "../inventory/inventory.service";
import { PrismaService } from "../prisma/prisma.service";
import {
  applyRenames,
  comboKey,
  comboTitle,
  planVariants,
  usedOptions,
  type ExistingVariant,
  type Plan,
} from "./variant-plan";

type Tx = Prisma.TransactionClient;
/** Saving up to 2,048 variants (with stock) takes longer than Prisma's 5 s default. */
export const VARIANT_TX = { timeout: 120_000, maxWait: 10_000 } as const;
const LIVE = { deleted_at: null } as const;

export interface VariantActor {
  store_id: string;
  user_id: string;
  request_id?: string;
  /** Needed to set stock counts from the variants table (`variants[].on_hand`). */
  can_adjust_inventory?: boolean;
}

/** Fields shared by variant edits and simple-product edits (applied to the default variant). */
export interface VariantFieldInput {
  sku?: string | null;
  barcode?: string | null;
  price_minor?: number | null;
  compare_at_minor?: number | null;
  cost_minor?: number | null;
  inventory_tracking?: boolean;
  continue_selling?: boolean;
  low_stock_threshold?: number | null;
  media_asset_id?: string | null;
  weight?: number | null;
  weight_unit?: WeightUnit;
  country_of_origin?: string | null;
  hs_code?: string | null;
}

const big = (v: number | null | undefined) => (v === null || v === undefined ? null : BigInt(v));
const num = (v: bigint | null) => (v === null ? null : Number(v));

export function skuTaken(sku: string, path = "sku") {
  return AppException.conflict(
    "Another variant in this store already uses this SKU.",
    [{ path, message: `The SKU "${sku}" is already in use.`, code: "taken" }],
    CATALOG_ERROR_CODES.SKU_TAKEN,
  );
}

export function isSkuViolation(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") return false;
  const t = err.meta?.target;
  return (Array.isArray(t) ? t.join(",") : String(t ?? "")).includes("sku");
}

@Injectable()
export class VariantsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly inventory: InventoryService,
  ) {}

  // ───────────── Options & generation ─────────────

  async preview(
    storeId: string,
    productId: string,
    options: ProductOptionsInput,
    renames?: OptionRenames,
    deleted?: string[][],
  ): Promise<VariantPlan> {
    const existing = await this.loadExisting(this.prisma, storeId, productId);
    return this.describe(
      planVariants(options, applyRenames(existing.variants, renames), { deleted }),
      existing.onHand,
      existing.skus,
    );
  }

  /**
   * Applies options and reconciles variants. Removing variants requires
   * `confirm_removals` (PRD §8.4 F: no accidental regeneration).
   */
  async apply(
    productId: string,
    input: ProductOptionsApply,
    actor: VariantActor,
  ): Promise<VariantPlan> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM products WHERE id = ${productId}::uuid AND store_id = ${actor.store_id}::uuid AND deleted_at IS NULL FOR UPDATE`;
        if (!locked.length) throw AppException.notFound("Product");
        return this.applyIn(tx, productId, input, actor);
      }, VARIANT_TX);
    } catch (err) {
      if (isSkuViolation(err)) throw skuTaken("(generated)");
      throw err;
    }
  }

  /**
   * The work of `apply` inside the caller's transaction (product create and save use
   * it so options, variants and the product's own fields succeed or fail together).
   * The caller holds the product's row lock.
   */
  async applyIn(
    tx: Tx,
    productId: string,
    input: ProductOptionsApply,
    actor: VariantActor,
    /** The product is being created: every stock count is its starting stock. */
    opts: { creating?: boolean } = {},
  ): Promise<VariantPlan> {
    const setsStock = input.variants?.some((d) => d.on_hand !== undefined || d.levels?.length);
    if (setsStock && !actor.can_adjust_inventory) {
      throw new AppException(
        ERROR_CODES.FORBIDDEN,
        "You don't have permission to set stock quantities.",
        HttpStatus.FORBIDDEN,
        [
          {
            path: "variants",
            message: "Requires the inventory adjust permission.",
            code: "forbidden",
          },
        ],
      );
    }
    const linkedOptions = this.checkLinked(input.options);
    const existing = await this.loadExisting(tx, actor.store_id, productId);
    const plan = planVariants(linkedOptions, applyRenames(existing.variants, input.renames), {
      deleted: input.deleted,
    });
    if (linkedOptions.length && !plan.ordered.length) {
      throw AppException.validation([
        {
          path: "variants",
          message: "A product needs at least one variant.",
          code: "required",
        },
      ]);
    }
    if (plan.ordered.length > MAX_VARIANTS) {
      throw AppException.validation([
        {
          path: "variants",
          message: `A product can have up to ${MAX_VARIANTS} variants; this makes ${plan.ordered.length}.`,
          code: "too_many",
        },
      ]);
    }
    const described = this.describe(plan, existing.onHand, existing.skus);

    if (plan.remove.length && !input.confirm_removals) {
      throw new AppException(
        CATALOG_ERROR_CODES.VARIANT_REMOVAL_REQUIRES_CONFIRMATION,
        `This change removes ${plan.remove.length} variant${plan.remove.length === 1 ? "" : "s"}. Confirm to continue.`,
        HttpStatus.CONFLICT,
        described.remove.map((r) => ({
          path: `variant:${r.variant_id}`,
          message: r.title,
          code: "will_remove",
        })),
      );
    }

    // Recreate options/values (variant links are rebuilt below). Values no variant
    // uses (all their variants were deleted) are dropped.
    const options = usedOptions(linkedOptions, plan.ordered);
    await tx.productOption.deleteMany({ where: { product_id: productId } });
    const valueIds: Map<string, string>[] = [];
    // Colour values without their own swatch take the library's (import, API clients).
    const library = options.some((o) => isColorOption(o.name))
      ? new Map(
          (
            await tx.storeColor.findMany({
              where: { store_id: actor.store_id },
              select: { name_key: true, hex: true },
            })
          ).map((c) => [c.name_key, c.hex]),
        )
      : new Map<string, string>();
    const swatchFor = (opt: (typeof options)[number], value: string) =>
      swatchOf(opt.swatches, value) ??
      (isColorOption(opt.name) ? (library.get(value.toLowerCase()) ?? null) : null);
    for (const [i, opt] of options.entries()) {
      const created = await tx.productOption.create({
        data: {
          store_id: actor.store_id,
          product_id: productId,
          name: opt.name,
          position: i,
          linked_attribute: opt.linked ?? null,
          values: {
            createMany: {
              data: opt.values.map((value, j) => ({
                store_id: actor.store_id,
                value,
                position: j,
                swatch: swatchFor(opt, value),
              })),
            },
          },
        },
        include: { values: true },
      });
      valueIds.push(new Map(created.values.map((v) => [v.value.toLowerCase(), v.id])));
      // New colours of the merchant's own join the store's library.
      if (isColorOption(opt.name))
        await addToColorLibrary(
          tx,
          actor.store_id,
          created.values.flatMap((v) => (v.swatch ? [{ name: v.value, hex: v.swatch }] : [])),
        );
    }
    const idsFor = (combo: string[]) =>
      combo.map((value, i) => valueIds[i]!.get(value.toLowerCase())!);
    const signature = (ids: string[]) => [...ids].sort().join(",");
    const positionOf = new Map(plan.ordered.map((c, i) => [comboKey(c), i]));
    /** combination → variant id, for the variant fields sent with the change. */
    const idOf = new Map<string, string>();
    const createdIds = new Set<string>(opts.creating ? existing.rows.map((r) => r.id) : []);

    // Removed variants first, so their signatures/SKUs free up.
    if (plan.remove.length) {
      await tx.productVariant.updateMany({
        where: { id: { in: plan.remove.map((r) => r.id) } },
        data: { deleted_at: new Date() },
      });
    }

    const template =
      existing.rows.find((r) => r.id === plan.keep[0]?.variant_id) ?? existing.rows[0];
    const links: { variant_id: string; option_value_id: string }[] = [];

    // Kept variants: new titles, signatures and positions in one statement.
    if (plan.keep.length) {
      await tx.productVariantOptionValue.deleteMany({
        where: { variant_id: { in: plan.keep.map((k) => k.variant_id) } },
      });
      const rows = plan.keep.map((k) => {
        const ids = idsFor(k.combination);
        for (const option_value_id of ids)
          links.push({ variant_id: k.variant_id, option_value_id });
        idOf.set(comboKey(k.combination), k.variant_id);
        return Prisma.sql`(${k.variant_id}::uuid, ${comboTitle(k.combination)}, ${signature(ids)}, ${positionOf.get(comboKey(k.combination)) ?? 0}::int)`;
      });
      for (let i = 0; i < rows.length; i += 500) {
        await tx.$executeRaw`
          UPDATE product_variants AS v
             SET title = x.title, option_signature = x.sig, position = x.pos, updated_at = now()
            FROM (VALUES ${Prisma.join(rows.slice(i, i + 500))}) AS x(id, title, sig, pos)
           WHERE v.id = x.id`;
      }
    }

    // New variants start from the first kept variant's pricing/settings, not from zero.
    if (plan.create.length) {
      const location = await this.inventory.defaultLocation(tx, actor.store_id);
      const currency = (
        await tx.store.findUniqueOrThrow({
          where: { id: actor.store_id },
          select: { currency: true },
        })
      ).currency;
      const fresh = plan.create.map((combo) => {
        const id = randomUUID();
        const ids = idsFor(combo);
        for (const option_value_id of ids) links.push({ variant_id: id, option_value_id });
        idOf.set(comboKey(combo), id);
        createdIds.add(id);
        return {
          id,
          store_id: actor.store_id,
          product_id: productId,
          title: comboTitle(combo),
          position: positionOf.get(comboKey(combo)) ?? 0,
          option_signature: signature(ids),
          currency,
          price_minor: template?.price_minor ?? null,
          compare_at_minor: template?.compare_at_minor ?? null,
          cost_minor: template?.cost_minor ?? null,
          inventory_tracking: template?.inventory_tracking ?? true,
          continue_selling: template?.continue_selling ?? false,
          weight: template?.weight ?? null,
          weight_unit: template?.weight_unit ?? "kg",
          country_of_origin: template?.country_of_origin ?? null,
          hs_code: template?.hs_code ?? null,
        };
      });
      await tx.productVariant.createMany({ data: fresh });
      await tx.inventoryLevel.createMany({
        data: fresh.map((v) => ({
          store_id: actor.store_id,
          variant_id: v.id,
          location_id: location.id,
        })),
        skipDuplicates: true,
      });
    }
    if (links.length) await tx.productVariantOptionValue.createMany({ data: links });

    const fieldsChanged = await this.applyDrafts(tx, productId, input, idOf, createdIds, actor);

    await tx.product.update({
      where: { id: productId },
      data: {
        product_type: options.length ? "variable" : "simple",
        updated_by: actor.user_id,
      },
    });
    await this.audit.recordIn(tx, {
      action: "product.variants.updated",
      resource_type: "product",
      resource_id: productId,
      store_id: actor.store_id,
      actor_user_id: actor.user_id,
      metadata: {
        options: options.map((o) => ({ name: o.name, values: o.values })),
        kept: described.keep.length,
        created: described.create.slice(0, 200).map((c) => c.title),
        removed: described.remove.slice(0, 200).map((r) => ({
          id: r.variant_id,
          title: r.title,
          on_hand: r.on_hand,
        })),
        ...(input.renames && { renames: input.renames }),
        ...(fieldsChanged.length && { variants_changed: fieldsChanged.slice(0, 200) }),
      },
      request_id: actor.request_id,
    });
    return described;
  }

  /**
   * Linked options (Shopify's category metafields) take their values from the category
   * attribute's standard list; values are stored with the list's spelling.
   */
  private checkLinked(options: ProductOptionsApply["options"]): ProductOptionsApply["options"] {
    const errors: FieldError[] = [];
    const out = options.map((o, i) => {
      if (!o.linked) return o;
      const attr = attribute(o.linked);
      if (!attr) {
        errors.push({
          path: `options.${i}.linked`,
          message: `${o.name}: unknown category attribute.`,
          code: "not_found",
        });
        return o;
      }
      const std = new Map(attr.values.map((v) => [v.toLowerCase(), v]));
      // A colour of the merchant's own (with a picked swatch) can stand next to the list's,
      // like a new colour entry in Shopify.
      const bad = o.values.filter((v) => !std.has(v.toLowerCase()) && !swatchOf(o.swatches, v));
      if (bad.length) {
        errors.push({
          path: `options.${i}.values`,
          message: `${o.name} is linked to the category's ${attr.name} list, which doesn't have ${bad.map((b) => `"${b}"`).join(", ")}. Unlink it to use your own values.`,
          code: "not_in_list",
        });
      }
      return { ...o, values: o.values.map((v) => std.get(v.toLowerCase()) ?? v) };
    });
    if (errors.length) throw AppException.validation(errors);
    return out;
  }

  /**
   * Writes the variant fields typed in the variants table. Errors are collected for
   * every row (`variants.<i>.<field>`) so the merchant sees all of them at once.
   */
  private async applyDrafts(
    tx: Tx,
    productId: string,
    input: ProductOptionsApply,
    idOf: Map<string, string>,
    /** Variants made by this change: their first stock count is "initial". */
    createdIds: Set<string>,
    actor: VariantActor,
  ): Promise<{ title: string; changed: string[] }[]> {
    if (!input.variants?.length) return [];
    const errors: FieldError[] = [];
    const out: { title: string; changed: string[] }[] = [];
    const ids = input.variants
      .map((d) => idOf.get(comboKey(d.combination)))
      .filter((x): x is string => Boolean(x));
    const rows = await tx.productVariant.findMany({ where: { id: { in: ids } } });
    const byId = new Map(rows.map((r) => [r.id, r]));

    // SKUs: one query for clashes with other variants, and none repeated within the save.
    const wanted = new Map<string, number>();
    for (const d of input.variants) if (d.sku) wanted.set(d.sku, (wanted.get(d.sku) ?? 0) + 1);
    const taken = wanted.size
      ? await tx.productVariant.findMany({
          where: storeScoped(actor.store_id, { sku: { in: [...wanted.keys()] }, ...LIVE }),
          select: { id: true, sku: true },
        })
      : [];
    const skuOwner = new Map(taken.map((t) => [t.sku!, t.id]));
    const draftSkuOf = new Map(
      input.variants.map((d) => [idOf.get(comboKey(d.combination)), d.sku] as const),
    );

    // SKUs moving between this product's variants (A takes B's, B takes another):
    // clear the old ones first so the unique index doesn't trip half-way.
    const moving = input.variants
      .map((d) => {
        const v = byId.get(idOf.get(comboKey(d.combination)) ?? "");
        return v && v.sku && d.sku !== undefined && d.sku !== v.sku ? v.id : null;
      })
      .filter((x): x is string => Boolean(x));
    if (moving.length)
      await tx.productVariant.updateMany({ where: { id: { in: moving } }, data: { sku: null } });

    const locations = await this.inventory.activeLocations(tx, actor.store_id);
    const locationIds = new Set(locations.map((l) => l.id));
    const main = locations[0]!;

    for (const [i, d] of input.variants.entries()) {
      const id = idOf.get(comboKey(d.combination));
      const v = id ? byId.get(id) : undefined;
      if (!v) {
        errors.push({
          path: `variants.${i}.combination`,
          message: `${comboTitle(d.combination)} isn't one of this product's variants.`,
          code: "not_found",
        });
        continue;
      }
      const { combination: _c, on_hand, levels, ...fields } = d;
      if (fields.sku && fields.sku !== v.sku) {
        const owner = skuOwner.get(fields.sku);
        // Taken by a variant that keeps it (not one that gives it up in this save).
        const ownerKeeps = owner && owner !== v.id && draftSkuOf.get(owner) === undefined;
        if ((wanted.get(fields.sku) ?? 0) > 1 || ownerKeeps) {
          errors.push({
            path: `variants.${i}.sku`,
            message: `${v.title}: The SKU "${fields.sku}" is already in use.`,
            code: "taken",
          });
          continue;
        }
      }
      try {
        const changed = await this.applyFields(tx, actor.store_id, v, fields, {
          skuChecked: true,
          mainLocationId: main.id,
        });
        const tracking = fields.inventory_tracking ?? v.inventory_tracking;
        const counts = new Map<string, number>();
        for (const l of levels ?? []) {
          if (!locationIds.has(l.location_id)) {
            errors.push({
              path: `variants.${i}.levels`,
              message: `${v.title}: that location isn't active.`,
              code: "not_found",
            });
            continue;
          }
          counts.set(l.location_id, l.on_hand);
        }
        if (on_hand !== undefined) counts.set(main.id, on_hand);
        if (tracking && counts.size) {
          for (const [locationId, count] of counts) {
            const level = await this.inventory.lockLevel(tx, actor.store_id, v.id, locationId);
            if (level.on_hand === count) continue;
            const fresh = createdIds.has(v.id);
            await this.inventory.applyInTx(tx, {
              store_id: actor.store_id,
              variant_id: v.id,
              location_id: locationId,
              mode: "set",
              quantity: count,
              type: fresh ? "initial" : "correction",
              reason: fresh ? "Initial stock" : "Edited on the product page",
              reference: { type: "product", id: productId },
              actor_id: actor.user_id,
              request_id: actor.request_id,
            });
            if (!changed.includes("on_hand")) changed.push("on_hand");
          }
        }
        if (changed.length) out.push({ title: v.title, changed });
      } catch (err) {
        if (err instanceof AppException && err.fields?.length) {
          errors.push(
            ...err.fields.map((f) => ({
              ...f,
              path: `variants.${i}.${f.path}`,
              message: `${v.title}: ${f.message}`,
            })),
          );
        } else throw err;
      }
    }
    if (errors.length) throw AppException.validation(errors, "Some variants couldn't be saved.");
    return out;
  }

  /** Variant images from the variants table, once the product's gallery is saved. */
  async applyDraftImages(
    tx: Tx,
    storeId: string,
    productId: string,
    drafts: VariantDraft[],
  ): Promise<void> {
    const errors: FieldError[] = [];
    for (const [i, d] of drafts.entries()) {
      if (d.media_asset_id === undefined) continue;
      const v = await tx.productVariant.findFirst({
        where: { product_id: productId, title: comboTitle(d.combination), ...LIVE },
      });
      if (!v) continue;
      try {
        await this.applyFields(tx, storeId, v, { media_asset_id: d.media_asset_id });
      } catch (err) {
        if (err instanceof AppException && err.fields?.length)
          errors.push(
            ...err.fields.map((f) => ({
              ...f,
              path: `variants.${i}.${f.path}`,
              message: `${v.title}: ${f.message}`,
            })),
          );
        else throw err;
      }
    }
    if (errors.length) throw AppException.validation(errors, "Some variants couldn't be saved.");
  }

  // ───────────── Variant edits ─────────────

  async update(variantId: string, input: VariantUpdate, actor: VariantActor): Promise<string> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const variant = await this.lockVariant(tx, actor.store_id, variantId);
        const { levels, ...fields } = input;
        const changed = await this.applyFields(tx, actor.store_id, variant, fields);
        if (levels?.length) {
          if (!actor.can_adjust_inventory)
            throw new AppException(
              ERROR_CODES.FORBIDDEN,
              "You don't have permission to set stock quantities.",
              HttpStatus.FORBIDDEN,
              [
                {
                  path: "levels",
                  message: "Requires the inventory adjust permission.",
                  code: "forbidden",
                },
              ],
            );
          if (!(fields.inventory_tracking ?? variant.inventory_tracking))
            throw new AppException(
              CATALOG_ERROR_CODES.INVENTORY_NOT_TRACKED,
              "Turn on inventory tracking for this variant before setting stock.",
              HttpStatus.UNPROCESSABLE_ENTITY,
            );
          const active = new Set(
            (await this.inventory.activeLocations(tx, actor.store_id)).map((l) => l.id),
          );
          for (const [i, l] of levels.entries()) {
            if (!active.has(l.location_id))
              throw AppException.validation([
                {
                  path: `levels.${i}.location_id`,
                  message: "That location isn't active.",
                  code: "not_found",
                },
              ]);
            const level = await this.inventory.lockLevel(
              tx,
              actor.store_id,
              variant.id,
              l.location_id,
            );
            if (level.on_hand === l.on_hand) continue;
            await this.inventory.applyInTx(tx, {
              store_id: actor.store_id,
              variant_id: variant.id,
              location_id: l.location_id,
              mode: "set",
              quantity: l.on_hand,
              type: "correction",
              reason: "Edited on the variant page",
              reference: { type: "product", id: variant.product_id },
              actor_id: actor.user_id,
              request_id: actor.request_id,
            });
            if (!changed.includes("on_hand")) changed.push("on_hand");
          }
        }
        if (changed.length) {
          await tx.product.update({
            where: { id: variant.product_id },
            data: { updated_by: actor.user_id },
          });
          await this.audit.recordIn(tx, {
            action: "variant.updated",
            resource_type: "variant",
            resource_id: variantId,
            store_id: actor.store_id,
            actor_user_id: actor.user_id,
            metadata: { product_id: variant.product_id, changed },
            request_id: actor.request_id,
          });
        }
        return variant.product_id;
      });
    } catch (err) {
      if (input.sku && isSkuViolation(err)) throw skuTaken(input.sku);
      throw err;
    }
  }

  async bulkUpdate(
    productId: string,
    input: VariantBulkUpdate,
    actor: VariantActor,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: storeScoped(actor.store_id, { id: productId, ...LIVE }),
      });
      if (!product) throw AppException.notFound("Product");
      const variants = await tx.productVariant.findMany({
        where: { id: { in: input.variant_ids }, product_id: productId, ...LIVE },
      });
      if (variants.length !== new Set(input.variant_ids).size) {
        throw new AppException(
          CATALOG_ERROR_CODES.VARIANT_NOT_FOUND,
          "Some variants were not found on this product.",
          HttpStatus.NOT_FOUND,
        );
      }
      const errors: FieldError[] = [];
      for (const v of variants) {
        try {
          await this.applyFields(tx, actor.store_id, v, input.set);
        } catch (err) {
          if (err instanceof AppException && err.fields?.length) {
            errors.push(...err.fields.map((f) => ({ ...f, message: `${v.title}: ${f.message}` })));
          } else throw err;
        }
      }
      if (errors.length)
        throw AppException.validation(errors, "Some variants couldn't be updated.");
      await tx.product.update({ where: { id: productId }, data: { updated_by: actor.user_id } });
      await this.audit.recordIn(tx, {
        action: "variant.bulk_updated",
        resource_type: "product",
        resource_id: productId,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { variant_ids: input.variant_ids, set: input.set },
        request_id: actor.request_id,
      });
    });
  }

  /**
   * Validates and writes per-variant fields: SKU uniqueness, compare-at vs
   * stored price, variant image belongs to the product, low-stock threshold.
   * Returns the names of fields that actually changed.
   */
  async applyFields(
    tx: Tx,
    storeId: string,
    v: ProductVariant,
    input: VariantFieldInput,
    opts: { skuChecked?: boolean; mainLocationId?: string } = {},
  ): Promise<string[]> {
    const data: Prisma.ProductVariantUpdateInput = {};
    const changed: string[] = [];

    if (input.sku !== undefined && input.sku !== v.sku) {
      if (input.sku && !opts.skuChecked) {
        const clash = await tx.productVariant.findFirst({
          where: storeScoped(storeId, { sku: input.sku, ...LIVE, NOT: { id: v.id } }),
          select: { id: true },
        });
        if (clash) throw skuTaken(input.sku);
      }
      data.sku = input.sku;
      changed.push("sku");
    }
    if (input.barcode !== undefined && input.barcode !== v.barcode) {
      data.barcode = input.barcode;
      changed.push("barcode");
    }

    const price = {
      price_minor: num(v.price_minor),
      compare_at_minor: num(v.compare_at_minor),
      cost_minor: num(v.cost_minor),
    };
    for (const f of ["price_minor", "compare_at_minor", "cost_minor"] as const) {
      if (input[f] !== undefined && input[f] !== price[f]) {
        price[f] = input[f] ?? null;
        data[f] = big(input[f]);
        changed.push(f);
      }
    }
    if (
      price.compare_at_minor !== null &&
      price.price_minor !== null &&
      price.compare_at_minor <= price.price_minor
    ) {
      throw AppException.validation([
        {
          path: "compare_at_minor",
          message: "Compare-at price must be higher than the price.",
          code: "too_low",
        },
      ]);
    }

    for (const f of ["inventory_tracking", "continue_selling"] as const) {
      if (input[f] !== undefined && input[f] !== v[f]) {
        data[f] = input[f];
        changed.push(f);
      }
    }

    if (input.weight !== undefined) {
      const before = v.weight === null ? null : Number(v.weight);
      if (input.weight !== before) {
        data.weight = input.weight === null ? null : new Prisma.Decimal(input.weight);
        changed.push("weight");
      }
    }
    if (input.weight_unit !== undefined && input.weight_unit !== v.weight_unit) {
      data.weight_unit = input.weight_unit;
      changed.push("weight_unit");
    }
    for (const f of ["country_of_origin", "hs_code"] as const) {
      if (input[f] !== undefined && input[f] !== v[f]) {
        data[f] = input[f];
        changed.push(f);
      }
    }

    if (input.media_asset_id !== undefined && input.media_asset_id !== v.media_asset_id) {
      if (input.media_asset_id) {
        const onProduct = await tx.productMedia.findFirst({
          where: { product_id: v.product_id, media_asset_id: input.media_asset_id },
        });
        if (!onProduct) {
          throw AppException.validation([
            {
              path: "media_asset_id",
              message: "Choose one of the product's images.",
              code: "not_on_product",
            },
          ]);
        }
      }
      (data as Record<string, unknown>).media_asset_id = input.media_asset_id;
      changed.push("media_asset_id");
    }

    if (Object.keys(data).length) await tx.productVariant.update({ where: { id: v.id }, data });

    if (input.low_stock_threshold !== undefined) {
      const locationId =
        opts.mainLocationId ?? (await this.inventory.defaultLocation(tx, storeId)).id;
      const level = await tx.inventoryLevel.findUnique({
        where: { variant_id_location_id: { variant_id: v.id, location_id: locationId } },
      });
      if ((level?.low_stock_threshold ?? null) !== input.low_stock_threshold) {
        await this.inventory.setThreshold(tx, storeId, v.id, input.low_stock_threshold);
        changed.push("low_stock_threshold");
      }
    }
    return changed;
  }

  // ───────────── Helpers ─────────────

  private async lockVariant(tx: Tx, storeId: string, variantId: string): Promise<ProductVariant> {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT v.id FROM product_variants v JOIN products p ON p.id = v.product_id AND p.deleted_at IS NULL
      WHERE v.id = ${variantId}::uuid AND v.store_id = ${storeId}::uuid AND v.deleted_at IS NULL
      FOR UPDATE OF v`;
    if (!rows.length) {
      throw new AppException(
        CATALOG_ERROR_CODES.VARIANT_NOT_FOUND,
        "Variant not found.",
        HttpStatus.NOT_FOUND,
      );
    }
    return tx.productVariant.findUniqueOrThrow({ where: { id: variantId } });
  }

  private async loadExisting(
    client: Pick<Tx, "product" | "productVariant">,
    storeId: string,
    productId: string,
  ) {
    const product = await client.product.findFirst({
      where: storeScoped(storeId, { id: productId, ...LIVE }),
      select: { id: true },
    });
    if (!product) throw AppException.notFound("Product");
    const rows = await client.productVariant.findMany({
      where: { product_id: productId, ...LIVE },
      orderBy: { position: "asc" },
      include: {
        option_values: { include: { option_value: { include: { option: true } } } },
        inventory: true,
      },
    });
    const variants: ExistingVariant[] = rows.map((r) => ({
      id: r.id,
      title: r.title,
      position: r.position,
      values: Object.fromEntries(
        r.option_values.map((ov) => [ov.option_value.option.name, ov.option_value.value]),
      ),
    }));
    const onHand = new Map(rows.map((r) => [r.id, r.inventory.reduce((n, l) => n + l.on_hand, 0)]));
    const skus = new Map(rows.map((r) => [r.id, r.sku]));
    return { rows, variants, onHand, skus };
  }

  private describe(
    plan: Plan,
    onHand: Map<string, number>,
    skus: Map<string, string | null>,
  ): VariantPlan {
    return {
      keep: plan.keep.map((k) => ({
        variant_id: k.variant_id,
        from_title: k.from_title,
        title: comboTitle(k.combination),
      })),
      create: plan.create.map((c) => ({ title: comboTitle(c) })),
      remove: plan.remove.map((r) => ({
        variant_id: r.id,
        title: r.title,
        sku: skus.get(r.id) ?? null,
        on_hand: onHand.get(r.id) ?? 0,
      })),
      total_after: plan.ordered.length,
    };
  }
}

/** The colour picked for a value, matched without regard to case ("teal" picks "Teal"'s). */
function swatchOf(swatches: Record<string, string> | undefined, value: string): string | null {
  if (!swatches) return null;
  const k = value.toLowerCase();
  for (const [name, hex] of Object.entries(swatches)) if (name.toLowerCase() === k) return hex;
  return null;
}
