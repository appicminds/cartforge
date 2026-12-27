import type { StorefrontProduct, StorefrontStore } from "@cartforge/types";

/**
 * Main-system services a store app may use without importing the API itself (that
 * would be a package cycle). Each is a Nest injection token plus the small interface
 * the apps rely on; the API provides them (apps/api/src/extensions/app-host.module.ts),
 * a store app injects them with `@Inject(TOKEN)`. When an app runs on its own later,
 * its own host provides the same tokens (for example by calling the main API).
 */

/** The storefront's store lookup: active stores only, 404 otherwise. */
export interface StorefrontStores {
  assertStore(storeId: string | undefined): Promise<StorefrontStore>;
}
export const STOREFRONT_STORES = Symbol("STOREFRONT_STORES");

/** Public links into a store's storefront: its own domain, or the preview address. */
export interface StorefrontLinks {
  storefrontLink(storeId: string, path: string): Promise<string | null>;
}
export const STOREFRONT_LINKS = Symbol("STOREFRONT_LINKS");

/** Signed-in shoppers: the customer id behind a storefront session token, if any. */
export interface CustomerSessions {
  resolve(storeId: string, token: string | undefined): Promise<string | null>;
}
export const CUSTOMER_SESSIONS = Symbol("CUSTOMER_SESSIONS");

/**
 * A storefront market as the catalog resolved it (currency, prices, hidden products). Store
 * apps only pass it back to the catalog, so its shape is the main system's business.
 */
export type StorefrontMarket = object & { readonly __storefrontMarket?: never };

/** The storefront catalog: markets, and product cards priced for one. */
export interface StorefrontCatalog {
  /** The market a shopper asked for (or the store's primary one). */
  market(storeId: string, id: string | undefined): Promise<StorefrontMarket>;
  /** Active products by id, in that order, priced for the market; missing ones left out. */
  byIds(storeId: string, market: StorefrontMarket, ids: string[]): Promise<StorefrontProduct[]>;
}
export const STOREFRONT_CATALOG = Symbol("STOREFRONT_CATALOG");

/** Back-in-stock requests (the main system's inventory sends the emails). */
export interface StockAlerts {
  /** Saves a request for a sold-out variant; false if the variant isn't sold out or is gone. */
  request(
    storeId: string,
    variantId: string,
    email: string,
    customerId?: string | null,
  ): Promise<boolean>;
  /** Emails the variant's waiting shoppers now that it's in stock; returns how many were sent. */
  notifyVariant(storeId: string, variantId: string, force?: boolean): Promise<number>;
}
export const STOCK_ALERTS = Symbol("STOCK_ALERTS");
