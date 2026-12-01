import { z } from "zod";
import { requiredText, uuidSchema } from "./common.js";

/** Point of Sale (docs/POS.md): registers, staff PINs, pairing, and what registers sync. */

export const POS_TENDERS = ["cash", "card", "wallet"] as const;
export type PosTender = (typeof POS_TENDERS)[number];

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Must be ${max} characters or fewer`)
    .optional()
    .transform((v) => v || undefined);

const money = z.number().int("Whole minor units").min(0).max(1_000_000_000_000);

// ───────────── Admin: registers ─────────────

export const walletDetailsSchema = z
  .object({
    account_title: optionalText(100),
    jazzcash: optionalText(20),
    easypaisa: optionalText(20),
    raast_id: optionalText(40),
    iban: optionalText(40),
  })
  .strict();
export type WalletDetails = z.output<typeof walletDetailsSchema>;

const registerCode = z
  .string()
  .trim()
  .toUpperCase()
  .min(1, "Give the register a short code")
  .max(6, "Up to 6 characters")
  .regex(/^[A-Z0-9]+$/, "Letters and numbers only");

const registerFields = {
  name: requiredText(80),
  location_id: uuidSchema,
  code: registerCode,
  receipt_header: optionalText(500),
  receipt_footer: optionalText(500),
  tenders: z
    .array(z.enum(POS_TENDERS))
    .min(1, "Take at least one kind of payment")
    .transform((t) => [...new Set(t)]),
  wallet_details: walletDetailsSchema.prefault({}),
  default_float_minor: money.default(0),
};

export const registerCreateSchema = z
  .object({
    ...registerFields,
    tenders: registerFields.tenders.default(["cash", "card", "wallet"]),
  })
  .strict();
export type RegisterCreate = z.output<typeof registerCreateSchema>;
export type RegisterCreateInput = z.input<typeof registerCreateSchema>;

export const registerUpdateSchema = z
  .object({
    name: registerFields.name,
    location_id: registerFields.location_id,
    code: registerFields.code,
    receipt_header: optionalText(500).nullable(),
    receipt_footer: optionalText(500).nullable(),
    tenders: registerFields.tenders,
    wallet_details: walletDetailsSchema,
    default_float_minor: money,
  })
  .partial()
  .strict();
export type RegisterUpdate = z.output<typeof registerUpdateSchema>;
export type RegisterUpdateInput = z.input<typeof registerUpdateSchema>;

// ───────────── Admin: staff PINs ─────────────

export const posPinSchema = z
  .string()
  .regex(/^\d{4,6}$/, "Use 4 to 6 digits")
  .refine((p) => !/^(\d)\1+$/.test(p), "Don't use the same digit throughout")
  .refine((p) => !"01234567890".includes(p) && !"9876543210".includes(p), "Avoid a sequence");

export const posStaffSetSchema = z
  .object({
    user_id: uuidSchema,
    pin: posPinSchema.optional(),
    /** Empty = every register. */
    register_ids: z.array(uuidSchema).max(200).default([]),
  })
  .strict();
export type PosStaffSet = z.output<typeof posStaffSetSchema>;
export type PosStaffSetInput = z.input<typeof posStaffSetSchema>;

// ───────────── Device: pairing and catalog ─────────────

export const pairSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .transform((c) => c.replace(/[\s-]/g, ""))
      .pipe(z.string().regex(/^[2-9A-HJKMNP-Z]{8}$/, "Check the pairing code")),
    label: optionalText(80),
    app_version: optionalText(40),
  })
  .strict();
export type PairInput = z.output<typeof pairSchema>;

export const catalogQuerySchema = z.object({
  /** Only changes after this time (ISO); a full snapshot when omitted. */
  since: z.string().datetime({ offset: true }).optional(),
});
export type CatalogQuery = z.output<typeof catalogQuerySchema>;

// ───────────── Device: sync (docs/POS.md §4) ─────────────

const deviceTime = z.string().datetime({ offset: true });

export const posSaleLineSchema = z
  .object({
    variant_id: uuidSchema,
    /** As shown on the receipt; kept even if the product is deleted before the sale syncs. */
    product_title: requiredText(300),
    variant_title: z.string().trim().max(300).default(""),
    sku: optionalText(100),
    quantity: z.number().int().min(1).max(9999),
    /** The price the register charged (store currency, minor units). */
    unit_price_minor: money,
    /** Manual discount on this line, in total. */
    discount_minor: money.default(0),
  })
  .strict();

export const posTenderSchema = z
  .object({
    kind: z.enum(POS_TENDERS),
    /** The part of the sale this tender paid. */
    amount_minor: money.refine((v) => v > 0, "Must be more than zero"),
    /** Cash only: what the customer handed over (change = tendered − amount). */
    tendered_minor: money.optional(),
    /** Card terminal slip or wallet transaction id. */
    reference: optionalText(120),
  })
  .strict()
  .superRefine((t, ctx) => {
    if (t.tendered_minor !== undefined && t.kind !== "cash")
      ctx.addIssue({ code: "custom", path: ["tendered_minor"], message: "Cash only" });
    if (t.tendered_minor !== undefined && t.tendered_minor < t.amount_minor)
      ctx.addIssue({ code: "custom", path: ["tendered_minor"], message: "Less than the amount" });
  });
export type PosTenderInput = z.output<typeof posTenderSchema>;
export type PosTenderRequest = z.input<typeof posTenderSchema>;

export const posSaleSchema = z
  .object({
    client_id: uuidSchema,
    shift_client_id: uuidSchema,
    staff_id: uuidSchema,
    receipt_number: z.string().trim().min(1).max(40),
    sold_at: deviceTime,
    lines: z.array(posSaleLineSchema).min(1).max(500),
    /** Manual discount on the whole sale (spread over lines by the totals engine). */
    cart_discount_minor: money.default(0),
    /** The register's totals, as printed on the receipt. */
    subtotal_minor: money,
    discount_minor: money,
    tax_minor: money,
    total_minor: money,
    tenders: z.array(posTenderSchema).min(1).max(10),
    note: optionalText(500),
  })
  .strict()
  .superRefine((s, ctx) => {
    const paid = s.tenders.reduce((n, t) => n + t.amount_minor, 0);
    if (paid !== s.total_minor)
      ctx.addIssue({
        code: "custom",
        path: ["tenders"],
        message: `Tenders add up to ${paid}, the total is ${s.total_minor}`,
      });
  });
export type PosSaleInput = z.output<typeof posSaleSchema>;

export const posShiftOpenSchema = z
  .object({
    client_id: uuidSchema,
    staff_id: uuidSchema,
    opened_at: deviceTime,
    opening_float_minor: money,
  })
  .strict();
export type PosShiftOpen = z.output<typeof posShiftOpenSchema>;

export const posShiftCloseSchema = z
  .object({
    client_id: uuidSchema,
    staff_id: uuidSchema,
    closed_at: deviceTime,
    counted_cash_minor: money,
    note: optionalText(500),
  })
  .strict();
export type PosShiftClose = z.output<typeof posShiftCloseSchema>;

export const posCashMovementSchema = z
  .object({
    client_id: uuidSchema,
    shift_client_id: uuidSchema,
    staff_id: uuidSchema,
    kind: z.enum(["cash_in", "cash_out"]),
    amount_minor: money.refine((v) => v > 0, "Must be more than zero"),
    reason: requiredText(200),
    occurred_at: deviceTime,
  })
  .strict();
export type PosCashMovementInput = z.output<typeof posCashMovementSchema>;

export const posSyncEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("shift_open"), data: posShiftOpenSchema }).strict(),
  z.object({ type: z.literal("sale"), data: posSaleSchema }).strict(),
  z.object({ type: z.literal("cash_movement"), data: posCashMovementSchema }).strict(),
  z.object({ type: z.literal("shift_close"), data: posShiftCloseSchema }).strict(),
]);
export type PosSyncEvent = z.output<typeof posSyncEventSchema>;
/** What a register sends (optional fields may be left out). */
export type PosSyncEventInput = z.input<typeof posSyncEventSchema>;

export const posSyncSchema = z
  .object({ events: z.array(posSyncEventSchema).min(1).max(50) })
  .strict();
export type PosSyncInput = z.output<typeof posSyncSchema>;

// ───────────── Admin: sync flags ─────────────

export const posFlagListQuerySchema = z.object({
  status: z.enum(["open", "resolved"]).default("open"),
});
export type PosFlagListQuery = z.output<typeof posFlagListQuerySchema>;
