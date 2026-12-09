"use client";

import Link from "next/link";
import { Blocks, ChevronRight, Store } from "lucide-react";
import { Alert, Button, Card, EmptyState, PageHeader, Skeleton } from "@cartforge/ui";
import { AppIcon, formatDay } from "@/components/apps/app-parts";
import { useApps } from "@/lib/apps";

/** Admin → Apps: the apps this store has installed. */
export default function AppsPage() {
  const list = useApps();
  const installed = list.data?.filter((a) => a.installed) ?? [];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Apps"
        description="Add features to your store. Installed apps appear here and in the menu."
        primaryAction={
          <Button asChild>
            <Link href="/admin/apps/store">
              <Store aria-hidden /> App Store
            </Link>
          </Button>
        }
      />
      <Card>
        {list.isError ? (
          <div className="p-4">
            <Alert tone="danger" title="Couldn't load apps">
              {list.error.message}
            </Alert>
          </div>
        ) : !list.data ? (
          <div className="p-4">
            <Skeleton className="h-24 w-full" />
          </div>
        ) : installed.length === 0 ? (
          <EmptyState
            icon={<Blocks />}
            title="No apps installed yet"
            description="Browse the App Store for reviews and more ways to grow your store."
            action={
              <Button asChild variant="secondary">
                <Link href="/admin/apps/store">Browse the App Store</Link>
              </Button>
            }
          />
        ) : (
          <ul aria-label="Installed apps" className="divide-y divide-border">
            {installed.map((a) => (
              <li key={a.key}>
                <Link
                  href={`/admin/apps/${a.key}`}
                  className="flex items-center gap-4 px-4 py-3 transition-colors hover:bg-surface-hover"
                >
                  <AppIcon appKey={a.key} />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-fg">{a.name}</span>
                    <span className="block truncate text-sm text-fg-muted">{a.tagline}</span>
                  </span>
                  {a.installed_at && (
                    <span className="hidden text-xs text-fg-muted sm:block">
                      Installed {formatDay(a.installed_at)}
                    </span>
                  )}
                  <ChevronRight aria-hidden className="size-4 text-fg-subtle" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
