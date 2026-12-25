"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Check, ShieldCheck } from "lucide-react";
import { APP_CATEGORY_LABELS, PERMISSIONS } from "@cartforge/types";
import { Alert, Button, Card, CardBody, CardHeader, Skeleton, useToast } from "@cartforge/ui";
import { AppIcon, formatDay } from "@/components/apps/app-parts";
import { useApp, useAppAction } from "@/lib/apps";
import { useBreadcrumbTitle } from "@/lib/breadcrumbs";
import { useSession } from "@/lib/session";

/** App Store → one app: what it does, what it can access, and Install. */
export default function AppStoreDetailPage() {
  const { key } = useParams<{ key: string }>();
  const router = useRouter();
  const toast = useToast();
  const { can } = useSession();
  const q = useApp(key);
  const action = useAppAction();
  useBreadcrumbTitle(q.data?.name);

  if (q.isError)
    return (
      <Alert tone="danger" title="Couldn't load this app">
        {q.error.message}
      </Alert>
    );
  if (!q.data) return <Skeleton className="h-96 w-full" />;
  const app = q.data;
  const canInstall = can(PERMISSIONS.APPS_MANAGE);

  const install = () =>
    action.mutate(
      { kind: "install", key: app.key },
      {
        onSuccess: (a) => {
          toast.success(`${a.name} installed`);
          router.push(`/admin/apps/${a.key}?welcome=1`);
        },
        onError: (e) => toast.error(e.message),
      },
    );

  return (
    <div className="flex flex-col gap-6">
      <Link href="/admin/apps/store" className="text-sm text-fg-muted hover:text-fg">
        ← App Store
      </Link>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
        <AppIcon appKey={app.key} size="lg" />
        <div className="min-w-0 flex-1">
          <h1 className="text-xl font-bold tracking-tight text-fg">{app.name}</h1>
          <p className="text-sm text-fg-muted">
            {APP_CATEGORY_LABELS[app.category]} · {app.pricing} · By ShopsYard
          </p>
        </div>
        {app.installed ? (
          <Button asChild>
            <Link href={`/admin/apps/${app.key}`}>Open app</Link>
          </Button>
        ) : canInstall ? (
          <Button onClick={install} loading={action.isPending}>
            Install
          </Button>
        ) : null}
      </div>

      {!app.installed && !canInstall && (
        <Alert tone="info" title="Ask the store owner to install this app">
          Only the owner and administrators can install apps.
        </Alert>
      )}
      {app.data_kept_until && (
        <Alert tone="info" title="Your data from before is still here">
          You uninstalled {app.name} recently. Install it again before{" "}
          {formatDay(app.data_kept_until)} to keep your settings and data.
        </Alert>
      )}

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <Card>
          <CardHeader title={app.tagline} />
          <CardBody className="flex flex-col gap-4">
            <p className="text-sm text-fg-muted">{app.description}</p>
            <ul className="flex flex-col gap-2">
              {app.features.map((f) => (
                <li key={f} className="flex gap-2 text-sm text-fg">
                  <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-success" />
                  {f}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="What this app can do in your store" />
          <CardBody>
            <ul className="flex flex-col gap-2">
              {app.access.map((a) => (
                <li key={a} className="flex gap-2 text-sm text-fg-muted">
                  <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0" />
                  {a}
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
