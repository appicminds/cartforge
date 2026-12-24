"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, BadgeCheck, Check, ShieldCheck } from "lucide-react";
import { APP_CATEGORY_LABELS, PERMISSIONS } from "@cartforge/types";
import { Alert, Button, Skeleton, useToast } from "@cartforge/ui";
import { AppIcon, formatDay } from "@/components/apps/app-parts";
import { AppGallery } from "@/components/apps/app-previews";
import { useApp, useAppAction } from "@/lib/apps";
import { useBreadcrumbTitle } from "@/lib/breadcrumbs";
import { useSession } from "@/lib/session";

/** One label/value line in the listing's side column. */
function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-xs font-semibold text-fg">{label}</dt>
      <dd className="text-sm text-fg-muted">{children}</dd>
    </div>
  );
}

/** A row in the details table under the description. */
function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-2 border-t border-border py-4 sm:grid-cols-[10rem_1fr]">
      <dt className="text-sm font-semibold text-fg">{label}</dt>
      <dd className="text-sm text-fg-muted">{children}</dd>
    </div>
  );
}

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
  const category = APP_CATEGORY_LABELS[app.category];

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
      <Link
        href="/admin/apps/store"
        className="inline-flex w-fit items-center gap-1.5 text-sm text-fg-muted hover:text-fg"
      >
        <ArrowLeft aria-hidden className="size-4" /> App Store
      </Link>

      <div className="grid items-start gap-8 lg:grid-cols-[18rem_1fr]">
        {/* Side column: who makes it, what it costs, Install. Sticks while you read. */}
        <aside className="flex flex-col gap-5 rounded-2xl border border-border bg-surface p-6 lg:sticky lg:top-[calc(var(--cf-topbar-height)+1.5rem)]">
          <div className="flex items-center gap-3">
            <AppIcon appKey={app.key} size="lg" />
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-tight text-fg">{app.name}</h1>
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-medium text-fg-muted">
                <BadgeCheck aria-hidden className="size-3.5 text-fg" /> Made by ShopsYard
              </p>
            </div>
          </div>

          <p className="flex items-center gap-2 rounded-xl border border-border bg-surface-sunken px-4 py-3 text-sm font-medium text-fg">
            <Check aria-hidden className="size-4 shrink-0" /> Included in your ShopsYard plan
          </p>

          {app.installed ? (
            <Button asChild className="w-full">
              <Link href={`/admin/apps/${app.key}`}>Open app</Link>
            </Button>
          ) : canInstall ? (
            <Button onClick={install} loading={action.isPending} className="w-full">
              Install
            </Button>
          ) : null}
          {app.installed && (
            <p className="-mt-2 flex items-center justify-center gap-1.5 text-xs text-success">
              <Check aria-hidden className="size-3.5" />
              Installed{app.installed_at ? ` ${formatDay(app.installed_at)}` : ""}
            </p>
          )}

          <dl className="flex flex-col gap-4 border-t border-border pt-4">
            <Fact label="Category">{category}</Fact>
            <Fact label="Developer">ShopsYard</Fact>
            <Fact label="Setup">Works straight away. No code needed.</Fact>
          </dl>
        </aside>

        <div className="flex min-w-0 flex-col gap-6">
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

          <AppGallery appKey={app.key} />

          <section aria-labelledby="about-app" className="flex flex-col gap-4">
            <h2 id="about-app" className="text-xl font-semibold tracking-tight text-fg">
              {app.tagline}
            </h2>
            <p className="text-sm leading-6 text-fg-muted">{app.description}</p>
            <ul className="grid gap-x-8 sm:grid-cols-2">
              {app.features.map((f) => (
                <li key={f} className="flex gap-3 border-t border-border py-3 text-sm text-fg">
                  <Check aria-hidden className="mt-0.5 size-4 shrink-0 text-fg" />
                  {f}
                </li>
              ))}
            </ul>
          </section>

          <dl className="flex flex-col border-b border-border">
            <DetailRow label="What it can do in your store">
              <ul className="flex flex-col gap-2">
                {app.access.map((a) => (
                  <li key={a} className="flex gap-2">
                    <ShieldCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
                    {a}
                  </li>
                ))}
              </ul>
            </DetailRow>
            <DetailRow label="Pricing">
              Included in every ShopsYard plan. No separate subscription.
            </DetailRow>
            <DetailRow label="Uninstalling">
              Uninstall any time from the app&apos;s menu. Its settings and data are kept for 30
              days in case you change your mind.
            </DetailRow>
          </dl>
        </div>
      </div>
    </div>
  );
}
