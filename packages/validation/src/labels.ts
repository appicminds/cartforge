import { z } from "zod";
import { uuidSchema } from "./common.js";

const STYLES = ["neutral", "tint", "dark", "custom"] as const;
const hex = z
  .string()
  .trim()
  .regex(/^#[0-9a-fA-F]{6}$/, "Use a colour like #8c5539")
  .transform((v) => v.toLowerCase());

/** Create or update a label. Automatic labels can't change kind; their key is fixed. */
export const labelSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a name").max(40),
    style: z.enum(STYLES).default("neutral"),
    /** Custom style: background and text colours. */
    bg_color: hex.nullable().default(null),
    text_color: hex.nullable().default(null),
    enabled: z.boolean().default(true),
    /** Automatic labels only: how long the label lasts. */
    days: z.number().int().min(1).max(365).nullable().default(null),
    collection_ids: z.array(uuidSchema).max(200).default([]),
    /** Language code → text; kept for later (docs/LOCALIZATION.md). */
    translations: z
      .record(z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/), z.string().trim().max(40))
      .default({}),
  })
  .strict()
  .superRefine((l, ctx) => {
    if (l.style !== "custom") return;
    if (!l.bg_color)
      ctx.addIssue({ code: "custom", path: ["bg_color"], message: "Choose a background colour" });
    if (!l.text_color)
      ctx.addIssue({ code: "custom", path: ["text_color"], message: "Choose a text colour" });
  });
export type LabelInput = z.output<typeof labelSchema>;

export const labelOrderSchema = z.object({ ids: z.array(uuidSchema).max(100) }).strict();

/** Product form: the labels picked on this product (in order) and the automatic switch. */
export const productLabelsSchema = z
  .object({
    label_ids: z
      .array(uuidSchema)
      .max(2, "A product can show two labels")
      .refine((ids) => new Set(ids).size === ids.length, "Pick each label once")
      .default([]),
    hide_auto_labels: z.boolean().default(false),
  })
  .strict();
export type ProductLabelsInput = z.output<typeof productLabelsSchema>;

/** Product list bulk action: add a label to, or remove it from, many products. */
export const bulkLabelSchema = z
  .object({
    label_id: uuidSchema,
    action: z.enum(["add", "remove"]),
    product_ids: z.array(uuidSchema).min(1).max(500),
  })
  .strict();
export type BulkLabelInput = z.output<typeof bulkLabelSchema>;

/** Collection page: the labels shown on every product in this collection. */
export const collectionLabelsSchema = z
  .object({
    label_ids: z
      .array(uuidSchema)
      .max(50)
      .refine((ids) => new Set(ids).size === ids.length, "Pick each label once")
      .default([]),
  })
  .strict();
export type CollectionLabelsInput = z.output<typeof collectionLabelsSchema>;
