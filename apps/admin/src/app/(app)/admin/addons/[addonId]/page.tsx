"use client";

import { useParams } from "next/navigation";
import { Alert, PageHeader, Skeleton } from "@cartforge/ui";
import { AddonEditor } from "@/components/products/addon-editor";
import { useAddon } from "@/lib/addons";
import { useBreadcrumbTitle } from "@/lib/breadcrumbs";

export default function AddonPage() {
  const { addonId } = useParams<{ addonId: string }>();
  const q = useAddon(addonId);
  useBreadcrumbTitle(q.data?.name);
  if (q.isError)
    return (
      <Alert tone="danger" title="Couldn't load this add-on">
        {q.error.message}
      </Alert>
    );
  if (!q.data) return <Skeleton className="h-96 w-full" />;
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={q.data.name} />
      <AddonEditor key={q.data.id + q.data.updated_at} group={q.data} />
    </div>
  );
}
