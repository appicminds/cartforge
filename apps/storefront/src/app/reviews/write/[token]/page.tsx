import type { Metadata } from "next";
import Link from "next/link";
import { storefront } from "@/lib/api";
import { WriteReviews } from "@/components/reviews/write-reviews";

export const metadata: Metadata = {
  title: "Write a review",
  robots: { index: false, follow: false, nocache: true },
};

type Props = { params: Promise<{ token: string }> };

/** Opened from a review-request email; the signed link is the only key (no sign-in). */
export default async function WriteReviewPage({ params }: Props) {
  const { token } = await params;
  const view = await storefront.reviewRequest(token);
  if (!view)
    return (
      <div className="mx-auto max-w-md text-center">
        <h1 className="text-3xl">This review link has expired</h1>
        <p className="mt-3 text-muted">
          Review links work for 90 days after the email is sent. Thank you for shopping with us.
        </p>
        <Link href="/" className="sf-button mt-6">
          Continue shopping
        </Link>
      </div>
    );
  const store = await storefront.store().catch(() => null);
  return <WriteReviews token={token} view={view} nameFormat={store?.review_style?.name_format} />;
}
