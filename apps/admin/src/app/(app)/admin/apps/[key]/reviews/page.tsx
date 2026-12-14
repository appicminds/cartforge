"use client";

import { useParams, useSearchParams } from "next/navigation";
import { ReviewsList } from "@/components/apps/reviews/reviews-list";
import { SingleReview } from "@/components/apps/reviews/single-review";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Apps → Reviews → Reviews (or one review, from the new-review email). */
export default function AppReviewsPage() {
  const { key } = useParams<{ key: string }>();
  const params = useSearchParams();
  if (key !== "reviews") return null;
  const one = params.get("review");
  if (one && UUID.test(one))
    return <SingleReview id={one} publish={params.get("publish") === "1"} />;
  return <ReviewsList />;
}
