import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { loadSharedWishlist } from "@/app/actions/wishlist";
import { WishlistGrid } from "@/components/wishlist/wishlist-list";
import { storefront } from "@/lib/api";

export const metadata: Metadata = {
  title: "A shared wishlist",
  robots: { index: false, follow: false },
};

/** A list someone shared: products only, never who made it. */
export default async function SharedWishlistPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const [list, store] = await Promise.all([loadSharedWishlist(token), storefront.store()]);
  if (!list) notFound();
  return (
    <div className="sf-container py-10 md:py-14">
      <h1 className="mb-8 text-3xl md:text-4xl">A shared wishlist</h1>
      <WishlistGrid items={list.items} locale={store.locale} readOnly />
    </div>
  );
}
