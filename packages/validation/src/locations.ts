import { z } from "zod";
import { paginationQuerySchema, requiredText, uuidSchema } from "./common.js";
import { MAX_STOCK } from "./variants.js";

/** POS-0 (docs/POS.md): shops and warehouses, and moving stock between them. */
export const LOCATION_KINDS = ["shop", "warehouse"] as const;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .optional()
    .transform((v) => v || undefined);

export const locationAddressSchema = z
  .object({
    line1: optionalText(200),
    line2: optionalText(200),
    city: optionalText(100),
    region: optionalText(100),
    postal_code: optionalText(20),
    country: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{2}$/, "Use a two-letter country code")
      .optional()
      .or(z.literal("").transform(() => undefined)),
    phone: optionalText(30),
  })
  .strict();
export type LocationAddress = z.output<typeof locationAddressSchema>;

const locationCode = z
  .string()
  .trim()
  .toUpperCase()
  .max(12, "Up to 12 characters")
  .regex(/^[A-Z0-9-]*$/, "Letters, numbers and dashes only")
  .optional()
  .transform((v) => v || undefined);

export const locationCreateSchema = z
  .object({
    name: requiredText(120),
    kind: z.enum(LOCATION_KINDS).default("shop"),
    code: locationCode,
    address: locationAddressSchema.optional(),
  })
  .strict();
export type LocationCreate = z.output<typeof locationCreateSchema>;
export type LocationCreateInput = z.input<typeof locationCreateSchema>;

export const locationUpdateSchema = z
  .object({
    name: requiredText(120).optional(),
    kind: z.enum(LOCATION_KINDS).optional(),
    /** null clears the code. */
    code: locationCode.nullable(),
    address: locationAddressSchema.nullable().optional(),
  })
  .partial()
  .strict();
export type LocationUpdate = z.output<typeof locationUpdateSchema>;
export type LocationUpdateInput = z.input<typeof locationUpdateSchema>;

export const locationListQuerySchema = z.object({
  include_archived: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});
export type LocationListQuery = z.output<typeof locationListQuerySchema>;

export const MAX_TRANSFER_ITEMS = 200;

export const stockTransferSchema = z
  .object({
    from_location_id: uuidSchema,
    to_location_id: uuidSchema,
    items: z
      .array(
        z
          .object({
            variant_id: uuidSchema,
            quantity: z.number().int("Whole numbers only").min(1, "At least 1").max(MAX_STOCK),
          })
          .strict(),
      )
      .min(1, "Add at least one item")
      .max(MAX_TRANSFER_ITEMS, `Up to ${MAX_TRANSFER_ITEMS} items per transfer`),
    note: optionalText(500),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.from_location_id === v.to_location_id)
      ctx.addIssue({
        code: "custom",
        path: ["to_location_id"],
        message: "Choose a different location",
      });
    const seen = new Set<string>();
    v.items.forEach((item, i) => {
      if (seen.has(item.variant_id))
        ctx.addIssue({
          code: "custom",
          path: ["items", i, "variant_id"],
          message: "This item is already in the transfer",
        });
      seen.add(item.variant_id);
    });
  });
export type StockTransferInput = z.output<typeof stockTransferSchema>;
export type StockTransferRequest = z.input<typeof stockTransferSchema>;

export const transferListQuerySchema = paginationQuerySchema.extend({
  location_id: uuidSchema.optional(),
});
export type TransferListQuery = z.output<typeof transferListQuerySchema>;

export const levelsQuerySchema = z.object({ variant_id: uuidSchema });
export type LevelsQuery = z.output<typeof levelsQuerySchema>;
