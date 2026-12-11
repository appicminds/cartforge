import { z } from "zod";
import { uuidSchema } from "./common.js";
import { moneyMinorSchema } from "./money.js";

export const ADDON_STYLES = ["cards", "list"] as const;
export const ADDON_APPLIES_TO = ["all", "collections", "products"] as const;
export const ADDON_KINDS = ["fixed", "product"] as const;
export const MAX_ADDON_OPTIONS = 10;

/** One option of an add-on group. `id` keeps an existing option (its old order lines stay linked). */
export const addonOptionSchema = z
  .object({
    id: uuidSchema.optional(),
    label: z.string().trim().min(1, "Enter a name").max(80),
    description: z.string().trim().max(200).default(""),
    tag: z.string().trim().max(40).default(""),
    kind: z.enum(ADDON_KINDS).default("fixed"),
    /** fixed: extra price (0 = included). product: null = the linked product's own price. */
    price_minor: moneyMinorSchema.nullable().default(0),
    linked_variant_id: uuidSchema.nullable().default(null),
    is_default: z.boolean().default(false),
  })
  .strict()
  .superRefine((o, ctx) => {
    if (o.kind === "fixed" && o.price_minor === null)
      ctx.addIssue({
        code: "custom",
        path: ["price_minor"],
        message: "Enter a price (0 = included)",
      });
    if (o.kind === "product" && !o.linked_variant_id)
      ctx.addIssue({ code: "custom", path: ["linked_variant_id"], message: "Choose a product" });
  });
export type AddonOptionInput = z.output<typeof addonOptionSchema>;

export const addonGroupSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name").max(80),
    heading: z.string().trim().max(120).default(""),
    style: z.enum(ADDON_STYLES).default("cards"),
    applies_to: z.enum(ADDON_APPLIES_TO).default("all"),
    collection_ids: z.array(uuidSchema).max(200).default([]),
    product_ids: z.array(uuidSchema).max(500).default([]),
    excluded_product_ids: z.array(uuidSchema).max(500).default([]),
    active: z.boolean().default(true),
    options: z.array(addonOptionSchema).min(1, "Add at least one option").max(MAX_ADDON_OPTIONS),
  })
  .strict()
  .superRefine((g, ctx) => {
    if (g.options.filter((o) => o.is_default).length > 1)
      ctx.addIssue({
        code: "custom",
        path: ["options"],
        message: "Only one option can be the default",
      });
    if (g.applies_to === "collections" && !g.collection_ids.length)
      ctx.addIssue({
        code: "custom",
        path: ["collection_ids"],
        message: "Choose at least one collection",
      });
    if (g.applies_to === "products" && !g.product_ids.length)
      ctx.addIssue({
        code: "custom",
        path: ["product_ids"],
        message: "Choose at least one product",
      });
  });
export type AddonGroupInput = z.output<typeof addonGroupSchema>;

/** Product page: switch groups on or off for one product. */
export const productAddonsSchema = z
  .object({ group_id: uuidSchema, enabled: z.boolean() })
  .strict();
export type ProductAddonsInput = z.output<typeof productAddonsSchema>;

export const addonOrderSchema = z.object({ ids: z.array(uuidSchema).max(100) }).strict();
