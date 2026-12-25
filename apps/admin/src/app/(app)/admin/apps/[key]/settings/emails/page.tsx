"use client";

import { useParams } from "next/navigation";
import { ReviewsEmailSettings } from "@/components/apps/reviews/email-settings";
import { SettingsNav } from "@/components/apps/reviews/settings-nav";
import { useApp } from "@/lib/apps";

/** Apps → Reviews → Settings → Emails. */
export default function AppEmailsPage() {
  const { key } = useParams<{ key: string }>();
  const app = useApp(key).data;
  if (app?.key !== "reviews" || !app.settings) return null;
  return (
    <div className="flex flex-col gap-6">
      <SettingsNav />
      <ReviewsEmailSettings app={app} />
    </div>
  );
}
