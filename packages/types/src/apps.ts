/**
 * Apps (docs/APPS.md). Merchants see "Apps"; the code calls the platform "extensions"
 * because `apps/` in this repository is admin/storefront/api/worker.
 *
 * Phase 1 apps are first-party: the catalog is this list, not a table. A store's
 * install state lives in `store_apps`.
 */

export const APP_KEYS = ["reviews"] as const;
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
  /** Price line on the card and page. */
  pricing: string;
  /** Tabs inside the app (Apps → app). The first one is the app's home. */
  tabs: { key: string; label: string }[];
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
    pricing: "Free",
    tabs: [
      { key: "dashboard", label: "Dashboard" },
      { key: "reviews", label: "Reviews" },
      { key: "questions", label: "Questions" },
      { key: "settings", label: "Settings" },
    ],
  },
];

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
