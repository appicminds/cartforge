"use client";

import { useParams } from "next/navigation";
import { WishlistEmails } from "@/components/apps/wishlist/emails";
import { useApp } from "@/lib/apps";

/** Apps → Wishlist → Emails. */
export default function AppEmailsTabPage() {
  const { key } = useParams<{ key: string }>();
  const app = useApp(key).data;
  if (key !== "wishlist" || app?.key !== "wishlist" || !app.settings) return null;
  return <WishlistEmails key={app.installed_at} app={app} />;
}
