import { z } from "zod";
import { paginationQuerySchema, uuidSchema } from "./common.js";
import { moneyMinorSchema } from "./money.js";

export const MAX_OPTIONS = 3;
export const MAX_OPTION_VALUES = 50;
export const MAX_VARIANTS = 100;

const optionText = (max: number, what: string) =>
  z.string().trim().min(1, `${what} is required`).max(max, `Must be ${max} characters or fewer`);

export const productOptionInputSchema = z.object({
  name: optionText(60, "Option name"),
  values: z
    .array(optionText(80, "Value"))
    .min(1, "Add at least one value")
    .max(MAX_OPTION_VALUES, `Up to ${MAX_OPTION_VALUES} values per option`)
    .refine((v) => new Set(v.map((x) => x.toLowerCase())).size === v.length, {
      message: "Values must be unique",
    }),
});

export const productOptionsSchema = z
  .array(productOptionInputSchema)
  .max(MAX_OPTIONS, `Up to ${MAX_OPTIONS} options`)
  .refine((o) => new Set(o.map((x) => x.name.toLowerCase())).size === o.length, {
    message: "Option names must be unique",
  })
  .refine((o) => o.reduce((n, x) => n * x.values.length, o.length ? 1 : 0) <= MAX_VARIANTS, {
    message: `These options create more than ${MAX_VARIANTS} variants`,
  });
export type ProductOptionsInput = z.output<typeof productOptionsSchema>;

/**
 * Options and values the merchant renamed in place ("Colour" → "Color", "M" → "Medium").
 * Existing variants follow the rename and keep their SKU, price and stock, instead of
 * being removed and created again. `values[].option` is the option's new name.
 */
export const optionRenamesSchema = z
  .object({
    options: z
      .array(z.object({ from: optionText(60, "Option name"), to: optionText(60, "Option name") }))
      .max(MAX_OPTIONS)
      .default([]),
    values: z
      .array(
        z.object({
          option: optionText(60, "Option name"),
          from: optionText(80, "Value"),
          to: optionText(80, "Value"),
        }),
      )
      .max(MAX_OPTIONS * MAX_OPTION_VALUES)
      .default([]),
  })
  .strict();
export type OptionRenames = z.output<typeof optionRenamesSchema>;

const nullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .nullish()
    .transform((v) => (v === undefined ? undefined : v || null));

export const thresholdSchema = z
  .number()
  .int("Whole numbers only")
  .min(0, "Can't be negative")
  .max(1_000_000);

/**
 * One variant's fields as typed in the product page's variants table, found by its
 * values (one per option, in option order), so variants that don't exist yet can be
 * priced in the same save. Omitted fields keep their value (new variants copy the
 * first variant). `on_hand` sets the counted stock at the main location.
 */
export const variantDraftSchema = z
  .object({
    combination: z.array(optionText(80, "Value")).max(MAX_OPTIONS),
    sku: nullableText(100),
    barcode: nullableText(100),
    price_minor: moneyMinorSchema.nullable().optional(),
    compare_at_minor: moneyMinorSchema.nullable().optional(),
    cost_minor: moneyMinorSchema.nullable().optional(),
    inventory_tracking: z.boolean().optional(),
    continue_selling: z.boolean().optional(),
    media_asset_id: uuidSchema.nullable().optional(),
    low_stock_threshold: thresholdSchema.nullable().optional(),
    on_hand: z
      .number()
      .int("Whole numbers only")
      .min(0, "Can't be negative")
      .max(1_000_000)
      .optional(),
  })
  .strict()
  .refine(
    (v) =>
      v.compare_at_minor == null || v.price_minor == null || v.compare_at_minor > v.price_minor,
    { message: "Compare-at price must be higher than the price", path: ["compare_at_minor"] },
  );
export type VariantDraft = z.output<typeof variantDraftSchema>;

/**
 * Options, renames and variant fields saved together, in one transaction: through
 * PUT /products/:id/options, or as `variant_setup` when creating or saving a product.
 */
export const productOptionsApplySchema = z
  .object({
    options: productOptionsSchema,
    renames: optionRenamesSchema.optional(),
    variants: z.array(variantDraftSchema).max(MAX_VARIANTS).optional(),
    /** Required when the change would delete existing variants (PRD §8.4 F). */
    confirm_removals: z.boolean().optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    const keys = new Set<string>();
    v.variants?.forEach((d, i) => {
      if (d.combination.length !== v.options.length)
        ctx.addIssue({
          code: "custom",
          path: ["variants", i, "combination"],
          message: "Give one value for each option",
        });
      const key = d.combination.map((x) => x.toLowerCase()).join("\u0000");
      if (keys.has(key))
        ctx.addIssue({
          code: "custom",
          path: ["variants", i, "combination"],
          message: "This variant is listed twice",
        });
      keys.add(key);
    });
  });
export type ProductOptionsApply = z.output<typeof productOptionsApplySchema>;
export type ProductOptionsApplyInput = z.input<typeof productOptionsApplySchema>;

export const productOptionsPreviewSchema = z
  .object({ options: productOptionsSchema, renames: optionRenamesSchema.optional() })
  .strict();
export type ProductOptionsPreview = z.output<typeof productOptionsPreviewSchema>;

/** Per-variant fields; also accepted on a simple product (applied to its default variant). */
export const variantFieldsSchema = {
  sku: nullableText(100),
  barcode: nullableText(100),
  price_minor: moneyMinorSchema.nullable().optional(),
  compare_at_minor: moneyMinorSchema.nullable().optional(),
  cost_minor: moneyMinorSchema.nullable().optional(),
  inventory_tracking: z.boolean().optional(),
  continue_selling: z.boolean().optional(),
  low_stock_threshold: thresholdSchema.nullable().optional(),
};

const compareAtOk = (v: { price_minor?: number | null; compare_at_minor?: number | null }) =>
  v.compare_at_minor == null || v.price_minor == null || v.compare_at_minor > v.price_minor;

export const variantUpdateSchema = z
  .object({ ...variantFieldsSchema, media_asset_id: uuidSchema.nullable().optional() })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: "Provide at least one field to update",
  })
  .refine(compareAtOk, {
    message: "Compare-at price must be higher than the price",
    path: ["compare_at_minor"],
  });
export type VariantUpdate = z.output<typeof variantUpdateSchema>;

export const variantBulkUpdateSchema = z
  .object({
    variant_ids: z.array(uuidSchema).min(1, "Select at least one variant").max(100),
    set: z
      .object({
        price_minor: moneyMinorSchema.nullable().optional(),
        compare_at_minor: moneyMinorSchema.nullable().optional(),
        cost_minor: moneyMinorSchema.nullable().optional(),
        inventory_tracking: z.boolean().optional(),
        continue_selling: z.boolean().optional(),
      })
      .strict()
      .refine((v) => Object.values(v).some((x) => x !== undefined), {
        message: "Choose something to change",
      }),
  })
  .strict();
export type VariantBulkUpdate = z.output<typeof variantBulkUpdateSchema>;

// ───────────── Inventory ─────────────

export const ADJUSTMENT_REASONS = [
  "received",
  "correction",
  "damaged",
  "shrinkage",
  "returned",
  "other",
] as const;
export const MAX_STOCK = 1_000_000;

export const inventoryAdjustSchema = z
  .object({
    variant_id: uuidSchema,
    location_id: uuidSchema.optional(),
    /** "delta": add/remove; "set": set the on-hand count (a counted stocktake). */
    mode: z.enum(["delta", "set"]).default("delta"),
    quantity: z.number().int("Whole numbers only").min(-MAX_STOCK).max(MAX_STOCK),
    reason: z.enum(ADJUSTMENT_REASONS, { message: "Choose a reason" }),
    note: z.string().trim().max(500).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.mode === "delta" && v.quantity === 0)
      ctx.addIssue({ code: "custom", path: ["quantity"], message: "Enter a non-zero amount" });
    if (v.mode === "set" && v.quantity < 0)
      ctx.addIssue({ code: "custom", path: ["quantity"], message: "Quantity can't be negative" });
    if (v.reason === "other" && !v.note)
      ctx.addIssue({ code: "custom", path: ["note"], message: "Describe the reason" });
  });
export type InventoryAdjust = z.output<typeof inventoryAdjustSchema>;

export const inventoryListQuerySchema = paginationQuerySchema.extend({
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => v || undefined),
  stock: z.enum(["all", "low", "out"]).default("all"),
  sort: z.enum(["product", "available", "updated_at"]).default("product"),
  order: z.enum(["asc", "desc"]).default("asc"),
});
export type InventoryListQuery = z.output<typeof inventoryListQuerySchema>;

export const movementListQuerySchema = paginationQuerySchema.extend({ variant_id: uuidSchema });
export type MovementListQuery = z.output<typeof movementListQuerySchema>;
