/**
 * Apps (docs/APPS.md). Merchants see "Apps"; the code calls the platform "extensions"
 * because `apps/` in this repository is admin/storefront/api/worker.
 *
 * Phase 1 apps are first-party: the catalog is this list, not a table. A store's
 * install state lives in `store_apps`.
 */

export const APP_KEYS = ["reviews", "popups", "wishlist"] as const;
export type AppKey = (typeof APP_KEYS)[number];

export function isAppKey(value: string): value is AppKey {
  return (APP_KEYS as readonly string[]).includes(value);
}

export type AppCategory = "marketing" | "store_design" | "sales" | "operations";

export const APP_CATEGORY_LABELS: Record<AppCategory, string> = {
  marketing: "Marketing",
  store_design: "Store design",
  sales: "Selling",
  operations: "Operations",
};

/**
 * What an app may do through the app API (docs/APPS.md §9, the app contract). Each install's
 * token carries its app's scopes; every app API call names the scope it needs.
 */
export const APP_SCOPES = [
  "store:read",
  "products:read",
  "products:write",
  "inventory:read",
  "customers:read",
  "customers:write",
  "orders:read",
  "discounts:write",
  "media:write",
  "themes:write",
] as const;
export type AppScope = (typeof APP_SCOPES)[number];

export function isAppScope(value: string): value is AppScope {
  return (APP_SCOPES as readonly string[]).includes(value);
}

/** One app in the App Store. */
export interface AppDefinition {
  key: AppKey;
  name: string;
  /** One line on the card. */
  tagline: string;
  /** A short paragraph on the app's page. */
  description: string;
  category: AppCategory;
  /** What the app can do, listed on its page before install. */
  features: string[];
  /** What it reads or changes in the store, shown before install. */
  access: string[];
  /** What its token may do through the app API; `access` says the same in words. */
  scopes: readonly AppScope[];
  /** Price line on the card and page. */
  pricing: string;
  /** Tabs inside the app (Apps → app). The first one is the app's home. */
  tabs: { key: string; label: string }[];
  /**
   * false while the app is being built: hidden from the App Store and not installable,
   * except where the server lists it in CARTFORGE_PREVIEW_APPS (tests, local runs).
   */
  released: boolean;
}

export const APP_CATALOG: readonly AppDefinition[] = [
  {
    key: "reviews",
    name: "Reviews",
    tagline: "Collect product reviews with photos and show star ratings across your store.",
    description:
      "Ask customers for a review after their order arrives, approve what gets published, reply in public, and show star ratings on product pages, product cards and in Google results.",
    category: "marketing",
    features: [
      "Review-request emails after delivery, with one reminder",
      "Star ratings, written reviews and up to 5 photos",
      "Verified buyer badge on reviews from real orders",
      "Approve, hide or feature reviews, and reply in public",
      "Star ratings on product pages, product cards and in Google results",
      "Import reviews from other apps with a CSV file",
    ],
    access: [
      "Reads products and orders to know who to ask for a review",
      "Sends emails to customers from your store's address",
      "Adds review blocks to your theme",
    ],
    scopes: [
      "store:read",
      "products:read",
      "products:write",
      "customers:read",
      "orders:read",
      "discounts:write",
      "media:write",
      "themes:write",
    ],
    pricing: "Free",
    tabs: [
      { key: "dashboard", label: "Dashboard" },
      { key: "reviews", label: "Reviews" },
      { key: "questions", label: "Questions" },
      { key: "settings", label: "Settings" },
    ],
    released: true,
  },
  {
    key: "popups",
    name: "Popups",
    tagline: "Turn visitors into email subscribers with popups that match your theme.",
    description:
      "Show a welcome offer, a slide-in when visitors are leaving or a signup form in your footer. Each new subscriber gets a one-time code, and you see the sales it brings.",
    category: "marketing",
    features: [
      "Popup, slide-in, bar and footer form",
      "Uses your theme's fonts, colours and buttons",
      "A one-time discount code for each subscriber",
      "Show by time, scroll or when a visitor is leaving",
      "Subscribers are saved as customers with consent",
      "See signups and sales from each form",
    ],
    access: [
      "Adds customers when shoppers sign up",
      "Creates discount codes for your offers",
      "Shows forms and a signup block on your storefront",
    ],
    scopes: [
      "store:read",
      "products:read",
      "customers:read",
      "customers:write",
      "discounts:write",
      "media:write",
    ],
    pricing: "Free",
    tabs: [
      { key: "dashboard", label: "Dashboard" },
      { key: "forms", label: "Forms" },
      { key: "subscribers", label: "Subscribers" },
      { key: "settings", label: "Settings" },
    ],
    released: true,
  },
  {
    key: "wishlist",
    name: "Wishlist & Notify me",
    tagline:
      "Let shoppers save products and get an email when they're back, cheaper or nearly gone.",
    description:
      "A heart on every product saves it for later, with or without an account. Shoppers get an email when a sold-out size is back, when a saved item's price drops, or when it is nearly gone, and you see what to restock first.",
    category: "marketing",
    features: [
      "A heart on product cards, the product page and the header",
      "A wishlist page that guests can use and shoppers can share",
      "Notify me on sold-out sizes, in one tap for signed-in shoppers",
      "Back-in-stock, price-drop, low-stock and reminder emails",
      "Uses your theme's fonts, colours and buttons",
      "Most wanted: what to restock first, and the sales it brings",
    ],
    access: [
      "Reads products, stock and prices to know when to email",
      "Sends emails to shoppers from your store's address",
      "Adds hearts and a wishlist page to your storefront",
    ],
    scopes: ["store:read", "products:read", "inventory:read", "customers:read", "customers:write"],
    pricing: "Free",
    tabs: [
      { key: "dashboard", label: "Dashboard" },
      { key: "most-wanted", label: "Most wanted" },
      { key: "requests", label: "Requests" },
      { key: "emails", label: "Emails" },
      { key: "settings", label: "Settings" },
    ],
    released: true,
  },
];

/** Keys of unreleased apps that this server offers anyway (comma-separated env list). */
export function previewAppKeys(env: string | undefined): string[] {
  return (env ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
}

/** True when the app shows in the App Store and can be installed on this server. */
export function isAppAvailable(app: AppDefinition, previewEnv: string | undefined): boolean {
  return app.released || previewAppKeys(previewEnv).includes(app.key);
}

export function findApp(key: string): AppDefinition | undefined {
  return APP_CATALOG.find((a) => a.key === key);
}

/** How long an uninstalled app's data is kept so that reinstalling restores it. */
export const APP_DATA_RETENTION_DAYS = 30;

export type StoreAppStatus = "installed" | "uninstalled";

/** An app as the store sees it: the catalog entry plus this store's install state. */
export interface StoreAppView {
  key: AppKey;
  name: string;
  tagline: string;
  category: AppCategory;
  pricing: string;
  installed: boolean;
  installed_at: string | null;
  /** Set while an uninstalled app's data is still kept. */
  data_kept_until: string | null;
}

export interface StoreAppDetail extends StoreAppView {
  description: string;
  features: string[];
  access: string[];
  tabs: { key: string; label: string }[];
  /** The app's settings (defaults filled in); null when not installed. */
  settings: Record<string, unknown> | null;
}

export const APP_ERROR_CODES = {
  APP_NOT_INSTALLED: "APP_NOT_INSTALLED",
} as const;
