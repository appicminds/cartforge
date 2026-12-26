"use client";

import { useParams } from "next/navigation";
import { MostWanted } from "@/components/apps/wishlist/most-wanted";

/** Apps → Wishlist → Most wanted. */
export default function AppMostWantedPage() {
  const { key } = useParams<{ key: string }>();
  return key === "wishlist" ? <MostWanted /> : null;
}
