import { z } from "zod";
import {
  REVIEW_DATE_FORMATS,
  REVIEW_EMAIL_KEYS,
  REVIEW_NAME_FORMATS,
  REVIEW_STAR_ICONS,
  WISHLIST_EMAIL_KINDS,
  type AppKey,
  type ReviewEmailKey,
  type WishlistEmailKind,
} from "@cartforge/types";

/** One email's changes from its default words (docs/APPS.md §6.2). Missing = the default. */
export const reviewEmailOverrideSchema = z
  .object({
    subject: z.string().trim().min(1).max(150).optional(),
    heading: z.string().trim().min(1).max(120).optional(),
    body: z.string().trim().min(1).max(2000).optional(),
    button: z.string().trim().min(1).max(40).optional(),
    /** Optional blocks turned off (false) or on (true). */
    blocks: z.record(z.string().max(30), z.boolean()).optional(),
  })
  .strict();
export type ReviewEmailOverride = z.infer<typeof reviewEmailOverrideSchema>;

const reviewEmailsSchema = z
  .object(
    Object.fromEntries(REVIEW_EMAIL_KEYS.map((k) => [k, reviewEmailOverrideSchema.optional()])) as {
      [K in ReviewEmailKey]: z.ZodOptional<typeof reviewEmailOverrideSchema>;
    },
  )
  .strict();

/** One Wishlist email's changes from its default words. Missing = the default. */
export const wishlistEmailOverrideSchema = z
  .object({
    subject: z.string().trim().min(1).max(150).optional(),
    heading: z.string().trim().min(1).max(120).optional(),
    body: z.string().trim().min(1).max(2000).optional(),
    button: z.string().trim().min(1).max(40).optional(),
  })
  .strict();
export type WishlistEmailOverride = z.infer<typeof wishlistEmailOverrideSchema>;

const wishlistEmailsSchema = z
  .object(
    Object.fromEntries(
      WISHLIST_EMAIL_KINDS.map((k) => [k, wishlistEmailOverrideSchema.optional()]),
    ) as {
      [K in WishlistEmailKind]: z.ZodOptional<typeof wishlistEmailOverrideSchema>;
    },
  )
  .strict();

/** Apps → Wishlist → Emails: preview or test-send unsaved words of one email. */
export const wishlistEmailDraftSchema = wishlistEmailOverrideSchema
  .extend({ kind: z.enum(WISHLIST_EMAIL_KINDS) })
  .strict();
export type WishlistEmailDraft = z.infer<typeof wishlistEmailDraftSchema>;

/**
 * Reviews app settings (docs/APPS.md §3.1). Every field has a default, so `parse({})`
 * gives the settings of a fresh install, and settings saved by an older version
 * pick up new fields with their defaults.
 */
export const reviewsSettingsSchema = z
  .object({
    /** Days after the shipment is marked delivered before the review request is sent. */
    request_delay_days: z.number().int().min(1).max(60).default(5),
    /**
     * Stores that never mark deliveries: days after shipping instead. Used when the
     * order's shipment has no delivery date.
     */
    request_after_shipped_days: z.number().int().min(1).max(60).default(7),
    /** One reminder if nothing was written. */
    reminder_enabled: z.boolean().default(true),
    reminder_delay_days: z.number().int().min(1).max(30).default(5),
    /** Publish automatically from this many stars up; 0 = every review waits for approval. */
    auto_publish_min_rating: z.number().int().min(0).max(5).default(4),
    /** Who can write a review from the product page (email requests always work). */
    storefront_form: z.enum(["off", "customers", "anyone"]).default("off"),
    /** Who can ask a question from the product page; questions show once answered. */
    questions_form: z.enum(["off", "customers", "anyone"]).default("anyone"),
    /** An email to the store for each new review (Settings → Notifications). */
    new_review_digest: z.boolean().default(true),
    /** An email to the store for each question a shopper asks. */
    new_question_alert: z.boolean().default(true),
    /** A summary email to the store every Monday. */
    weekly_summary: z.boolean().default(true),
    /** Who gets the store's emails; empty = the store's contact email. */
    notify_emails: z.array(z.string().trim().toLowerCase().email().max(254)).max(5).default([]),
    /** The week (YYYY-MM-DD, its Monday) of the last weekly summary; set by the API. */
    weekly_summary_week: z.string().max(10).nullable().default(null),
    /** Changed words and blocks of each email (Settings → Emails). */
    emails: reviewEmailsSchema.default({}),
    /**
     * Thank-you discount: a one-use code emailed after a review with photos is published.
     * Never depends on the rating.
     */
    thank_you_enabled: z.boolean().default(false),
    /** A percentage or a fixed amount off the next order. */
    thank_you_type: z.enum(["percent", "fixed"]).default("percent"),
    /** Percent off the next order. */
    thank_you_percent: z.number().int().min(1).max(90).default(10),
    /** Fixed amount off, in the store currency's minor units. */
    thank_you_fixed_minor: z.number().int().min(1).max(100_000_000).default(1000),
    /** Days the code works. */
    thank_you_valid_days: z.number().int().min(1).max(365).default(30),
    /** Only reviews from real orders earn a code (reviews from the product-page form don't). */
    thank_you_verified_only: z.boolean().default(true),

    // ── Collecting → More options ──
    /** The store's own words that hold a review for approval (whole words, any case). */
    blocked_words: z.array(z.string().trim().min(1).max(40)).max(100).default([]),
    /** When the store asked its past customers for reviews (once only); set by the API. */
    past_orders_asked_at: z.string().max(40).nullable().default(null),
    /** Products that never get an automatic review request (More options). */
    request_excluded_product_ids: z.array(z.string().uuid()).max(200).default([]),

    // ── Google Shopping (Settings → Collecting). Off until the merchant turns it on. ──
    google_feed_enabled: z.boolean().default(false),
    /** What identifies each product in the feed, matching the merchant's product feed. */
    google_feed_id_source: z.enum(["sku", "barcode", "id", "none"]).default("sku"),
    /** Put before SKUs and product IDs, e.g. a country code like "US_". */
    google_feed_id_prefix: z
      .string()
      .trim()
      .max(40)
      .regex(/^[A-Za-z0-9_.:-]*$/, "Use letters, numbers, _ - . or : only")
      .default(""),

    // ── Look (Settings → Look). null = "Use theme": follow the live theme. ──
    /** Stars in every review widget; null = the theme's accent colour. */
    star_color: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .nullable()
      .default(null),
    /** Buttons in review emails; null = the theme's accent colour. */
    brand_color: z
      .string()
      .regex(/^#[0-9a-f]{6}$/i)
      .nullable()
      .default(null),
    /** Font of review widgets: one of the live theme's two fonts (no extra downloads). */
    widget_font: z.enum(["body", "heading"]).default("body"),
    /** The rating icon in every widget. */
    star_icon: z.enum(REVIEW_STAR_ICONS).default("star"),
    /** Reviewers' names on the storefront: "Maya Lopez", "Maya L." or "M. L.". */
    name_format: z.enum(REVIEW_NAME_FORMATS).default("full"),
    /** Review dates: "12 Mar 2026" or "3 days ago". */
    date_format: z.enum(REVIEW_DATE_FORMATS).default("date"),

    // ── Getting started (Dashboard) ──
    /** Checklist items the merchant marked done or skipped (see REVIEWS_SETUP_STEPS). */
    setup_done: z.array(z.string().max(40)).max(20).default([]),
    setup_skipped: z.array(z.string().max(40)).max(20).default([]),
    /** The merchant closed the checklist. */
    setup_hidden: z.boolean().default(false),
  })
  .strict();

export type ReviewsSettings = z.infer<typeof reviewsSettingsSchema>;

/** Popups app settings (docs/APPS.md §7.5): the Settings tab. Design always follows the theme. */
export const popupsSettingsSchema = z
  .object({
    /** Email sent right after signup (or after confirming), with the code. */
    welcome_email: z.boolean().default(true),
    /** Shoppers confirm their email first: in markets that need it, everywhere, or nowhere. */
    double_opt_in: z.enum(["required_markets", "always", "never"]).default("required_markets"),
    /** Words under the button; {store} becomes the store's name. */
    consent_text: z
      .string()
      .trim()
      .min(1)
      .max(400)
      .default(
        "By subscribing you agree to get marketing emails from {store}. Unsubscribe any time.",
      ),
    /** Signed-in customers who already get marketing emails never see a form. */
    hide_from_subscribed: z.boolean().default(true),
    /** Default wait after a close for new forms (each form can change it). */
    default_wait_days: z.number().int().min(0).max(365).default(7),
    /** A daily email to staff with the day's new subscribers. */
    new_subscriber_digest: z.boolean().default(false),

    // ── Getting started (Dashboard) ──
    setup_done: z.array(z.string().max(40)).max(20).default([]),
    setup_skipped: z.array(z.string().max(40)).max(20).default([]),
    setup_hidden: z.boolean().default(false),
  })
  .strict();

export type PopupsSettings = z.infer<typeof popupsSettingsSchema>;

/** Wishlist and Back in stock settings (docs/APPS.md §8.5). The look always follows the theme. */
export const wishlistSettingsSchema = z
  .object({
    // ── Heart ──
    card_heart: z.boolean().default(true),
    card_corner: z
      .enum(["top_right", "top_left", "bottom_right", "bottom_left"])
      .default("top_right"),
    product_heart: z.boolean().default(true),
    header_heart: z.boolean().default(true),
    icon: z.enum(["heart", "bookmark", "star"]).default("heart"),
    // ── Wishlist ──
    /** Guests save to their browser; the list joins their account when they sign in. */
    guests: z.boolean().default(true),
    share: z.boolean().default(true),
    /** "128 people saved this": a number only, never who. */
    show_count: z.boolean().default(false),
    // ── Notify me ──
    one_tap_notify: z.boolean().default(true),
    notify_consent: z.boolean().default(true),
    notify_add_to_wishlist: z.boolean().default(true),
    // ── Emails ──
    back_in_stock_email: z.boolean().default(true),
    price_drop_email: z.boolean().default(true),
    low_stock_email: z.boolean().default(false),
    reminder_email: z.boolean().default(false),
    /** Price drop against the price when saved, in percent. */
    price_drop_percent: z.number().int().min(1).max(90).default(10),
    /** Units left for the low-stock email. */
    low_stock_at: z.number().int().min(1).max(50).default(3),
    reminder_days: z.number().int().min(1).max(60).default(7),
    /** When stock is short, waiting shoppers emailed per unit in stock, first asked first. */
    batch_per_unit: z.number().int().min(1).max(1000).default(50),
    /** The merchant's words for each email; only what differs from the default is kept. */
    emails: wishlistEmailsSchema.default({}),

    // ── Getting started (Dashboard) ──
    setup_done: z.array(z.string().max(40)).max(20).default([]),
    setup_skipped: z.array(z.string().max(40)).max(20).default([]),
    setup_hidden: z.boolean().default(false),
  })
  .strict();

export type WishlistSettings = z.infer<typeof wishlistSettingsSchema>;

/** Each app's settings schema. A new app adds its entry here. */
export const APP_SETTINGS_SCHEMAS = {
  reviews: reviewsSettingsSchema,
  popups: popupsSettingsSchema,
  wishlist: wishlistSettingsSchema,
} as const satisfies Record<AppKey, z.ZodTypeAny>;

/**
 * PATCH body: any subset of the app's settings. Defaults are stripped (Zod's
 * `.partial()` would still fill them in, so saving one field would reset the others).
 */
export function appSettingsPatchSchema(key: AppKey) {
  const shape = APP_SETTINGS_SCHEMAS[key].shape as Record<string, z.ZodTypeAny>;
  const fields = Object.fromEntries(
    Object.entries(shape).map(([name, field]) => [
      name,
      (field instanceof z.ZodDefault ? (field.unwrap() as z.ZodTypeAny) : field).optional(),
    ]),
  );
  return z.object(fields).strict();
}

/** Stored settings with defaults filled in. Unknown or invalid stored values fall back to defaults. */
export function readAppSettings(key: AppKey, stored: unknown): Record<string, unknown> {
  const schema = APP_SETTINGS_SCHEMAS[key] as unknown as z.ZodObject<z.ZodRawShape>;
  const base = stored && typeof stored === "object" ? (stored as Record<string, unknown>) : {};
  const defaults = schema.parse({}) as Record<string, unknown>;
  const out: Record<string, unknown> = { ...defaults };
  for (const [field, value] of Object.entries(base)) {
    if (!(field in defaults)) continue;
    const one = schema.pick({ [field]: true } as never).safeParse({ [field]: value });
    if (one.success) out[field] = (one.data as Record<string, unknown>)[field];
  }
  return out;
}
