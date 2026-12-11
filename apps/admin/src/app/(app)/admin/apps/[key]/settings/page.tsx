"use client";

import { useParams } from "next/navigation";
import { useApp } from "@/lib/apps";
import { ReviewsSettingsForm } from "@/components/apps/reviews-settings";

/** Apps → app → Settings. Each app brings its own form. */
export default function AppSettingsPage() {
  const { key } = useParams<{ key: string }>();
  const app = useApp(key).data;
  if (!app?.settings) return null;
  if (app.key === "reviews") return <ReviewsSettingsForm key={app.installed_at} app={app} />;
  return null;
}
