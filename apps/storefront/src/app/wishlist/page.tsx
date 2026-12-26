import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadWishlist, loadWishlistState } from "@/app/actions/wishlist";
import { ShareButton, WishlistGrid } from "@/components/wishlist/wishlist-list";
import { storefront } from "@/lib/api";

export const metadata: Metadata = { title: "Wishlist", robots: { index: false, follow: false } };

/** The shopper's saved products (Wishlist app). 404 while the app is off. */
export default async function WishlistPage() {
  const [state, list, store] = await Promise.all([
    loadWishlistState(),
    loadWishlist(),
    storefront.store(),
  ]);
  if (!state || !list) notFound();
  return (
    <div className="sf-container py-10 md:py-14">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl md:text-4xl">Wishlist</h1>
          <p className="mt-2 text-sm text-muted">
            {list.items.length === 1 ? "1 saved product" : `${list.items.length} saved products`}
            {!list.signed_in &&
              state.config.guests &&
              " · saved in this browser. Sign in to keep it on every device."}
          </p>
        </div>
        {state.config.share && list.items.length > 0 && <ShareButton />}
      </div>
      <WishlistGrid items={list.items} locale={store.locale} />
    </div>
  );
}
