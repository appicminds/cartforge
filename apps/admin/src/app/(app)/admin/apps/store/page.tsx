"use client";

import Link from "next/link";
import { Check } from "lucide-react";
import { APP_CATEGORY_LABELS, type StoreAppView } from "@cartforge/types";
import { Alert, Badge, PageHeader, Skeleton } from "@cartforge/ui";
import { AppIcon } from "@/components/apps/app-parts";
import { useApps } from "@/lib/apps";

function AppCard({ app }: { app: StoreAppView }) {
  return (
    <li>
      <Link
        href={`/admin/apps/store/${app.key}`}
        className="flex h-full flex-col gap-3 rounded-xl border border-border bg-surface p-4 shadow-card transition-colors hover:bg-surface-hover"
      >
        <span className="flex items-start gap-3">
          <AppIcon appKey={app.key} size="lg" />
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-fg">{app.name}</span>
            <span className="block text-xs text-fg-muted">
              {APP_CATEGORY_LABELS[app.category]} · {app.pricing}
            </span>
          </span>
          {app.installed && (
            <Badge tone="success">
              <Check aria-hidden className="size-3" /> Installed
            </Badge>
          )}
        </span>
        <span className="text-sm text-fg-muted">{app.tagline}</span>
      </Link>
    </li>
  );
}

/** Admin → Apps → App Store: every app ShopsYard offers. */
export default function AppStorePage() {
  const list = useApps();
  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="App Store"
        description="Apps made by ShopsYard. Install one and it works straight away, no code needed."
      />
      {list.isError ? (
        <Alert tone="danger" title="Couldn't load the App Store">
          {list.error.message}
        </Alert>
      ) : !list.data ? (
        <Skeleton className="h-40 w-full" />
      ) : (
        <ul aria-label="Apps" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {list.data.map((a) => (
            <AppCard key={a.key} app={a} />
          ))}
        </ul>
      )}
    </div>
  );
}
