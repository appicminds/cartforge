import { describe, expect, it } from "vitest";
import { appSettingsPatchSchema, readAppSettings, reviewsSettingsSchema } from "./apps.js";

describe("app settings", () => {
  it("gives the defaults agreed for a fresh Reviews install", () => {
    expect(reviewsSettingsSchema.parse({})).toEqual({
      request_delay_days: 5,
      request_after_shipped_days: 7,
      reminder_enabled: true,
      reminder_delay_days: 5,
      auto_publish_min_rating: 4,
      storefront_form: "off",
      questions_form: "anyone",
      new_review_digest: true,
      new_question_alert: true,
      weekly_summary: true,
      notify_emails: [],
      weekly_summary_week: null,
      emails: {},
      thank_you_enabled: false,
      thank_you_type: "percent",
      thank_you_percent: 10,
      thank_you_fixed_minor: 1000,
      thank_you_valid_days: 30,
      thank_you_verified_only: true,
      blocked_words: [],
      past_orders_asked_at: null,
      request_excluded_product_ids: [],
      google_feed_enabled: false,
      google_feed_id_source: "sku",
      google_feed_id_prefix: "",
      star_color: null,
      brand_color: null,
      widget_font: "body",
      star_icon: "star",
      name_format: "full",
      date_format: "date",
      setup_done: [],
      setup_skipped: [],
      setup_hidden: false,
    });
  });

  it("keeps valid stored values and drops unknown or broken ones", () => {
    const s = readAppSettings("reviews", {
      auto_publish_min_rating: 0,
      storefront_form: "nonsense",
      old_field: true,
    });
    expect(s.auto_publish_min_rating).toBe(0);
    expect(s.storefront_form).toBe("off");
    expect(s).not.toHaveProperty("old_field");
    expect(readAppSettings("reviews", null)).toEqual(reviewsSettingsSchema.parse({}));
  });

  it("accepts a partial change and rejects unknown fields and out-of-range values", () => {
    const patch = appSettingsPatchSchema("reviews");
    expect(patch.parse({ reminder_enabled: false })).toEqual({ reminder_enabled: false });
    expect(patch.safeParse({ colour: "red" }).success).toBe(false);
    expect(patch.safeParse({ auto_publish_min_rating: 6 }).success).toBe(false);
  });
});
