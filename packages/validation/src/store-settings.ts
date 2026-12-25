import { z } from "zod";
import { emailSchema, isCountryCode, PHONE_RE } from "@cartforge/checkout-engine";

/** Optional text: missing, null or blank → null. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));
const country = z.string().trim().toUpperCase().refine(isCountryCode, "Choose a country");
/** Letters, digits and # - _ / only (an order ID shows in emails and URLs). */
const affix = z
  .string()
  .max(20)
  .regex(/^[A-Za-z0-9#\-_/]*$/, "Use letters, numbers and # - _ / only");

export const storeAddressSchema = z
  .object({
    address1: z.string().trim().min(1, "Enter an address").max(200),
    address2: text(200),
    city: z.string().trim().min(1, "Enter a city").max(100),
    region: text(100),
    postal_code: text(20),
    country,
  })
  .strict();

const isTimeZone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

/** Settings → General. */
export const storeSettingsSchema = z
  .object({
    name: z.string().trim().min(1, "Enter a store name").max(120),
    contact_email: z
      .union([emailSchema, z.literal("")])
      .nullish()
      .transform((v) => (v ? v : null)),
    phone: z
      .string()
      .trim()
      .max(30)
      .refine((v) => v === "" || PHONE_RE.test(v), "Enter a valid phone number")
      .nullish()
      .transform((v) => (v ? v : null)),
    /** Digits with country code ("923001234567"); left unchanged when not sent. */
    whatsapp: z
      .string()
      .trim()
      .max(30)
      .refine((v) => v === "" || PHONE_RE.test(v), "Enter a valid WhatsApp number")
      .nullable()
      .optional()
      .transform((v) => (v === undefined ? undefined : v ? v.replace(/\D/g, "") || null : null)),
    legal_name: text(200),
    business_country: z
      .union([country, z.literal("")])
      .nullish()
      .transform((v) => (v ? v : null)),
    address: storeAddressSchema.nullable(),
    timezone: z.string().refine(isTimeZone, "Choose a time zone"),
    unit_system: z.enum(["metric", "imperial"]),
    weight_unit: z.enum(["kg", "g", "lb", "oz"]),
    order_prefix: affix,
    order_suffix: affix,
  })
  .strict();
export type StoreSettingsInput = z.output<typeof storeSettingsSchema>;

/** Settings → Coming soon. */
export const storeComingSoonSchema = z
  .object({
    enabled: z.boolean(),
    password: z
      .string()
      .trim()
      .max(100)
      .nullish()
      .refine((v) => !v || v.length >= 4, "Use at least 4 characters")
      .transform((v) => (v ? v : null)),
    launch_at: z
      .string()
      .datetime({ offset: true, message: "Choose a valid date and time" })
      .nullish()
      .transform((v) => (v ? v : null)),
  })
  .strict();
export type StoreComingSoonInput = z.output<typeof storeComingSoonSchema>;

/** Storefront: the coming-soon page's password form. */
export const storefrontAccessSchema = z
  .object({ password: z.string().min(1, "Enter the password").max(100) })
  .strict();

/** Storefront: "Notify me" email signup (coming-soon page). */
/** Where a storefront signup came from; it becomes the customer's tag. */
export const SUBSCRIBE_SOURCES = ["coming-soon", "popup"] as const;
export const storefrontSubscribeSchema = z
  .object({ email: emailSchema, source: z.enum(SUBSCRIBE_SOURCES).default("coming-soon") })
  .strict();
