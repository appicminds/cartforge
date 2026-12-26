/**
 * Wishlist and Back in stock app (docs/APPS.md §8). Shoppers save products with a heart
 * and ask to be emailed when a sold-out size is back; the store emails them when it is
 * back, cheaper or nearly gone.
 */

import type { DashboardMetric } from "./reviews.js";

// ───────────── Email allowance (docs/APPS.md §8.4) ─────────────

/**
 * Price-drop, low-stock and reminder emails a store can send each month, by its
 * ShopsYard plan (`stores.plan`). Back-in-stock emails are not counted. Plans not
 * listed get Starter's allowance.
 */
export const WISHLIST_EMAIL_ALLOWANCE: Readonly<Record<string, number>> = {
  trial: 50,
  free: 50,
  starter: 500,
  growth: 2000,
  scale: 5000,
};
export const WISHLIST_EMAIL_ALLOWANCE_DEFAULT = 500;

export function wishlistEmailAllowance(plan: string | null | undefined): number {
  return (plan && WISHLIST_EMAIL_ALLOWANCE[plan]) || WISHLIST_EMAIL_ALLOWANCE_DEFAULT;
}

/** The four emails. Only back_in_stock is free of the allowance. */
export const WISHLIST_EMAIL_KINDS = [
  "back_in_stock",
  "price_drop",
  "low_stock",
  "reminder",
] as const;
export type WishlistEmailKind = (typeof WISHLIST_EMAIL_KINDS)[number];

/** The words a merchant can change in each email (Apps → Wishlist → Emails). */
export interface WishlistEmailWords {
  subject: string;
  heading: string;
  body: string;
  button: string;
}

export interface WishlistEmailDef {
  key: WishlistEmailKind;
  name: string;
  /** The settings switch that turns it on or off. */
  toggle: "back_in_stock_email" | "price_drop_email" | "low_stock_email" | "reminder_email";
  /** Words in curly braces that are filled in, e.g. {product}. */
  placeholders: string[];
  /**
   * The default words, as they read for one item. With several items in one email the
   * default words change to fit ("Price drop on 3 items you saved"); the merchant's own
   * words are used as written, with {product} reading "Dress and 2 more".
   */
  defaults: WishlistEmailWords;
}

export const WISHLIST_EMAIL_PLACEHOLDER_LABELS: Record<string, string> = {
  first_name: "Shopper's first name",
  store: "Your store's name",
  product: "Product name",
  variant: "Size or option",
  item: "Product with its size",
  price: "Today's price",
  was: "Price when saved",
  left: "Units left",
  count: "Number of items",
};

export const WISHLIST_EMAILS: readonly WishlistEmailDef[] = [
  {
    key: "back_in_stock",
    name: "Back in stock",
    toggle: "back_in_stock_email",
    placeholders: ["product", "variant", "item", "price", "store"],
    defaults: {
      subject: "Back in stock: {product}",
      heading: "It's back in stock",
      body: "Good news: {item} is available again at {store}. Stock can be limited, so order soon if you'd like it.",
      button: "Shop now",
    },
  },
  {
    key: "price_drop",
    name: "Price drop",
    toggle: "price_drop_email",
    placeholders: ["first_name", "product", "variant", "item", "price", "was", "count", "store"],
    defaults: {
      subject: "Price drop: {product} is now {price}",
      heading: "A price dropped on your wishlist",
      body: "Hi {first_name}, {item} you saved at {store} costs less now.",
      button: "See the new price",
    },
  },
  {
    key: "low_stock",
    name: "Low stock",
    toggle: "low_stock_email",
    placeholders: ["first_name", "product", "variant", "item", "price", "left", "count", "store"],
    defaults: {
      subject: "Only a few left: {product}",
      heading: "Almost gone",
      body: "Hi {first_name}, {item} you saved at {store} is nearly sold out. Order soon if you'd still like it.",
      button: "Shop before it's gone",
    },
  },
  {
    key: "reminder",
    name: "Wishlist reminder",
    toggle: "reminder_email",
    placeholders: ["first_name", "product", "variant", "item", "price", "count", "store"],
    defaults: {
      subject: "Still thinking it over? Your wishlist at {store}",
      heading: "Your wishlist is waiting",
      body: "Hi {first_name}, you saved {item} at {store}. It's still available whenever you're ready.",
      button: "View my wishlist",
    },
  },
];

export function wishlistEmailDef(key: WishlistEmailKind): WishlistEmailDef {
  return WISHLIST_EMAILS.find((e) => e.key === key)!;
}

/** The editor's preview: rendered with sample content, never a real shopper's. */
export interface WishlistEmailPreview {
  subject: string;
  html: string;
}

// ───────────── Getting started ─────────────

export const WISHLIST_SETUP_STEPS = [
  { key: "heart", label: "Turn on the heart", optional: false },
  { key: "look", label: "Check how it looks on your store", optional: false },
  { key: "emails", label: "Choose your emails", optional: false },
  { key: "test_email", label: "Send yourself a test email", optional: true },
] as const;
export type WishlistSetupStepKey = (typeof WISHLIST_SETUP_STEPS)[number]["key"];

export interface WishlistSetupStep {
  key: WishlistSetupStepKey;
  label: string;
  optional: boolean;
  state: "todo" | "done" | "skipped";
}

// ───────────── Admin ─────────────

/** Stock of a product's wanted size(s), as the admin lists show it. */
export type WishlistStockState = "sold_out" | "low" | "in_stock";

/** One row of Most wanted: saves plus waiting Notify me requests, per product. */
export interface WishlistWantedProduct {
  product_id: string;
  title: string;
  image_url: string | null;
  /** The size most asked for while sold out, else the first size; null for one-size products. */
  variant_title: string | null;
  saves: number;
  /** Notify me requests not yet emailed. */
  waiting: number;
  stock: WishlistStockState;
  /** Units that can be sold now, across the product's sizes; null when stock isn't tracked. */
  available: number | null;
  /** Sizes that are sold out and someone waits for ("M", "XL"). */
  sold_out_variants: string[];
  last_saved_at: string | null;
}

/** One Notify me request, for the admin. Emails are the store's own customers' only. */
export interface WishlistRequestView {
  id: string;
  email: string;
  /** Signed in when they asked (their account email was used). */
  signed_in: boolean;
  product_id: string;
  product_title: string;
  variant_id: string;
  variant_title: string;
  created_at: string;
  notified_at: string | null;
  clicked_at: string | null;
  /** An order from this shopper for this product within 7 days of the email. */
  ordered: boolean;
}

/** This month's use of the email allowance (Dashboard meter). */
export interface WishlistEmailUsage {
  used: number;
  allowance: number;
  plan: string;
  /** When the allowance starts again (the 1st of next month, UTC). */
  resets_at: string;
}

export interface WishlistDashboard {
  from: string;
  to: string;
  metrics: {
    saves: DashboardMetric;
    requests: DashboardMetric;
    emails_sent: DashboardMetric;
    /** Percent with one decimal: clicked emails of emails sent. */
    click_rate: DashboardMetric;
    /** Minor units: orders within 7 days of a click on one of the app's emails. */
    sales_minor: DashboardMetric;
  };
  currency: string;
  /** Opened and clicked, percent of the period's emails (the line under the strip). */
  open_rate: number;
  usage: WishlistEmailUsage;
  /** Up to 5 products shoppers want most. */
  most_wanted: WishlistWantedProduct[];
  /** New saves on each of the last 7 days, oldest first (today last). */
  week: number[];
  setup: { hidden: boolean; steps: WishlistSetupStep[] };
}

// ───────────── Storefront ─────────────

/** What the theme needs to draw hearts (null settings = the app isn't installed). */
export interface StorefrontWishlistConfig {
  enabled: boolean;
  card_heart: boolean;
  card_corner: "top_right" | "top_left" | "bottom_right" | "bottom_left";
  product_heart: boolean;
  header_heart: boolean;
  icon: "heart" | "bookmark" | "star";
  guests: boolean;
  share: boolean;
  /** "128 people saved this": a number only, never who. */
  show_count: boolean;
  /** Signed-in shoppers tap Notify me once; their account email is used. */
  one_tap_notify: boolean;
  /** Ask guests for marketing consent in the Notify me sheet. */
  notify_consent: boolean;
  notify_add_to_wishlist: boolean;
  /** The store's consent line for that box. */
  consent_text: string;
}

/** A saved product with today's price and why it is worth a look. */
export interface StorefrontWishlistItem {
  product_id: string;
  variant_id: string | null;
  /** The saved size ("M"), for "Sold out in M"; null when none was picked. */
  variant_title: string | null;
  handle: string;
  title: string;
  image_url: string | null;
  image_alt: string | null;
  price_minor: number;
  compare_at_minor: number | null;
  currency: string;
  /** Price when saved, in the store currency. */
  saved_price_minor: number;
  available: boolean;
  label: "price_dropped" | "back_in_stock" | "sold_out" | null;
  saved_at: string;
}

export interface StorefrontWishlist {
  items: StorefrontWishlistItem[];
  /** Product ids, for filling hearts on cards without loading every item. */
  product_ids: string[];
  /** Read-only link token; null until the shopper shares (or sharing is off). */
  share_token: string | null;
  signed_in: boolean;
}

/** A shared list: products only, never who made it. */
export interface StorefrontSharedWishlist {
  items: StorefrontWishlistItem[];
}

export interface StorefrontNotifyResult {
  /** The address the email will go to, partly hidden ("j•••@gmail.com"). */
  email_hint: string;
  added_to_wishlist: boolean;
}

/** "j•••@gmail.com": enough for shoppers to recognise their own address. */
export function maskEmail(email: string): string {
  const [user = "", domain = ""] = email.split("@");
  return `${user.slice(0, 1)}•••@${domain}`;
}
