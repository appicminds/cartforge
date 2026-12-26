"use client";

import { useParams } from "next/navigation";
import { useApp } from "@/lib/apps";
import { ReviewsSettingsForm } from "@/components/apps/reviews-settings";
import { SettingsNav } from "@/components/apps/reviews/settings-nav";
import { PopupsSettingsForm } from "@/components/apps/popups/popups-settings";
import { WishlistSettingsForm } from "@/components/apps/wishlist/wishlist-settings";

/** Apps → app → Settings. Each app brings its own form. */
export default function AppSettingsPage() {
  const { key } = useParams<{ key: string }>();
  const app = useApp(key).data;
  if (!app?.settings) return null;
  if (app.key === "reviews")
    return (
      <div className="flex flex-col gap-6">
        <SettingsNav />
        <ReviewsSettingsForm key={app.installed_at} app={app} />
      </div>
    );
  if (app.key === "popups") return <PopupsSettingsForm key={app.installed_at} app={app} />;
  if (app.key === "wishlist") return <WishlistSettingsForm key={app.installed_at} app={app} />;
  return null;
}
