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
  /** Manual discount staff may give without a manager's PIN (basis points of the sale). */
  max_discount_bps: z.number().int().min(0).max(10_000).default(1000),
  auto_print: z.boolean().default(false),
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
    max_discount_bps: z.number().int().min(0).max(10_000),
    auto_print: z.boolean(),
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

// ───────────── Device: customers at the till (POS-2) ─────────────

/** A customer added at the register: a phone number or an email is enough. */
export const posCustomerInputSchema = z
  .object({
    first_name: optionalText(100),
    last_name: optionalText(100),
    phone: z
      .string()
      .trim()
      .max(30)
      .regex(/^\+?[\d\s()-]{7,}$/, "Enter a phone number")
      .optional()
      .or(z.literal("").transform(() => undefined)),
    email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Enter an email address")
      .max(254)
      .optional()
      .or(z.literal("").transform(() => undefined)),
  })
  .strict()
  .refine((c) => c.phone || c.email, {
    message: "Add a phone number or an email",
    path: ["phone"],
  });
export type PosCustomerInput = z.output<typeof posCustomerInputSchema>;
export type PosCustomerRequest = z.input<typeof posCustomerInputSchema>;

export const posCustomerQuerySchema = z.object({ q: z.string().trim().min(2).max(100) });
export type PosCustomerQuery = z.output<typeof posCustomerQuerySchema>;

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
    /** Wallet paid by scanning the register's QR (POS-4): checked against the provider. */
    pay_intent_id: uuidSchema.optional(),
  })
  .strict()
  .superRefine((t, ctx) => {
    if (t.tendered_minor !== undefined && t.kind !== "cash")
      ctx.addIssue({ code: "custom", path: ["tendered_minor"], message: "Cash only" });
    if (t.pay_intent_id && t.kind !== "wallet")
      ctx.addIssue({ code: "custom", path: ["pay_intent_id"], message: "Wallet only" });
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
    /** A customer found at the till, or one added there (created when the sale syncs). */
    customer_id: uuidSchema.optional(),
    customer_new: posCustomerInputSchema.optional(),
    /**
     * Store discounts the register applied (already included in the line and sale
     * discounts above), so the server can record them and count their uses.
     */
    applied_discounts: z
      .array(z.object({ id: uuidSchema, amount_minor: money }).strict())
      .max(10)
      .default([]),
    /** Secret for the receipt link, made on the register (only its hash is stored). */
    receipt_key: z
      .string()
      .regex(/^[A-Za-z0-9_-]{16,64}$/)
      .optional(),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.customer_id && s.customer_new)
      ctx.addIssue({ code: "custom", path: ["customer_new"], message: "One customer per sale" });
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

/**
 * A return at the till (POS-2). Items are named by product, so a register can return its
 * own sales offline; the server matches them to the order's lines. One refund method.
 */
export const posReturnSchema = z
  .object({
    client_id: uuidSchema,
    shift_client_id: uuidSchema,
    staff_id: uuidSchema,
    /** The original sale: the register's id for it, or the order id (looked up online). */
    order_client_id: uuidSchema.optional(),
    order_id: uuidSchema.optional(),
    receipt_number: z.string().trim().min(1).max(40),
    returned_at: deviceTime,
    lines: z
      .array(
        z
          .object({
            variant_id: uuidSchema.nullable(),
            product_title: requiredText(300),
            quantity: z.number().int().min(1).max(9999),
            /** Back on the shelf (false: damaged, thrown away). */
            restock: z.boolean().default(true),
          })
          .strict(),
      )
      .min(1)
      .max(500),
    refund: z
      .object({
        kind: z.enum(POS_TENDERS),
        amount_minor: money,
        reference: optionalText(120),
      })
      .strict(),
    reason: optionalText(500),
  })
  .strict()
  .refine((r) => Boolean(r.order_client_id) !== Boolean(r.order_id), {
    message: "Name the original sale once",
    path: ["order_id"],
  });
export type PosReturnInput = z.output<typeof posReturnSchema>;

/**
 * Something done at the till that a manager may want to see later (POS-2): a sale voided,
 * or an action a manager approved with their PIN.
 */
export const POS_AUDIT_ACTIONS = [
  "void_sale",
  "discount_approved",
  "return_approved",
  /** The cash drawer opened without a sale (POS-4). */
  "drawer_opened",
] as const;
export const posAuditSchema = z
  .object({
    client_id: uuidSchema,
    staff_id: uuidSchema,
    action: z.enum(POS_AUDIT_ACTIONS),
    /** The manager who typed their PIN, for approvals. */
    approved_by: uuidSchema.optional(),
    reason: optionalText(500),
    /** e.g. the sale's total, the discount given, the receipt. */
    amount_minor: money.optional(),
    receipt_number: optionalText(40),
    items: z.number().int().min(0).max(100_000).optional(),
    occurred_at: deviceTime,
  })
  .strict();
export type PosAuditInput = z.output<typeof posAuditSchema>;
export type PosAuditRequest = z.input<typeof posAuditSchema>;

/** Email or text a sale's receipt (sent once the sale is on the server). */
export const posReceiptSendSchema = z
  .object({
    client_id: uuidSchema,
    /** The sale: the register's id for it. */
    order_client_id: uuidSchema,
    channel: z.enum(["email", "sms"]),
    to: z.string().trim().min(3).max(254),
    /** The receipt link (made on the register, which knows its key). */
    link: z.string().url().max(500).optional(),
  })
  .strict()
  .superRefine((r, ctx) => {
    const ok =
      r.channel === "email"
        ? z.string().email().safeParse(r.to).success
        : /^\+?[\d\s()-]{7,}$/.test(r.to);
    if (!ok)
      ctx.addIssue({
        code: "custom",
        path: ["to"],
        message: r.channel === "email" ? "Enter an email address" : "Enter a phone number",
      });
  });
export type PosReceiptSendInput = z.output<typeof posReceiptSendSchema>;

export const posOrderLookupSchema = z.object({
  /** A receipt number ("C1-1-000042") or an order number ("1042" or "#1042"). */
  receipt: z.string().trim().min(1).max(40),
});
export type PosOrderLookupQuery = z.output<typeof posOrderLookupSchema>;

/**
 * A stock count at the shop (POS-3): what staff counted on the shelf. The server sets the
 * shop's stock to it, minus anything sold or received there after the count.
 */
export const posStockCountSchema = z
  .object({
    client_id: uuidSchema,
    staff_id: uuidSchema,
    counted_at: deviceTime,
    lines: z
      .array(
        z
          .object({
            variant_id: uuidSchema,
            counted: z.number().int().min(0).max(1_000_000),
          })
          .strict(),
      )
      .min(1)
      .max(500)
      .refine((l) => new Set(l.map((x) => x.variant_id)).size === l.length, "Each item once"),
    note: optionalText(500),
  })
  .strict();
export type PosStockCountInput = z.output<typeof posStockCountSchema>;

export const posSyncEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("shift_open"), data: posShiftOpenSchema }).strict(),
  z.object({ type: z.literal("sale"), data: posSaleSchema }).strict(),
  z.object({ type: z.literal("cash_movement"), data: posCashMovementSchema }).strict(),
  z.object({ type: z.literal("shift_close"), data: posShiftCloseSchema }).strict(),
  z.object({ type: z.literal("return"), data: posReturnSchema }).strict(),
  z.object({ type: z.literal("audit"), data: posAuditSchema }).strict(),
  z.object({ type: z.literal("receipt_send"), data: posReceiptSendSchema }).strict(),
  z.object({ type: z.literal("stock_count"), data: posStockCountSchema }).strict(),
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

// ───────────── Receipts by SMS (POS-2) ─────────────

export const SMS_PROVIDERS = ["twilio", "log"] as const;

export const smsSettingsSchema = z
  .object({
    provider: z.enum(SMS_PROVIDERS),
    /** The number or sender ID customers see. */
    sender: requiredText(40),
    enabled: z.boolean().default(true),
    /** Twilio: Account SID and Auth Token. Leave out to keep the saved ones. */
    account_sid: optionalText(64),
    auth_token: optionalText(128),
  })
  .strict();
export type SmsSettingsInput = z.output<typeof smsSettingsSchema>;
export type SmsSettingsRequest = z.input<typeof smsSettingsSchema>;

// ───────────── Reports (POS-3) ─────────────

const reportDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");

export const POS_REPORT_GROUPS = [
  "day",
  "location",
  "register",
  "staff",
  "tender",
  "product",
] as const;

/** Dates are the store's own calendar days (its time zone), both ends included. */
export const posReportQuerySchema = z
  .object({
    from: reportDate,
    to: reportDate,
    location_id: uuidSchema.optional(),
    register_id: uuidSchema.optional(),
    staff_id: uuidSchema.optional(),
    group: z.enum(POS_REPORT_GROUPS).default("day"),
    /** Only with group=day: one row per day and shop, register or cashier. */
    split: z.enum(["location", "register", "staff"]).optional(),
  })
  .superRefine((q, ctx) => {
    if (q.from > q.to)
      ctx.addIssue({ code: "custom", path: ["to"], message: "Ends before it starts" });
    const days = (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000;
    if (days > 366)
      ctx.addIssue({ code: "custom", path: ["to"], message: "At most a year at a time" });
    if (q.split && q.group !== "day")
      ctx.addIssue({ code: "custom", path: ["split"], message: "Only for daily reports" });
  });
export type PosReportQuery = z.output<typeof posReportQuerySchema>;

export const posReorderQuerySchema = z.object({ location_id: uuidSchema });
export type PosReorderQuery = z.output<typeof posReorderQuerySchema>;

// ───────────── POS-4: pay by phone ─────────────

export const posPayIntentCreateSchema = z
  .object({
    /** The sale on the register (its client id). */
    sale_client_id: uuidSchema,
    provider: z.enum(["jazzcash", "easypaisa"]),
    amount_minor: money.refine((v) => v > 0, "Must be more than zero"),
  })
  .strict();
export type PosPayIntentCreate = z.output<typeof posPayIntentCreateSchema>;
