"use client";

import { useParams } from "next/navigation";
import { ReviewsDashboardView } from "@/components/apps/reviews/dashboard";

/** Apps → Reviews → Dashboard. */
export default function AppDashboardPage() {
  const { key } = useParams<{ key: string }>();
  if (key !== "reviews") return null;
  return <ReviewsDashboardView />;
}
