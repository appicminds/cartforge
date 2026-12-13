"use client";

import { useParams } from "next/navigation";
import { ReviewsNotificationsForm } from "@/components/apps/reviews/notifications-settings";
import { SettingsNav } from "@/components/apps/reviews/settings-nav";
import { useApp } from "@/lib/apps";

/** Apps → Reviews → Settings → Notifications. */
export default function AppNotificationsPage() {
  const { key } = useParams<{ key: string }>();
  const app = useApp(key).data;
  if (app?.key !== "reviews" || !app.settings) return null;
  return (
    <div className="flex flex-col gap-6">
      <SettingsNav />
      <ReviewsNotificationsForm key={app.installed_at} app={app} />
    </div>
  );
}
