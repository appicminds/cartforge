"use client";

import { useParams } from "next/navigation";
import { PopupsDashboardView } from "@/components/apps/popups/dashboard";
import { ReviewsDashboardView } from "@/components/apps/reviews/dashboard";
import { WishlistDashboardView } from "@/components/apps/wishlist/dashboard";

/** Apps → app → Dashboard. */
export default function AppDashboardPage() {
  const { key } = useParams<{ key: string }>();
  if (key === "reviews") return <ReviewsDashboardView />;
  if (key === "popups") return <PopupsDashboardView />;
  if (key === "wishlist") return <WishlistDashboardView />;
  return null;
}
