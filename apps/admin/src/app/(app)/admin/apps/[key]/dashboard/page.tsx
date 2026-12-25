"use client";

import { useParams } from "next/navigation";
import { PopupsDashboardView } from "@/components/apps/popups/dashboard";
import { ReviewsDashboardView } from "@/components/apps/reviews/dashboard";

/** Apps → app → Dashboard. */
export default function AppDashboardPage() {
  const { key } = useParams<{ key: string }>();
  if (key === "reviews") return <ReviewsDashboardView />;
  if (key === "popups") return <PopupsDashboardView />;
  return null;
}
