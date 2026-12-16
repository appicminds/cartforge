"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState, type ReactNode } from "react";
import {
  Camera,
  CheckCheck,
  Inbox,
  Paintbrush,
  Percent,
  Send,
  ShoppingBag,
  Star,
  Upload,
} from "lucide-react";
import { formatMoney } from "@cartforge/validation";
import { PERMISSIONS, type ReviewsDashboard } from "@cartforge/types";
import { Alert, Button, Card, CardBody, CardHeader, cn, Input, Skeleton } from "@cartforge/ui";
import { useQuestions, useReviews, useReviewsDashboard } from "@/lib/reviews";
import { useSession } from "@/lib/session";
import { GettingStarted, ShowGettingStarted } from "./getting-started";
import { ReviewsOn } from "./reviews-on";
import { QuestionCard } from "./questions";
import { ReviewCard } from "./review-card";
import { UsageMeter } from "./usage-meter";
import { Stars, formatRating } from "./stars";

const DAY = 86_400_000;
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const lastDays = (n: number) => {
  const today = new Date();
  return { from: isoDay(new Date(today.getTime() - (n - 1) * DAY)), to: isoDay(today) };
};
const dayFmt = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });
const showDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`));

type Preset = "30" | "90" | "custom";

const greeting = (hour: number) =>
  hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

/** Apps → Reviews → Dashboard (layout from the design reference, ShopsYard look). */
export function ReviewsDashboardView() {
  const { user, can } = useSession();
  const [preset, setPreset] = useState<Preset>("30");
  const [range, setRange] = useState(() => lastDays(30));
  const [custom, setCustom] = useState(range);
  const q = useReviewsDashboard(range);
  const d = q.data;
  const canModerate = can(PERMISSIONS.REVIEWS_MODERATE);
  const router = useRouter();
  const pathname = usePathname();
  const welcome = useSearchParams().get("welcome") === "1";

  const pick = (p: Preset) => {
    setPreset(p);
    if (p !== "custom") setRange(lastDays(Number(p)));
  };
  const customError =
    preset === "custom" && custom.from && custom.to && custom.from > custom.to
      ? "The start date is after the end date"
      : undefined;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-fg">
            {greeting(new Date().getHours())}, {user.name.split(" ")[0]}
          </h2>
          <p className="text-sm text-fg-muted">
            How reviews are doing from {showDay(range.from)} to {showDay(range.to)}.
          </p>
        </div>
        <div role="group" aria-label="Period" className="flex flex-wrap gap-2">
          {(
            [
              ["30", "Last 30 days"],
              ["90", "Last 90 days"],
              ["custom", "Custom"],
            ] as const
          ).map(([p, label]) => (
            <Button
              key={p}
              size="sm"
              variant={preset === p ? "primary" : "secondary"}
              aria-pressed={preset === p}
              onClick={() => pick(p)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>

      {preset === "custom" && (
        <form
          className="flex flex-wrap items-end gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!customError && custom.from && custom.to) setRange(custom);
          }}
        >
          <DateField
            label="From"
            value={custom.from}
            onChange={(v) => setCustom((c) => ({ ...c, from: v }))}
          />
          <DateField
            label="To"
            value={custom.to}
            onChange={(v) => setCustom((c) => ({ ...c, to: v }))}
          />
          <Button type="submit" size="sm" disabled={Boolean(customError)}>
            Apply
          </Button>
          {customError && (
            <p role="alert" className="w-full text-sm text-danger">
              {customError}
            </p>
          )}
        </form>
      )}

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
            {welcome && <ReviewsOn onDone={() => router.replace(pathname)} />}
            {d && !d.setup.hidden && <GettingStarted setup={d.setup} />}
            {d && d.setup.hidden && d.setup.steps.some((s) => s.state === "todo") && (
              <ShowGettingStarted />
            )}
            <TileGroup title="At a glance">
              <Tile icon={<Send />} label="Requests sent" value={d?.requests.sent} />
              <Tile
                icon={<Percent />}
                label="Response rate"
                value={
                  d === undefined
                    ? undefined
                    : d.requests.response_rate === null
                      ? "–"
                      : `${Math.round(d.requests.response_rate * 100)}%`
                }
                bar={d?.requests.response_rate ?? undefined}
              />
              <Tile icon={<Star />} label="Reviews collected" value={d?.reviews.collected} />
              <Tile icon={<Camera />} label="With photos or video" value={d?.reviews.with_media} />
              <Tile
                icon={<ShoppingBag />}
                label="Sales from review emails"
                value={d && formatMoney(d.emails.sales.amount_minor, d.emails.sales.currency)}
                note={
                  d &&
                  `${d.emails.sales.orders} order${d.emails.sales.orders === 1 ? "" : "s"} within 7 days of a click`
                }
              />
            </TileGroup>
            {d && d.requests.sent + d.requests.reminders > 0 && (
              <p className="-mt-3 text-sm text-fg-muted">
                Review emails: {pct(d.emails.open_rate)} opened, {pct(d.emails.click_rate)} clicked.
              </p>
            )}
            {d && d.requests.scheduled > 0 && (
              <p className="-mt-3 text-sm text-fg-muted">
                {d.requests.scheduled} request{d.requests.scheduled === 1 ? " is" : "s are"}{" "}
                scheduled to go out.
              </p>
            )}
            <PendingReviews
              count={d?.stats.counts.pending}
              canModerate={canModerate}
              empty={d ? isNewStore(d) : false}
            />
            <UnansweredQuestions canModerate={canModerate} />
          </div>

          <aside className="flex flex-col gap-6" aria-label="Rating, emails and shortcuts">
            <RatingCard d={d} />
            <UsageMeter compact />
            <Card>
              <CardHeader title="Shortcuts" />
              <CardBody className="flex flex-col gap-1 pt-0">
                <Shortcut href="/admin/apps/reviews/reviews" icon={<Upload />}>
                  Import reviews from another app
                </Shortcut>
                <Shortcut href="/admin/apps/reviews/settings" icon={<Send />}>
                  Review request timing
                </Shortcut>
                <Shortcut href="/admin/apps/reviews/settings/branding" icon={<Paintbrush />}>
                  Star and brand colours
                </Shortcut>
                <Shortcut href="/admin/online-store" icon={<Inbox />}>
                  Place review widgets in your theme
                </Shortcut>
              </CardBody>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}

const isNewStore = (d: ReviewsDashboard) =>
  Object.values(d.stats.counts).every((n) => n === 0) && d.requests.scheduled === 0;

function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1 text-sm font-medium text-fg">
      {label}
      <Input
        type="date"
        value={value}
        max={isoDay(new Date())}
        onChange={(e) => onChange(e.target.value)}
        className="w-44"
      />
    </label>
  );
}

const pct = (r: number | null) => (r === null ? "–" : `${Math.round(r * 100)}%`);

function TileGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-fg">{title}</h3>
      <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">{children}</ul>
    </section>
  );
}

function Tile({
  icon,
  label,
  value,
  bar,
  note,
}: {
  icon: ReactNode;
  label: string;
  value: number | string | undefined;
  /** 0–1: a progress bar under the figure. */
  bar?: number;
  /** A short line under the figure. */
  note?: string;
}) {
  return (
    <li className="flex flex-col gap-2 rounded-xl border border-border bg-surface p-4 shadow-card">
      <span className="flex items-center gap-2 text-sm text-fg-muted [&_svg]:size-4">
        <span aria-hidden>{icon}</span>
        {label}
      </span>
      {value === undefined ? (
        <Skeleton className="h-7 w-16" />
      ) : (
        <span className="text-2xl font-semibold tabular-nums text-fg">{value}</span>
      )}
      {note && <span className="text-xs text-fg-muted">{note}</span>}
      {bar !== undefined && (
        <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-surface-sunken">
          <span
            className="block h-full rounded-full bg-primary"
            style={{ width: `${Math.round(bar * 100)}%` }}
          />
        </span>
      )}
    </li>
  );
}

function RatingCard({ d }: { d: ReviewsDashboard | undefined }) {
  const stats = d?.stats;
  const max = Math.max(1, ...(stats?.by_rating ?? [0]));
  return (
    <Card>
      <CardHeader title="Average rating" />
      <CardBody className="flex flex-col gap-4 pt-0">
        {!stats ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <>
            <div className="flex items-end gap-2">
              <span className="text-3xl font-semibold tabular-nums text-fg">
                {stats.published ? formatRating(Number(stats.average.toFixed(1))) : "–"}
              </span>
              <span className="pb-1 text-sm text-fg-muted">out of 5</span>
            </div>
            <Stars rating={stats.average} size="md" />
            <p className="text-sm text-fg-muted">
              Based on {stats.published} published review{stats.published === 1 ? "" : "s"}
            </p>
            <ul aria-label="Reviews by rating" className="space-y-1.5">
              {[5, 4, 3, 2, 1].map((n) => {
                const count = stats.by_rating[n - 1]!;
                return (
                  <li key={n} className="flex items-center gap-2 text-sm">
                    <span className="w-6 shrink-0 text-fg-muted">{n}★</span>
                    <span
                      aria-hidden
                      className="h-2 flex-1 overflow-hidden rounded-full bg-surface-sunken"
                    >
                      <span
                        className="block h-full rounded-full bg-rating"
                        style={{ width: `${(count / max) * 100}%` }}
                      />
                    </span>
                    <span className="w-8 shrink-0 text-right tabular-nums text-fg">
                      <span className="sr-only">{`${n} star${n === 1 ? "" : "s"}: `}</span>
                      {count}
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </CardBody>
    </Card>
  );
}

function Shortcut({ href, icon, children }: { href: string; icon: ReactNode; children: string }) {
  return (
    <Link
      href={href}
      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-fg hover:bg-surface-sunken [&_svg]:size-4 [&_svg]:text-fg-muted"
    >
      <span aria-hidden>{icon}</span>
      {children}
    </Link>
  );
}

/** The newest reviews waiting for approval, with the same actions as the Reviews tab. */
function PendingReviews({
  count,
  canModerate,
  empty,
}: {
  count: number | undefined;
  canModerate: boolean;
  empty: boolean;
}) {
  const q = useReviews({ status: "pending", page: 1, page_size: 5, sort: "newest" });
  const rows = q.data?.data ?? [];
  return (
    <Card>
      <CardHeader
        title={count === undefined ? "Pending reviews" : `Pending reviews (${count})`}
        description="Reviews waiting for your approval before they show in your store."
        actions={
          count ? (
            <Button asChild size="sm" variant="secondary">
              <Link href="/admin/apps/reviews/reviews">See all</Link>
            </Button>
          ) : undefined
        }
      />
      {q.isPending ? (
        <CardBody>
          <Skeleton className="h-24 w-full" />
        </CardBody>
      ) : rows.length ? (
        <div className="border-t border-border">
          {rows.map((r) => (
            <ReviewCard key={r.id} review={r} canModerate={canModerate} />
          ))}
        </div>
      ) : (
        <CardBody>
          <div className={cn("flex flex-col items-center gap-2 py-6 text-center")}>
            <CheckCheck aria-hidden className="size-8 text-success" />
            <p className="font-medium text-fg">
              {empty ? "No reviews yet" : "You're all caught up"}
            </p>
            <p className="max-w-sm text-sm text-fg-muted">
              {empty
                ? "Reviews arrive here once customers answer your review requests. You can also import reviews from another app or add one yourself."
                : "No reviews are waiting for approval."}
            </p>
            {empty && (
              <Button asChild size="sm" variant="secondary">
                <Link href="/admin/apps/reviews/reviews">Import or add reviews</Link>
              </Button>
            )}
          </div>
        </CardBody>
      )}
    </Card>
  );
}

/** Questions waiting for an answer; shown only when there are some. */
function UnansweredQuestions({ canModerate }: { canModerate: boolean }) {
  const q = useQuestions({ status: "pending", page: 1, page_size: 3 });
  const count = q.data?.counts.pending ?? 0;
  if (!count) return null;
  return (
    <Card>
      <CardHeader
        title={`Unanswered questions (${count})`}
        description="Shoppers asked about your products. Your answer shows on the product page."
        actions={
          <Button asChild size="sm" variant="secondary">
            <Link href="/admin/apps/reviews/questions">See all</Link>
          </Button>
        }
      />
      <div className="divide-y divide-border border-t border-border">
        {q.data!.data.map((r) => (
          <QuestionCard key={r.id} question={r} canModerate={canModerate} />
        ))}
      </div>
    </Card>
  );
}
