import type { Metadata } from "next";
import Link from "next/link";
import { wishlistUnsubscribed } from "@/app/actions/wishlist";
import { UnsubscribeWishlist } from "@/components/wishlist/unsubscribe";
import { storefront } from "@/lib/api";

export const metadata: Metadata = {
  title: "Wishlist emails",
  robots: { index: false, follow: false, nocache: true },
};

type Props = { params: Promise<{ token: string }> };

/** "Unsubscribe from wishlist emails": asks first, so link scanners can't unsubscribe anyone. */
export default async function UnsubscribePage({ params }: Props) {
  const { token } = await params;
  const [state, store] = await Promise.all([wishlistUnsubscribed(token), storefront.store()]);
  if (state === null)
    return (
      <div className="mx-auto max-w-md text-center">
        <h1 className="text-3xl">This link has expired</h1>
        <p className="mt-3 text-muted">
          To stop wishlist emails, use the link in the most recent one, or reply to it and
          we&apos;ll take care of it.
        </p>
        <Link href="/" className="sf-button mt-6">
          Continue shopping
        </Link>
      </div>
    );
  return <UnsubscribeWishlist token={token} storeName={store.name} already={state} />;
}
