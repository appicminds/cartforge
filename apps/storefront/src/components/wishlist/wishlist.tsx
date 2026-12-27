"use client";

import {
  ShareButton as WishlistShareButton,
  UnsubscribeWishlist as WishlistUnsubscribe,
  WishlistProvider as Provider,
  type WishlistState,
} from "@shopsyard-app/wishlist/storefront";
import { setSaved, shareWishlist, unsubscribeWishlist } from "@/app/actions/wishlist";

/**
 * The Wishlist app's storefront parts (store-apps/wishlist), wired to this app's server
 * actions. The hearts, header link and list need nothing more, so they come straight from
 * the package.
 */
export {
  WishIcon,
  WishlistGrid,
  WishlistHeart,
  WishlistLink,
  useWishlist,
} from "@shopsyard-app/wishlist/storefront";

export function WishlistProvider(p: { state: WishlistState | null; children: React.ReactNode }) {
  return <Provider {...p} setSaved={setSaved} />;
}

export function ShareButton() {
  return <WishlistShareButton share={shareWishlist} />;
}

export function UnsubscribeWishlist(p: { token: string; storeName: string; already: boolean }) {
  return <WishlistUnsubscribe {...p} unsubscribe={unsubscribeWishlist} />;
}
