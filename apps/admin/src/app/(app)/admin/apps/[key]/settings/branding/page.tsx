"use client";

import { useParams } from "next/navigation";
import { ReviewsBrandingForm } from "@/components/apps/reviews/branding-settings";
import { SettingsNav } from "@/components/apps/reviews/settings-nav";
import { ReviewsWidgetsGallery } from "@/components/apps/reviews/widgets-gallery";
import { useApp } from "@/lib/apps";

/** Apps → Reviews → Settings → Look: star colour and font, then the Widgets gallery. */
export default function AppBrandingPage() {
  const { key } = useParams<{ key: string }>();
  const app = useApp(key).data;
  if (app?.key !== "reviews" || !app.settings) return null;
  return (
    <div className="flex flex-col gap-6">
      <SettingsNav />
      <ReviewsBrandingForm key={app.installed_at} app={app} />
      <ReviewsWidgetsGallery />
    </div>
  );
}
