import type { StorefrontStore } from "@cartforge/types";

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
