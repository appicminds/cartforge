"use client";

import { useEffect, useRef, useState, type ComponentType } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Camera,
  ChartNoAxesColumn,
  Check,
  Gift,
  Mail,
  MessageCircle,
  Palette,
  Receipt,
  Search,
  ShieldCheck,
  Star,
  Tag,
  Truck,
} from "lucide-react";
import type { StoreAppView } from "@cartforge/types";
import { Alert, Badge, Skeleton } from "@cartforge/ui";
import { AppIcon } from "@/components/apps/app-parts";
import { useApps } from "@/lib/apps";
import { useBreadcrumbTitle } from "@/lib/breadcrumbs";

type Tile = { icon: ComponentType<{ className?: string }>; tone: keyof typeof TONES };

const TONES = {
  amber: "bg-[linear-gradient(145deg,#fcd34d,#f59e0b)] text-white",
  ember: "bg-[linear-gradient(145deg,#fb923c,#c2410c)] text-white",
  peach: "bg-[linear-gradient(145deg,#fed7aa,#fb923c)] text-white",
  glow: "bg-[linear-gradient(145deg,#fcd34d,#ea580c)] text-white",
  ink: "bg-[linear-gradient(145deg,#1f2937,#0b0c10)] text-white",
  inkGold: "bg-[linear-gradient(145deg,#374151,#111214)] text-amber-400",
  paper: "bg-[linear-gradient(145deg,#ffffff,#f6f2ee)] text-primary ring-1 ring-black/5",
  paperInk: "bg-[linear-gradient(145deg,#ffffff,#f6f2ee)] text-fg ring-1 ring-black/5",
};

/** The hero's tilted wall of tiles, column by column; each column starts a little higher. */
const COLUMNS: Tile[][] = [
  [
    { icon: Gift, tone: "peach" },
    { icon: Star, tone: "paper" },
    { icon: Truck, tone: "ink" },
  ],
  [
    { icon: Mail, tone: "ember" },
    { icon: Tag, tone: "paperInk" },
    { icon: ChartNoAxesColumn, tone: "glow" },
    { icon: Camera, tone: "paper" },
  ],
  [
    { icon: Star, tone: "amber" },
    { icon: MessageCircle, tone: "inkGold" },
    { icon: Camera, tone: "paper" },
    { icon: Mail, tone: "ember" },
  ],
  [
    { icon: Tag, tone: "paperInk" },
    { icon: Gift, tone: "peach" },
    { icon: Star, tone: "amber" },
    { icon: Truck, tone: "ink" },
  ],
];
const TILE = 92;
const STEP = TILE + 24;
const STAGGER = [186, 130, 74, 18];

/** Decorative only: same-size app tiles falling in from the top-right corner. */
function TileWall() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-y-0 right-0 hidden w-[40rem] overflow-hidden [mask-image:linear-gradient(90deg,transparent,#000_22%)] md:block"
    >
      <div className="absolute -top-[150px] left-[250px] h-[620px] w-[560px] -rotate-[24deg]">
        {COLUMNS.map((col, ci) =>
          col.map(({ icon: Icon, tone }, ri) => (
            <span
              key={`${ci}-${ri}`}
              className={`absolute flex items-center justify-center rounded-3xl shadow-[0_24px_40px_-22px_rgb(120_45_10/0.5),inset_0_1px_0_rgb(255_255_255/0.5)] ${TONES[tone]}`}
              style={{
                left: ci * STEP,
                top: (STAGGER[ci] ?? 0) + ri * STEP,
                width: TILE,
                height: TILE,
              }}
            >
              <Icon className="size-10" />
            </span>
          )),
        )}
      </div>
    </div>
  );
}

/** Why ShopsYard apps: true of every app, not just one. */
const PROMISES = [
  {
    icon: Receipt,
    tone: "ember",
    eyebrow: "One subscription",
    title: "No extra app bills",
    text: "Every app is part of your ShopsYard plan. Nothing new is added to your bill.",
  },
  {
    icon: Palette,
    tone: "amber",
    eyebrow: "No code",
    title: "Fits your theme",
    text: "Apps use your theme's colours and fonts. Place their blocks in the theme editor.",
  },
  {
    icon: ShieldCheck,
    tone: "ink",
    eyebrow: "Made by ShopsYard",
    title: "Safe for your store",
    text: "No outside developers. Each app shows exactly what it can see and change.",
  },
] as const;

/** One app in the list: icon, name, one line on what it does, and Open or View. */
function AppRow({ app }: { app: StoreAppView }) {
  return (
    <li>
      <Link
        href={`/admin/apps/store/${app.key}`}
        className="group flex h-full items-center gap-4 rounded-2xl border border-border bg-surface p-4 transition duration-200 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-lg focus-visible:outline-2 focus-visible:outline-focus"
      >
        <AppIcon appKey={app.key} size="md" />
        <span className="min-w-0 flex-1">
          <span className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold text-fg" title={app.name}>
              {app.name}
            </span>
            {app.installed && (
              <Badge tone="success">
                <Check aria-hidden className="size-3" /> Installed
              </Badge>
            )}
          </span>
          <span className="mt-0.5 block text-sm text-fg-muted">{app.tagline}</span>
        </span>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-sunken px-4 py-1.5 text-sm font-semibold text-fg">
          {app.installed ? "Open" : "View"}
          <ArrowRight
            aria-hidden
            className="size-4 transition-transform group-hover:translate-x-0.5"
          />
        </span>
      </Link>
    </li>
  );
}

/** Admin → Apps → App Store: every app ShopsYard offers. */
export default function AppStorePage() {
  const list = useApps();
  useBreadcrumbTitle("App Store");
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);

  // "/" focuses search (unless typing in a field already).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      if (t.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(t.tagName)) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  const apps = list.data ?? [];
  const q = query.trim().toLowerCase();
  const shown = q ? apps.filter((a) => `${a.name} ${a.tagline}`.toLowerCase().includes(q)) : apps;

  return (
    // The hero runs edge to edge: it cancels the page's own padding (and the top padding
    // only when nothing, like the verify-email banner, sits above it).
    <div className="-mt-6 flex flex-col gap-8 lg:-mt-8 [&:not(:first-child)]:mt-0">
      <section
        aria-labelledby="app-store-title"
        className="relative -mx-4 overflow-hidden border-b border-[#f0e6df] bg-[#fffaf5] sm:-mx-6"
      >
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_90%_at_72%_20%,rgb(253_186_116/0.7),transparent_60%),radial-gradient(55%_85%_at_94%_85%,rgb(251_146_60/0.45),transparent_60%),radial-gradient(45%_70%_at_55%_100%,rgb(254_215_170/0.85),transparent_60%)]"
        />
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgb(17_24_39/0.07)_1px,transparent_1px)] bg-[length:16px_16px] [mask-image:linear-gradient(90deg,transparent_35%,#000_85%)]"
        />
        <TileWall />
        <div className="relative flex max-w-xl flex-col gap-3.5 px-6 py-12 sm:px-12 sm:py-16">
          <h1
            id="app-store-title"
            className="text-xs font-bold uppercase tracking-[0.14em] text-primary"
          >
            ShopsYard App Store
          </h1>
          <p className="text-4xl leading-[1.03] font-bold tracking-tight text-fg sm:text-5xl">
            Grow your store,
            <br />
            <span className="bg-[linear-gradient(90deg,#f59e0b,#ea580c_50%,#c2410c)] bg-clip-text text-transparent">
              not your bills.
            </span>
          </p>
          <p className="text-base text-fg-muted">
            Every app is made by ShopsYard and already part of your plan.
          </p>
          <label className="mt-2 flex h-12 w-full max-w-md items-center gap-2.5 rounded-xl border border-[#eadfd5] bg-surface pr-2.5 pl-4 shadow-[0_10px_24px_-16px_rgb(120_45_10/0.35)] focus-within:border-primary focus-within:ring-2 focus-within:ring-primary/20">
            <Search aria-hidden className="size-4.5 shrink-0 text-fg-muted" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search apps"
              aria-label="Search apps"
              className="min-w-0 flex-1 bg-transparent text-[15px] text-fg outline-none placeholder:text-fg-muted"
            />
            <kbd
              aria-hidden
              className="hidden rounded-md border border-border bg-surface-sunken px-1.5 text-xs font-semibold text-fg-muted sm:block"
            >
              /
            </kbd>
          </label>
          <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm font-medium text-fg-muted">
            {["Included in your plan", "One-click install"].map((t) => (
              <li key={t} className="inline-flex items-center gap-1.5">
                <Check aria-hidden className="size-3.5 text-fg" /> {t}
              </li>
            ))}
          </ul>
        </div>
      </section>

      <ul aria-label="Why ShopsYard apps" className="grid gap-4 md:grid-cols-3">
        {PROMISES.map(({ icon: Icon, tone, eyebrow, title, text }) => (
          <li
            key={title}
            className="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-5"
          >
            <span className="flex items-center gap-4">
              <span className="flex min-w-0 flex-1 flex-col gap-1">
                <span className="text-[11px] font-bold uppercase tracking-[0.12em] text-primary">
                  {eyebrow}
                </span>
                <span className="text-base font-semibold text-fg">{title}</span>
              </span>
              <span
                aria-hidden
                className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${TONES[tone]}`}
              >
                <Icon className="size-5" />
              </span>
            </span>
            <span className="text-sm text-fg-muted">{text}</span>
          </li>
        ))}
      </ul>

      {list.isError ? (
        <Alert tone="danger" title="Couldn't load the App Store">
          {list.error.message}
        </Alert>
      ) : !list.data ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <section aria-labelledby="all-apps" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="all-apps" className="text-lg font-semibold text-fg">
              All apps
            </h2>
            <p className="text-sm text-fg-muted">Included in your plan</p>
          </div>
          {shown.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-border px-4 py-8 text-center text-sm text-fg-muted">
              No apps match “{query.trim()}”.
            </p>
          ) : (
            <ul aria-label="Apps" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {shown.map((a) => (
                <AppRow key={a.key} app={a} />
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
