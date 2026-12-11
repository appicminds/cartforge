"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import type { ReactNode } from "react";
import { Alert, Button, Skeleton } from "@cartforge/ui";
import { AppFrame } from "@/components/apps/app-parts";
import { useApp } from "@/lib/apps";
import { useBreadcrumbTitle } from "@/lib/breadcrumbs";

/** Apps → an installed app: every page of the app sits in its frame (name, menu, tabs). */
export default function InstalledAppLayout({ children }: { children: ReactNode }) {
  const { key } = useParams<{ key: string }>();
  const q = useApp(key);
  useBreadcrumbTitle(q.data?.name);
  if (q.isError)
    return (
      <Alert tone="danger" title="Couldn't open this app">
        {q.error.message}
      </Alert>
    );
  if (!q.data) return <Skeleton className="h-96 w-full" />;
  if (!q.data.installed)
    return (
      <Alert
        tone="info"
        title={`${q.data.name} isn't installed`}
        action={
          <Button asChild size="sm" variant="secondary">
            <Link href={`/admin/apps/store/${q.data.key}`}>View in App Store</Link>
          </Button>
        }
      >
        Install it from the App Store to use it in this store.
      </Alert>
    );
  return <AppFrame app={q.data}>{children}</AppFrame>;
}
