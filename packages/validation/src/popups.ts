import { z } from "zod";
import {
  SIGNUP_ELEMENT_TYPES,
  SIGNUP_GOALS,
  SIGNUP_FORM_TYPES,
  SIGNUP_LAYOUTS,
  type SignupElement,
} from "@cartforge/types";
import { paginationQuerySchema } from "./common.js";

/** Text by language: "en" → "Get 10% off". At least one language, each up to `max`. */
const localized = (max: number) =>
  z
    .record(
      z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/, "Use a language code like en"),
      z.string().max(max),
    )
    .refine((t) => Object.keys(t).length <= 20, "At most 20 languages");

export const signupElementSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9_-]{1,24}$/i),
    type: z.enum(SIGNUP_ELEMENT_TYPES),
    text: localized(400).optional(),
    required: z.boolean().optional(),
    media_id: z.uuid().nullable().optional(),
    size: z.number().int().min(4).max(120).optional(),
  })
  .strict();

const elementsSchema = z
  .array(signupElementSchema)
  .max(30)
  .refine((els) => new Set(els.map((e) => e.id)).size === els.length, "Element ids repeat");

/** The signup step must ask for an email (and only once) and have a button. */
const signupElementsSchema = elementsSchema.superRefine((els: SignupElement[], ctx) => {
  const count = (t: string) => els.filter((e) => e.type === t).length;
  if (count("email") !== 1)
    ctx.addIssue({ code: "custom", message: "The form needs exactly one email field" });
  if (count("button") < 1) ctx.addIssue({ code: "custom", message: "The form needs a button" });
  for (const t of ["first_name", "phone", "birthday", "consent"])
    if (count(t) > 1) ctx.addIssue({ code: "custom", message: `Only one ${t} element` });
});

export const signupOfferSchema = z
  .object({
    type: z.enum(["none", "percent", "fixed", "free_shipping"]),
    value: z.number().int().min(0).max(100_000_000).default(0),
    codes: z.enum(["unique", "shared"]).default("unique"),
    shared_code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{3,40}$/, "Use 3–40 letters, numbers, - or _")
      .nullable()
      .default(null),
    expires_days: z.number().int().min(1).max(365).nullable().default(14),
    min_subtotal_minor: z.number().int().min(1).max(100_000_000).nullable().default(null),
    /** When the offer ends for everyone: the countdown counts to it and the form stops. */
    ends_at: z.string().datetime({ offset: true }).nullable().default(null),
  })
  .strict()
  .superRefine((o, ctx) => {
    if (o.type === "percent" && (o.value < 1 || o.value > 90))
      ctx.addIssue({ code: "custom", path: ["value"], message: "Between 1% and 90%" });
    if (o.type === "fixed" && o.value < 1)
      ctx.addIssue({ code: "custom", path: ["value"], message: "Enter an amount" });
    if (o.type !== "none" && o.codes === "shared" && !o.shared_code)
      ctx.addIssue({ code: "custom", path: ["shared_code"], message: "Enter the code" });
  });

export const signupTriggerSchema = z
  .object({
    delay_seconds: z.number().int().min(0).max(600).nullable().default(8),
    scroll_percent: z.number().int().min(5).max(100).nullable().default(null),
    exit_intent: z.boolean().default(false),
    page_views: z.number().int().min(1).max(20).nullable().default(null),
  })
  .strict();

export const signupTargetSchema = z
  .object({
    visitors: z.enum(["all", "new", "returning", "not_subscribed"]).default("not_subscribed"),
    pages: z.enum(["all", "home", "products", "collections", "urls"]).default("all"),
    urls: z
      .array(
        z
          .string()
          .trim()
          .regex(/^\/[^\s]{0,300}$/, "A path starting with /"),
      )
      .max(50)
      .default([]),
    market_ids: z.array(z.uuid()).max(50).default([]),
    devices: z
      .array(z.enum(["desktop", "mobile"]))
      .min(1, "Pick at least one device")
      .max(2)
      .default(["desktop", "mobile"]),
  })
  .strict();

export const signupDesignSchema = z
  .object({
    layout: z.enum(SIGNUP_LAYOUTS),
    scheme: z.string().trim().max(40).nullable().default(null),
    media_id: z.uuid().nullable().default(null),
    mobile: z.enum(["sheet", "centred"]).default("sheet"),
  })
  .strict();

export const signupTeaserSchema = z
  .object({ enabled: z.boolean().default(true), text: localized(40).default({}) })
  .strict();

/** New form: a goal, then a template or Start from scratch (layout "blank"). */
export const signupFormCreateSchema = z
  .object({
    layout: z.enum(SIGNUP_LAYOUTS),
    /** What it is for; any layout works with any goal. */
    goal: z.enum(SIGNUP_GOALS).default("discount"),
    /** Defaults to the template's (popup, slide-in, bar or footer). */
    type: z.enum(SIGNUP_FORM_TYPES).optional(),
    name: z.string().trim().min(1).max(120).optional(),
  })
  .strict();
export type SignupFormCreateInput = z.infer<typeof signupFormCreateSchema>;

/** Change a form (the designer saves the parts that changed). */
export const signupFormUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(120).optional(),
    type: z.enum(SIGNUP_FORM_TYPES).optional(),
    design: signupDesignSchema.optional(),
    elements: signupElementsSchema.optional(),
    success: elementsSchema.optional(),
    teaser: signupTeaserSchema.optional(),
    offer: signupOfferSchema.optional(),
    trigger: signupTriggerSchema.optional(),
    target: signupTargetSchema.optional(),
    wait_days: z.number().int().min(0).max(365).optional(),
  })
  .strict();
export type SignupFormUpdateInput = z.infer<typeof signupFormUpdateSchema>;

export const signupFormStatusSchema = z.object({ status: z.enum(["on", "off"]) }).strict();
export type SignupFormStatusInput = z.infer<typeof signupFormStatusSchema>;

export const signupFormListQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum(["all", "on", "off", "draft"]).default("all"),
    q: z.string().trim().max(120).optional(),
  })
  .strict();
export type SignupFormListQuery = z.infer<typeof signupFormListQuerySchema>;

const dayString = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const signupSubscriberListQuerySchema = paginationQuerySchema
  .extend({
    /** Name or email. */
    q: z.string().trim().max(200).optional(),
    form_id: z.uuid().optional(),
    /** Signed up on or after / before the end of this day (YYYY-MM-DD, UTC). */
    from: dayString.optional(),
    to: dayString.optional(),
  })
  .strict();
export type SignupSubscriberListQuery = z.infer<typeof signupSubscriberListQuerySchema>;

/** Dashboard period; defaults to the last 30 days, today included. At most a year. */
export const popupsDashboardQuerySchema = z
  .object({ from: dayString.optional(), to: dayString.optional() })
  .strict()
  .transform((q, ctx) => {
    const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    const to = new Date((q.to ? Date.parse(`${q.to}T00:00:00Z`) : today.getTime()) + 86_400_000);
    const from = q.from
      ? new Date(`${q.from}T00:00:00Z`)
      : new Date(to.getTime() - 30 * 86_400_000);
    if (from >= to) ctx.addIssue({ code: "custom", path: ["from"], message: "Start after end" });
    else if (to.getTime() - from.getTime() > 366 * 86_400_000)
      ctx.addIssue({ code: "custom", path: ["from"], message: "At most a year at a time" });
    return { from, to };
  });
export type PopupsDashboardQuery = z.infer<typeof popupsDashboardQuerySchema>;

export const signupTemplatesQuerySchema = z
  .object({ goal: z.enum(SIGNUP_GOALS).default("discount") })
  .strict();
export type SignupTemplatesQuery = z.infer<typeof signupTemplatesQuerySchema>;

/** A shopper signing up on the storefront. `website` is a hidden field only bots fill. */
export const storefrontSignupSchema = z
  .object({
    email: z.string().trim().toLowerCase().email("Enter a valid email address").max(254),
    first_name: z.string().trim().max(100).optional(),
    phone: z
      .string()
      .trim()
      .regex(/^\+?[0-9 ()-]{6,30}$/, "Enter a valid phone number")
      .optional()
      .or(z.literal("")),
    birthday: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
      .optional()
      .or(z.literal("")),
    consent: z.boolean().default(false),
    website: z.string().max(200).default(""),
    elapsed_ms: z.number().int().min(0).optional(),
    /** The page they signed up on, for the merchant's reports. */
    page: z.string().max(500).optional(),
  })
  .strict();
export type StorefrontSignupInput = z.infer<typeof storefrontSignupSchema>;

export const storefrontSignupConfirmSchema = z
  .object({ token: z.string().min(10).max(100) })
  .strict();
export type StorefrontSignupConfirmInput = z.infer<typeof storefrontSignupConfirmSchema>;

/** A form was seen or closed (counted once per shopper per day). */
export const storefrontSignupEventSchema = z.object({ event: z.enum(["view", "close"]) }).strict();
export type StorefrontSignupEventInput = z.infer<typeof storefrontSignupEventSchema>;
