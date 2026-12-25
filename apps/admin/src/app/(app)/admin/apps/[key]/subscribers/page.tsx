"use client";

import { useParams } from "next/navigation";
import { Subscribers } from "@/components/apps/popups/subscribers";

/** Apps → Popups → Subscribers. */
export default function AppSubscribersPage() {
  const { key } = useParams<{ key: string }>();
  return key === "popups" ? <Subscribers /> : null;
}
