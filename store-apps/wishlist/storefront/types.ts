import type { StorefrontWishlistConfig } from "@cartforge/types";

/** What the layout needs: where hearts go and what is saved (null: the app is off). */
export interface WishlistState {
  config: StorefrontWishlistConfig;
  product_ids: string[];
  signed_in: boolean;
}

export type WishlistAnswer =
  | { ok: true; product_ids: string[] }
  | { ok: false; message: string; sign_in?: boolean };

/**
 * The storefront's server actions these parts call (apps/storefront/src/app/actions/wishlist.ts).
 * The components never call the API themselves.
 */
export type SetSavedAction = (
  productId: string,
  saved: boolean,
  variantId?: string,
) => Promise<WishlistAnswer>;
export type ShareWishlistAction = () => Promise<{ ok: true; url: string } | { ok: false }>;
export type UnsubscribeWishlistAction = (token: string) => Promise<{ ok: boolean }>;
