"use client";

import { useParams } from "next/navigation";
import { ReviewsList } from "@/components/apps/reviews/reviews-list";

/** Apps → Reviews → Reviews. */
export default function AppReviewsPage() {
  const { key } = useParams<{ key: string }>();
  if (key !== "reviews") return null;
  return <ReviewsList />;
}
