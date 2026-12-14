"use client";

import Link from "next/link";
import { PERMISSIONS } from "@cartforge/types";
import { Alert, Skeleton } from "@cartforge/ui";
import { useReview } from "@/lib/reviews";
import { useSession } from "@/lib/session";
import { ReviewCard } from "./review-card";

/**
 * One review, opened from the store's new-review email (?review=id). The email's
 * Publish button adds &publish=1, which only points at the button: nothing changes
 * until the merchant presses it here.
 */
export function SingleReview({ id, publish }: { id: string; publish: boolean }) {
  const { can } = useSession();
  const canModerate = can(PERMISSIONS.REVIEWS_MODERATE);
  const q = useReview(id);
  return (
    <div className="flex flex-col gap-4">
      <Link href="/admin/apps/reviews/reviews" className="text-sm text-fg-muted hover:text-fg">
        ← All reviews
      </Link>
      {q.isError ? (
        <Alert tone="warning" title="This review isn't here">
          It may have been deleted, or it belongs to another of your stores. Switch store from the
          menu and open the link again.
        </Alert>
      ) : !q.data ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <>
          {publish && q.data.status === "pending" && canModerate && (
            <Alert tone="info" title="Waiting for your approval">
              Press Publish on the review to show it on your store.
            </Alert>
          )}
          <div className="flex flex-col gap-3">
            <ReviewCard review={q.data} canModerate={canModerate} />
          </div>
        </>
      )}
    </div>
  );
}
