/**
 * Popups app (docs/APPS.md §7): signup forms that turn visitors into subscribers.
 *
 * Everything a shopper sees takes the store's published theme (fonts, colours, button
 * shape, corners, heading case). A form only picks a layout, one of the theme's colour
 * schemes and an image; it never carries colours or fonts of its own.
 */

/** How the form appears on the storefront. */
export const SIGNUP_FORM_TYPES = ["popup", "slide_in", "bar", "embedded"] as const;
export type SignupFormType = (typeof SIGNUP_FORM_TYPES)[number];

export const SIGNUP_FORM_TYPE_LABELS: Record<SignupFormType, string> = {
  popup: "Popup",
  slide_in: "Slide-in",
  bar: "Bar",
  embedded: "Footer form",
};

export const SIGNUP_FORM_STATUSES = ["draft", "on", "off"] as const;
export type SignupFormStatus = (typeof SIGNUP_FORM_STATUSES)[number];

/**
 * Layouts. The first four are the ready-made templates; "blank" is Start from scratch:
 * an empty card the merchant fills with elements.
 */
export const SIGNUP_LAYOUTS = [
  "classic_split",
  "offset_frame",
  "product_breakout",
  "colour_panel",
  "slide_in_card",
  "top_bar",
  "footer_form",
  "exit_countdown",
  "blank",
] as const;
export type SignupLayout = (typeof SIGNUP_LAYOUTS)[number];

/** What a form can hold, top to bottom. Text elements take the theme's fonts. */
export const SIGNUP_ELEMENT_TYPES = [
  "eyebrow",
  "heading",
  "text",
  "image",
  "email",
  "first_name",
  "phone",
  "birthday",
  "consent",
  "button",
  "decline",
  "divider",
  "spacer",
  "countdown",
] as const;
export type SignupElementType = (typeof SIGNUP_ELEMENT_TYPES)[number];

/** Field elements: what the signup asks for. Email is always there. */
export const SIGNUP_FIELD_ELEMENTS = ["email", "first_name", "phone", "birthday"] as const;

/** Text by language code ("en", "ur"…). The store's default language is always set. */
export type LocalizedText = Record<string, string>;

export interface SignupElement {
  /** Stable within the form, for reordering in the designer. */
  id: string;
  type: SignupElementType;
  /** Heading, text, button words, field placeholder, consent text… */
  text?: LocalizedText;
  /** Fields: must the shopper fill it in (email always is). */
  required?: boolean;
  /** image: a media asset of the store, or none to use the layout's product photo. */
  media_id?: string | null;
  /** spacer: height in pixels. */
  size?: number;
}

export type SignupOfferType = "none" | "percent" | "fixed" | "free_shipping";

export interface SignupOffer {
  type: SignupOfferType;
  /** percent: 1–90; fixed: minor units of the store currency. */
  value: number;
  /** One code per subscriber (default), or one code everyone shares. */
  codes: "unique" | "shared";
  /** codes = shared: the code itself. */
  shared_code: string | null;
  /** Days a code works after it is given; null = no end. */
  expires_days: number | null;
  min_subtotal_minor: number | null;
  /**
   * When the offer ends for everyone (ISO time); null = it doesn't. A countdown element
   * counts to it in days, hours, minutes and seconds, and the form stops showing after it.
   */
  ends_at: string | null;
}

export interface SignupTrigger {
  /** Show after this many seconds on a page; null = not by time. */
  delay_seconds: number | null;
  /** Show after scrolling this far down a page (percent); null = not by scroll. */
  scroll_percent: number | null;
  /** Show when the visitor is about to leave. */
  exit_intent: boolean;
  /** Show after this many pages in the visit; null = not by page views. */
  page_views: number | null;
}

export interface SignupTarget {
  visitors: "all" | "new" | "returning" | "not_subscribed";
  pages: "all" | "home" | "products" | "collections" | "urls";
  /** pages = urls: paths such as "/pages/about". */
  urls: string[];
  /** Empty = every market. */
  market_ids: string[];
  devices: ("desktop" | "mobile")[];
}

export interface SignupDesign {
  layout: SignupLayout;
  /** One of the published theme's colour schemes; null = the theme's default scheme. */
  scheme: string | null;
  /** The photo of the image layouts; null = the store's first product photo. */
  media_id: string | null;
  /** On phones: a bottom sheet (default) or a centred card. */
  mobile: "sheet" | "centred";
}

export interface SignupTeaser {
  /** A small tab that stays on screen after a close and opens the form again. */
  enabled: boolean;
  text: LocalizedText;
}

/** One form as the admin sees it. */
export interface SignupFormView {
  id: string;
  name: string;
  type: SignupFormType;
  status: SignupFormStatus;
  design: SignupDesign;
  /** The signup step, top to bottom. */
  elements: SignupElement[];
  /** The step after signup (code, copy button, continue). */
  success: SignupElement[];
  teaser: SignupTeaser;
  offer: SignupOffer;
  trigger: SignupTrigger;
  target: SignupTarget;
  /** Days to wait after a close before showing the form again. */
  wait_days: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
  /**
   * Image addresses for the designer's preview: by media id, plus "default" (the store's
   * first product photo, used when an image layout has no photo chosen).
   */
  images: Record<string, string>;
}

/** A row of the Forms tab: the form and its results in the last 30 days. */
export interface SignupFormListItem {
  id: string;
  name: string;
  type: SignupFormType;
  status: SignupFormStatus;
  layout: SignupLayout;
  offer: SignupOffer;
  views: number;
  signups: number;
  /** signups / views, 0–1; null when it had no views. */
  signup_rate: number | null;
  updated_at: string;
}

/** A row of the Subscribers tab. */
export interface SignupSubscriberView {
  id: string;
  customer_id: string | null;
  email: string;
  name: string | null;
  form_id: string | null;
  form_name: string | null;
  /** Still opted in to marketing (the customer's own setting). */
  accepts_marketing: boolean;
  /** Double opt-in: when they confirmed their email; null = not confirmed (or not asked). */
  confirmed_at: string | null;
  code: string | null;
  /** The order that used the code; null when it wasn't used. */
  code_order_id: string | null;
  created_at: string;
}

// ───────────── Plans: forms turned on at once (docs/APPS.md §7.4) ─────────────

/**
 * How many forms a store can have turned on at once, by its ShopsYard plan
 * (`stores.plan`). Making and keeping forms is unlimited on every plan.
 */
export const SIGNUP_FORMS_ON_LIMIT: Readonly<Record<string, number>> = {
  trial: 1,
  starter: 5,
  growth: 10,
  scale: 20,
};
export const SIGNUP_FORMS_ON_LIMIT_DEFAULT = 5;

export function signupFormsOnLimit(plan: string | null | undefined): number {
  return (plan && SIGNUP_FORMS_ON_LIMIT[plan]) || SIGNUP_FORMS_ON_LIMIT_DEFAULT;
}

// ───────────── Storefront ─────────────

/**
 * A form as the storefront gets it: what to draw and when to show it. Never the
 * shared code (shoppers get it only after signing up) or anything about subscribers.
 */
export interface StorefrontSignupForm {
  id: string;
  type: SignupFormType;
  design: Omit<SignupDesign, "media_id"> & { image_url: string | null };
  /** Image elements carry image_url in place of media_id. */
  elements: (Omit<SignupElement, "media_id"> & { image_url?: string | null })[];
  success: (Omit<SignupElement, "media_id"> & { image_url?: string | null })[];
  teaser: SignupTeaser;
  offer: Pick<SignupOffer, "type" | "value" | "min_subtotal_minor">;
  trigger: SignupTrigger;
  target: Omit<SignupTarget, "market_ids">;
  /** Days to wait before showing it again to someone who closed it. */
  wait_days: number;
  /** When the offer ends, for a countdown; null when it doesn't. */
  ends_at: string | null;
}

export interface StorefrontSignupForms {
  forms: StorefrontSignupForm[];
  /** The store's consent words, with {store} filled in. */
  consent_text: string;
  /** Hide forms from this shopper: signed in and already subscribed. */
  subscribed: boolean;
}

/**
 * subscribed: on the list (code given when the form has an offer);
 * confirm_email: double opt-in, a confirm link was emailed and the code follows;
 * already: this email is already on the list (no second code).
 */
export type StorefrontSignupStatus = "subscribed" | "confirm_email" | "already";

export interface StorefrontSignupResult {
  status: StorefrontSignupStatus;
  code: string | null;
  /** When the code stops working; null when it doesn't. */
  code_ends_at: string | null;
}

export const POPUPS_ERROR_CODES = {
  /** Turning a form on would go over the plan's forms-on limit. */
  FORMS_ON_LIMIT: "FORMS_ON_LIMIT",
} as const;

// ───────────── Dashboard ─────────────

export const POPUPS_SETUP_STEPS = [
  { key: "template", label: "Pick a template for your first form", optional: false },
  { key: "offer", label: "Set your welcome offer", optional: false },
  { key: "turn_on", label: "Turn on your first form", optional: false },
  { key: "footer", label: "Add the signup form to your footer", optional: true },
  { key: "welcome_email", label: "Send a welcome email with the code", optional: true },
] as const;
export type PopupsSetupStepKey = (typeof POPUPS_SETUP_STEPS)[number]["key"];

export interface PopupsSetupStep {
  key: PopupsSetupStepKey;
  label: string;
  optional: boolean;
  state: "todo" | "done" | "skipped";
}

/** One At a glance metric: this period, the period before it, and a value per day. */
export interface PopupsMetric {
  value: number;
  /** The same length of time just before; null when the store had no data then. */
  previous: number | null;
  /** One value per day of the period, oldest first (for the sparkline and chart). */
  daily: number[];
}

export interface PopupsDashboard {
  /** The period (inclusive start, exclusive end). */
  from: string;
  to: string;
  metrics: {
    views: PopupsMetric;
    signups: PopupsMetric;
    /** Percent with one decimal (2.6 = 2.6%). */
    signup_rate: PopupsMetric;
    codes_used: PopupsMetric;
    /** Minor units of the store currency. */
    sales_minor: PopupsMetric;
  };
  /** Codes given in the period (the "of N codes given" line). */
  codes_given: number;
  currency: string;
  /** Forms on now against the plan's limit. */
  forms_on: { count: number; limit: number; plan: string };
  /** Turned-on forms with the most signups in the period, best first (up to 5). */
  top_forms: {
    id: string;
    name: string;
    type: SignupFormType;
    signups: number;
    signup_rate: number | null;
  }[];
  /** New subscribers in each of the last 7 days, oldest first (today last). */
  week: number[];
  setup: { hidden: boolean; steps: PopupsSetupStep[] };
}

// ───────────── Templates (the Create form gallery) ─────────────

/**
 * What the form is for, chosen before the design. Every layout works with every goal:
 * the template only sets the look, the goal sets the offer and the words.
 */
export const SIGNUP_GOALS = ["discount", "signup"] as const;
export type SignupGoal = (typeof SIGNUP_GOALS)[number];

export const SIGNUP_GOAL_LABELS: Record<SignupGoal, { label: string; description: string }> = {
  discount: {
    label: "Give a discount code",
    description: "Each subscriber gets a one-time code: % off, an amount off or free shipping.",
  },
  signup: {
    label: "Collect emails only",
    description: "A newsletter signup with no code.",
  },
};

export interface SignupTemplate {
  layout: SignupLayout;
  name: string;
  /** One line under the preview in the gallery. */
  description: string;
  /** Form name for a new form from this template. */
  form_name: string;
  elements: SignupElement[];
  success: SignupElement[];
  teaser: SignupTeaser;
  offer: SignupOffer;
  /** How it shows: popup unless the template says otherwise. */
  type: SignupFormType;
  /** When it shows, where it differs from the default (8 seconds in). */
  trigger?: Partial<SignupTrigger>;
}

const t = (lang: string, text: string): LocalizedText => ({ [lang]: text });

const tenPercent: SignupOffer = {
  type: "percent",
  value: 10,
  codes: "unique",
  shared_code: null,
  expires_days: 14,
  ends_at: null,
  min_subtotal_minor: null,
};

const successSteps = (lang: string): SignupElement[] => [
  { id: "s-heading", type: "heading", text: t(lang, "You're in") },
  {
    id: "s-text",
    type: "text",
    text: t(lang, "Here's 10% off your first order. We emailed it to you too."),
  },
  { id: "s-button", type: "button", text: t(lang, "Continue shopping") },
];

/**
 * The ready-made designs and Start from scratch, with their words in `lang` (the
 * store's default language). The code is shown on the success step automatically
 * whenever the form has an offer.
 */
export function signupTemplates(lang = "en", goal: SignupGoal = "discount"): SignupTemplate[] {
  const all = discountTemplates(lang);
  return goal === "signup" ? all.map((x) => newsletterWords(x, lang)) : all;
}

/** The newsletter words for a template: same layout and elements, no offer, no code. */
const NEWSLETTER: Partial<Record<string, string>> = {
  heading: "Join our newsletter",
  text: "New arrivals, restocks and members-only news. One email a week at most.",
  sub: "New arrivals and members-only news",
  offer: "the first look at new arrivals",
  eyebrow: "Welcome to {store}",
  button: "Subscribe",
  decline: "No thanks",
};

function newsletterWords(x: SignupTemplate, lang: string): SignupTemplate {
  if (x.layout === "blank") return x;
  return {
    ...x,
    form_name: "Newsletter signup",
    elements: x.elements.map((e) => {
      const words = NEWSLETTER[e.id];
      // The arrow button of Product breakout keeps its arrow.
      if (!words || (e.id === "button" && e.text?.[lang] === "→")) return e;
      return { ...e, text: t(lang, words) };
    }),
    success: [
      { id: "s-heading", type: "heading", text: t(lang, "Thanks for signing up") },
      { id: "s-text", type: "text", text: t(lang, "Look out for our next email.") },
      { id: "s-button", type: "button", text: t(lang, "Continue shopping") },
    ],
    teaser: { enabled: false, text: t(lang, "Join our newsletter") },
    offer: { ...x.offer, type: "none", value: 0 },
  };
}

function discountTemplates(lang: string): SignupTemplate[] {
  const teaser = { enabled: true, text: t(lang, "Get 10% off") };
  return [
    {
      layout: "classic_split",
      name: "Classic split",
      description: "Popup · photo left",
      form_name: "Welcome 10% off",
      elements: [
        { id: "heading", type: "heading", text: t(lang, "Get 10% off") },
        {
          id: "text",
          type: "text",
          text: t(lang, "Join the list and take 10% off your first order."),
        },
        { id: "email", type: "email", text: t(lang, "Your email"), required: true },
        { id: "button", type: "button", text: t(lang, "Get my code") },
        { id: "decline", type: "decline", text: t(lang, "No thanks, I'll pay full price") },
      ],
      success: successSteps(lang),
      teaser,
      offer: tenPercent,
      type: "popup",
    },
    {
      layout: "offset_frame",
      name: "Offset frame",
      description: "Popup · photo breaks out of the frame",
      form_name: "Save 10%",
      elements: [
        { id: "heading", type: "heading", text: t(lang, "Save 10%") },
        { id: "divider", type: "divider" },
        { id: "text", type: "text", text: t(lang, "with your first order") },
        { id: "email", type: "email", text: t(lang, "your@email.com"), required: true },
        { id: "button", type: "button", text: t(lang, "Subscribe") },
        {
          id: "consent",
          type: "consent",
          text: t(lang, "By subscribing you agree to our Privacy Policy. Unsubscribe any time."),
        },
      ],
      success: successSteps(lang),
      teaser,
      offer: tenPercent,
      type: "popup",
    },
    {
      layout: "product_breakout",
      name: "Product breakout",
      description: "Popup · product over the corner",
      form_name: "First order offer",
      elements: [
        { id: "heading", type: "heading", text: t(lang, "Join the list and get") },
        { id: "offer", type: "eyebrow", text: t(lang, "10% off your first order") },
        { id: "email", type: "email", text: t(lang, "Email address"), required: true },
        { id: "button", type: "button", text: t(lang, "→") },
        { id: "decline", type: "decline", text: t(lang, "No thanks") },
      ],
      success: successSteps(lang),
      teaser,
      offer: tenPercent,
      type: "popup",
    },
    {
      layout: "colour_panel",
      name: "Colour panel",
      description: "Popup · your theme's dark colours",
      form_name: "Welcome offer",
      elements: [
        { id: "eyebrow", type: "eyebrow", text: t(lang, "Welcome to {store}") },
        { id: "heading", type: "heading", text: t(lang, "10% off") },
        { id: "sub", type: "text", text: t(lang, "Your first order") },
        {
          id: "text",
          type: "text",
          text: t(lang, "Join the list for new collections and members-only offers."),
        },
        { id: "email", type: "email", text: t(lang, "Email address"), required: true },
        { id: "button", type: "button", text: t(lang, "Get my code") },
      ],
      success: successSteps(lang),
      teaser,
      offer: tenPercent,
      type: "popup",
    },
    {
      layout: "slide_in_card",
      name: "Slide-in",
      description: "Small card in the corner · doesn't cover the page",
      form_name: "Free shipping slide-in",
      elements: [
        { id: "image", type: "image", media_id: null },
        { id: "eyebrow", type: "eyebrow", text: t(lang, "New here?") },
        { id: "heading", type: "heading", text: t(lang, "Free shipping on your first order") },
        { id: "text", type: "text", text: t(lang, "Join the list and we'll send your code.") },
        { id: "email", type: "email", text: t(lang, "Email address"), required: true },
        { id: "button", type: "button", text: t(lang, "Join") },
      ],
      success: successSteps(lang),
      teaser: { enabled: false, text: t(lang, "Free shipping") },
      offer: { ...tenPercent, type: "free_shipping", value: 0 },
      type: "slide_in",
      trigger: { delay_seconds: null, scroll_percent: 40 },
    },
    {
      layout: "top_bar",
      name: "Top bar",
      description: "Thin bar at the top in your button colour",
      form_name: "Signup bar",
      elements: [
        { id: "heading", type: "heading", text: t(lang, "Get 10% off your first order") },
        { id: "email", type: "email", text: t(lang, "Your email"), required: true },
        { id: "button", type: "button", text: t(lang, "Get code") },
      ],
      success: successSteps(lang),
      teaser: { enabled: false, text: t(lang, "Get 10% off") },
      offer: tenPercent,
      type: "bar",
      trigger: { delay_seconds: 0 },
    },
    {
      layout: "footer_form",
      name: "Footer form",
      description: "In your footer, in the theme's dark colours · no popup",
      form_name: "Footer signup",
      elements: [
        { id: "heading", type: "heading", text: t(lang, "Get 10% off your first order") },
        {
          id: "text",
          type: "text",
          text: t(lang, "Join the list for new arrivals, restocks and members-only offers."),
        },
        { id: "email", type: "email", text: t(lang, "Email address"), required: true },
        { id: "button", type: "button", text: t(lang, "Get my code") },
        {
          id: "consent",
          type: "consent",
          text: t(lang, "By subscribing you agree to our Privacy Policy."),
        },
      ],
      success: successSteps(lang),
      teaser: { enabled: false, text: t(lang, "Sign up") },
      offer: tenPercent,
      type: "embedded",
    },
    {
      layout: "exit_countdown",
      name: "Exit offer",
      description: "When a visitor is leaving · countdown to your offer's end",
      form_name: "Exit offer",
      elements: [
        { id: "eyebrow", type: "eyebrow", text: t(lang, "Before you go") },
        { id: "heading", type: "heading", text: t(lang, "Free shipping") },
        { id: "text", type: "text", text: t(lang, "on every order until our sale ends") },
        { id: "countdown", type: "countdown" },
        { id: "email", type: "email", text: t(lang, "Email address"), required: true },
        { id: "button", type: "button", text: t(lang, "Send me the code") },
        { id: "decline", type: "decline", text: t(lang, "No thanks") },
      ],
      success: successSteps(lang),
      teaser: { enabled: false, text: t(lang, "Free shipping") },
      offer: { ...tenPercent, type: "free_shipping", value: 0 },
      type: "popup",
      trigger: { delay_seconds: null, exit_intent: true },
    },
    {
      layout: "blank",
      name: "Start from scratch",
      description: "An empty form: add a heading, text, image, fields and a button",
      form_name: "New form",
      elements: [
        { id: "email", type: "email", text: t(lang, "Email address"), required: true },
        { id: "button", type: "button", text: t(lang, "Subscribe") },
      ],
      success: [
        { id: "s-heading", type: "heading", text: t(lang, "Thanks for signing up") },
        { id: "s-button", type: "button", text: t(lang, "Continue shopping") },
      ],
      teaser: { enabled: false, text: t(lang, "Sign up") },
      offer: { ...tenPercent, type: "none", value: 0 },
      type: "popup",
    },
  ];
}

export function signupTemplate(
  layout: SignupLayout,
  lang = "en",
  goal: SignupGoal = "discount",
): SignupTemplate {
  const all = signupTemplates(lang, goal);
  return all.find((x) => x.layout === layout) ?? all[0]!;
}
