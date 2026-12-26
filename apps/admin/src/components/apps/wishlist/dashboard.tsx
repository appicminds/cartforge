"use client";

import Link from "next/link";
import { Bell, Heart, Mail, Settings } from "lucide-react";
import { formatMoney } from "@cartforge/validation";
import type { WishlistDashboard } from "@cartforge/types";
import { Alert, Button, Card, CardBody, CardHeader, Skeleton } from "@cartforge/ui";
import { useRefreshWishlist, useWishlistDashboard } from "@/lib/wishlist";
import { PeriodHeader, Shortcut, usePeriod, WeekCard } from "../dashboard-parts";
import { KpiStrip, type Kpi } from "../kpi-strip";
import { SetupChecklist, ShowGettingStarted } from "../reviews/getting-started";
import { StockBadge } from "./most-wanted";

const BASE = "/admin/apps/wishlist";

const STEP_LINKS: Record<string, { href: string; hint: string }> = {
  heart: { href: `${BASE}/settings`, hint: "On product cards, the product page and the header." },
  look: { href: `${BASE}/settings`, hint: "The heart takes your theme's colours." },
  emails: {
    href: `${BASE}/emails`,
    hint: "Back in stock, price drop, low stock and a reminder.",
  },
  test_email: { href: `${BASE}/emails`, hint: "See what shoppers get, in your store's look." },
};

const num = new Intl.NumberFormat("en");

function kpis(d: WishlistDashboard): Kpi[] {
  const m = d.metrics;
  return [
    {
      key: "saves",
      label: "Saves",
      ...m.saves,
      format: (n) => num.format(n),
      chartTitle: "Saves per day",
    },
    {
      key: "requests",
      label: "Notify me requests",
      ...m.requests,
      format: (n) => num.format(n),
      chartTitle: "Notify me requests per day",
    },
    {
      key: "emails",
      label: "Emails sent",
      ...m.emails_sent,
      format: (n) => num.format(n),
      chartTitle: "Emails sent per day",
    },
    {
      key: "clicks",
      label: "Click rate",
      ...m.click_rate,
      change: "pts",
      format: (n) => `${n.toFixed(1)}%`,
      chartTitle: "Click rate per day",
    },
    {
      key: "sales",
      label: "Sales from emails",
      ...m.sales_minor,
      format: (n) => formatMoney(n, d.currency),
      chartTitle: "Sales from emails per day",
    },
  ];
}

/** Apps → Wishlist → Dashboard: the Reviews and Popups layout and parts, with Wishlist's figures. */
export function WishlistDashboardView() {
  const period = usePeriod();
  const q = useWishlistDashboard(period.range);
  const refresh = useRefreshWishlist();
  const d = q.data;

  return (
    <div className="flex flex-col gap-6">
      <PeriodHeader period={period} what="What shoppers want" />
      {q.isError ? (
        <Alert
          tone="danger"
          title="Couldn't load the dashboard"
          action={
            <Button size="sm" variant="secondary" onClick={() => q.refetch()}>
              Retry
            </Button>
          }
        >
          {q.error.message}
        </Alert>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="flex min-w-0 flex-col gap-6" aria-busy={q.isFetching}>
            {d && !d.setup.hidden && (
              <SetupChecklist
                appKey="wishlist"
                steps={d.setup.steps}
                links={STEP_LINKS}
                intro="A few steps to let shoppers save what they love and hear when it's back."
                doneText="You're all set. Saves and requests will keep coming in."
                onSaved={refresh}
              />
            )}
            {d && d.setup.hidden && d.setup.steps.some((s) => s.state === "todo") && (
              <ShowGettingStarted appKey="wishlist" onSaved={refresh} />
            )}
            <KpiStrip kpis={d && kpis(d)} from={d?.from.slice(0, 10)} defaultKey="saves" />
            {d && d.metrics.emails_sent.value > 0 && (
              <p className="-mt-3 text-sm text-fg-muted">
                {d.open_rate.toFixed(1)}% of this period&apos;s emails were opened.
              </p>
            )}
            <TopWanted d={d} />
          </div>

          <aside className="flex flex-col gap-6" aria-label="This week, emails and shortcuts">
            <WeekCard title="New saves" week={d?.week} />
            <EmailsCard d={d} />
            <Card>
              <CardHeader title="Shortcuts" />
              <CardBody className="flex flex-col gap-1 pt-0">
                <Shortcut href={`${BASE}/most-wanted?filter=sold_out`} icon={<Bell />}>
                  Sold out and wanted
                </Shortcut>
                <Shortcut href={`${BASE}/requests`} icon={<Heart />}>
                  Back-in-stock requests
                </Shortcut>
                <Shortcut href={`${BASE}/emails`} icon={<Mail />}>
                  Emails shoppers get
                </Shortcut>
                <Shortcut href={`${BASE}/settings`} icon={<Settings />}>
                  Heart and Notify me
                </Shortcut>
              </CardBody>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}

const PLAN_NAMES: Record<string, string> = {
  trial: "Free",
  starter: "Starter",
  growth: "Growth",
  scale: "Scale",
};
const dayFmt = new Intl.DateTimeFormat("en", { day: "numeric", month: "long", timeZone: "UTC" });

/** This month's emails against the plan's allowance (back-in-stock emails don't count). */
function EmailsCard({ d }: { d: WishlistDashboard | undefined }) {
  const u = d?.usage;
  return (
    <Card>
      <CardHeader title="Emails this month" />
      <CardBody className="flex flex-col gap-3 pt-0">
        {!u ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <>
            <p className="text-sm text-fg">
              <span className="text-3xl font-semibold tabular-nums">{num.format(u.used)}</span>{" "}
              <span className="text-fg-muted">of {num.format(u.allowance)}</span>
            </p>
            <span
              role="progressbar"
              aria-label="Emails this month"
              aria-valuemin={0}
              aria-valuemax={u.allowance}
              aria-valuenow={u.used}
              className="h-1.5 overflow-hidden rounded-full bg-surface-sunken"
            >
              <span
                className="block h-full rounded-full bg-primary"
                style={{ width: `${Math.min(100, (u.used / Math.max(1, u.allowance)) * 100)}%` }}
              />
            </span>
            <p className="text-xs text-fg-muted">
              Price drop, low stock and reminder emails on your {PLAN_NAMES[u.plan] ?? u.plan} plan.
              Back-in-stock emails are unlimited. Starts again on{" "}
              {dayFmt.format(new Date(u.resets_at))}.
            </p>
          </>
        )}
      </CardBody>
    </Card>
  );
}

function TopWanted({ d }: { d: WishlistDashboard | undefined }) {
  const rows = d?.most_wanted ?? [];
  return (
    <Card>
      <CardHeader
        title="Most wanted"
        description="Saved or waited for the most, all time."
        actions={
          <Button asChild size="sm" variant="secondary">
            <Link href={`${BASE}/most-wanted`}>See all</Link>
          </Button>
        }
      />
      {!d ? (
        <CardBody>
          <Skeleton className="h-24 w-full" />
        </CardBody>
      ) : rows.length ? (
        <ul className="divide-y divide-border border-t border-border">
          {rows.map((p) => (
            <li key={p.product_id}>
              <Link
                href={`/admin/products/${p.product_id}`}
                className="flex items-center gap-3 px-4 py-3 hover:bg-surface-sunken"
              >
                {p.image_url ? (
                  <img
                    src={p.image_url}
                    alt=""
                    className="size-10 shrink-0 rounded-md border border-border object-cover"
                  />
                ) : (
                  <span className="size-10 shrink-0 rounded-md border border-border bg-surface-sunken" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-fg">{p.title}</span>
                  <span className="block text-xs text-fg-muted">
                    {num.format(p.saves)} save{p.saves === 1 ? "" : "s"}
                    {p.waiting > 0 && ` · ${num.format(p.waiting)} waiting`}
                  </span>
                </span>
                <StockBadge p={p} />
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <CardBody>
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <p className="font-medium text-fg">Nothing saved yet</p>
            <p className="max-w-sm text-sm text-fg-muted">
              When shoppers tap the heart or ask to hear when a size is back, their favourites show
              up here.
            </p>
            <Button asChild size="sm" variant="secondary">
              <Link href={`${BASE}/settings`}>Check the heart</Link>
            </Button>
          </div>
        </CardBody>
      )}
    </Card>
  );
}
