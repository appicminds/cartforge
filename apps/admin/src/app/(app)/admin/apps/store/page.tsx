"use client";

import Link from "next/link";
import { ArrowRight, BadgeCheck, Check, Palette, Receipt, ShieldCheck } from "lucide-react";
import { APP_CATEGORY_LABELS, type StoreAppView } from "@cartforge/types";
import { Alert, Badge, Skeleton } from "@cartforge/ui";
import { AppIcon } from "@/components/apps/app-parts";
import { AppCardPreview } from "@/components/apps/app-previews";
import { useApps } from "@/lib/apps";
import { useBreadcrumbTitle } from "@/lib/breadcrumbs";

/** One app in the grid: its preview on top, then icon, name, price line and what it does. */
function AppCard({ app }: { app: StoreAppView }) {
  return (
    <li>
      <Link
        href={`/admin/apps/store/${app.key}`}
        className="group flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-surface transition duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-lg focus-visible:outline-2 focus-visible:outline-focus"
      >
        <AppCardPreview appKey={app.key} />
        <span className="flex flex-1 flex-col gap-3 p-5">
          <span className="flex items-start gap-3">
            <AppIcon appKey={app.key} size="md" />
            <span className="min-w-0 flex-1">
              <span className="block font-semibold text-fg">{app.name}</span>
              <span className="block text-xs text-fg-muted">Included in your plan</span>
            </span>
            {app.installed && (
              <Badge tone="success">
                <Check aria-hidden className="size-3" /> Installed
              </Badge>
            )}
          </span>
          <span className="text-sm text-fg-muted">{app.tagline}</span>
          <span className="mt-auto flex items-center justify-between gap-2 pt-1">
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-fg-muted">
              <BadgeCheck aria-hidden className="size-3.5 text-fg" /> Made by ShopsYard
            </span>
            <span className="inline-flex items-center gap-1 text-sm font-medium text-fg">
              {app.installed ? "Open" : "View"}
              <ArrowRight
                aria-hidden
                className="size-4 transition-transform group-hover:translate-x-0.5"
              />
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}

const PROMISES = [
  {
    icon: Receipt,
    title: "No extra subscriptions",
    text: "Every app is part of your ShopsYard plan. Nothing to add to your bill.",
  },
  {
    icon: Palette,
    title: "Fits your theme",
    text: "Apps use your theme's colours and fonts, and add blocks you place in the editor.",
  },
  {
    icon: ShieldCheck,
    title: "Built and run by ShopsYard",
    text: "No outside developers. Each app shows exactly what it can do in your store.",
  },
];

/** Admin → Apps → App Store: every app ShopsYard offers. */
export default function AppStorePage() {
  const list = useApps();
  useBreadcrumbTitle("App Store");
  const apps = list.data ?? [];
  const categories = [...new Set(apps.map((a) => a.category))];

  return (
    <div className="flex flex-col gap-8">
      <section
        aria-labelledby="app-store-title"
        className="relative overflow-hidden rounded-2xl bg-nav-bg px-6 py-10 text-fg-inverse sm:px-10 sm:py-14"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,rgb(255_255_255/0.10),transparent_60%)]"
        />
        <div className="relative flex max-w-xl flex-col gap-3">
          <span className="text-[11px] font-medium uppercase tracking-[0.18em] text-nav-fg">
            ShopsYard apps
          </span>
          <h1 id="app-store-title" className="text-3xl font-semibold tracking-tight sm:text-4xl">
            App Store
          </h1>
          <p className="text-sm leading-6 text-nav-fg sm:text-base">
            Made by ShopsYard and included in your plan. Install an app and it works straight away,
            no code needed.
          </p>
          <ul className="mt-1 flex flex-wrap gap-2 text-xs font-medium">
            {["Included in your plan", "Installs in one click", "Uninstall any time"].map((t) => (
              <li
                key={t}
                className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1 text-white/85"
              >
                <Check aria-hidden className="size-3.5" /> {t}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {list.isError ? (
        <Alert tone="danger" title="Couldn't load the App Store">
          {list.error.message}
        </Alert>
      ) : !list.data ? (
        <Skeleton className="h-72 w-full" />
      ) : (
        <section aria-labelledby="all-apps" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="all-apps" className="text-lg font-semibold text-fg">
              All apps
            </h2>
            <p className="text-sm text-fg-muted">
              {apps.length} {apps.length === 1 ? "app" : "apps"} ·{" "}
              {categories.map((c) => APP_CATEGORY_LABELS[c]).join(", ")}
            </p>
          </div>
          <ul aria-label="Apps" className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {apps.map((a) => (
              <AppCard key={a.key} app={a} />
            ))}
          </ul>
        </section>
      )}

      <section
        aria-labelledby="app-promise"
        className="grid gap-8 rounded-2xl border border-border bg-surface p-8 lg:grid-cols-[1fr_2fr]"
      >
        <div className="flex flex-col gap-2">
          <h2 id="app-promise" className="text-lg font-semibold text-fg">
            One plan, every app
          </h2>
          <p className="text-sm text-fg-muted">
            Other platforms charge a monthly fee for each app. On ShopsYard, apps come with your
            store.
          </p>
        </div>
        <ul className="grid gap-5 sm:grid-cols-3">
          {PROMISES.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex flex-col gap-2">
              <span
                aria-hidden
                className="flex size-9 items-center justify-center rounded-full border border-border text-fg"
              >
                <Icon className="size-4" />
              </span>
              <span className="text-sm font-semibold text-fg">{title}</span>
              <span className="text-sm text-fg-muted">{text}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
