"use client";

import { useParams } from "next/navigation";
import { ReviewsBrandingForm } from "@/components/apps/reviews/branding-settings";
import { SettingsNav } from "@/components/apps/reviews/settings-nav";
import { useApp } from "@/lib/apps";

/** Apps → Reviews → Settings → Branding. */
export default function AppBrandingPage() {
  const { key } = useParams<{ key: string }>();
  const app = useApp(key).data;
  if (app?.key !== "reviews" || !app.settings) return null;
  return (
    <div className="flex flex-col gap-6">
      <SettingsNav />
      <ReviewsBrandingForm key={app.installed_at} app={app} />
    </div>
  );
}
