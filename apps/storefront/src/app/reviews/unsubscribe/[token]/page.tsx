import type { Metadata } from "next";
import Link from "next/link";
import { storefront } from "@/lib/api";
import { UnsubscribeReviews } from "@/components/reviews/unsubscribe";

export const metadata: Metadata = {
  title: "Review emails",
  robots: { index: false, follow: false, nocache: true },
};

type Props = { params: Promise<{ token: string }> };

/** "Unsubscribe from review emails": asks first, so link scanners can't unsubscribe anyone. */
export default async function UnsubscribePage({ params }: Props) {
  const { token } = await params;
  const [view, store] = await Promise.all([storefront.reviewRequest(token), storefront.store()]);
  if (!view)
    return (
      <div className="mx-auto max-w-md text-center">
        <h1 className="text-3xl">This link has expired</h1>
        <p className="mt-3 text-muted">
          To stop review emails, use the link in the most recent one, or reply to it and we&apos;ll
          take care of it.
        </p>
        <Link href="/" className="sf-button mt-6">
          Continue shopping
        </Link>
      </div>
    );
  return <UnsubscribeReviews token={token} storeName={store.name} already={view.unsubscribed} />;
}
