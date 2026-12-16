import { z } from "zod";
import { REVIEW_EMAIL_KEYS, type AppKey, type ReviewEmailKey } from "@cartforge/types";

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

    // ── Branding (Settings → Branding). null = "Use theme": follow the live theme. ──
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

    // ── Getting started (Dashboard) ──
    /** Checklist items the merchant marked done or skipped (see REVIEWS_SETUP_STEPS). */
    setup_done: z.array(z.string().max(40)).max(20).default([]),
    setup_skipped: z.array(z.string().max(40)).max(20).default([]),
    /** The merchant closed the checklist. */
    setup_hidden: z.boolean().default(false),
  })
  .strict();

export type ReviewsSettings = z.infer<typeof reviewsSettingsSchema>;

/** Each app's settings schema. A new app adds its entry here. */
export const APP_SETTINGS_SCHEMAS = {
  reviews: reviewsSettingsSchema,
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
  const schema = APP_SETTINGS_SCHEMAS[key];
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
