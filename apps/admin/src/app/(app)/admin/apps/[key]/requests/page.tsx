"use client";

import { useParams } from "next/navigation";
import { WishlistRequests } from "@/components/apps/wishlist/requests";

/** Apps → Wishlist → Requests. */
export default function AppRequestsPage() {
  const { key } = useParams<{ key: string }>();
  return key === "wishlist" ? <WishlistRequests /> : null;
}
