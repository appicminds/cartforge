"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button, Card, CardBody, CardHeader, Input, Skeleton } from "@cartforge/ui";
import { useSession } from "@/lib/session";

/** Parts every app's Dashboard shares (docs/APPS.md §7.1). */

const DAY = 86_400_000;
export const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const lastDays = (n: number) => {
  const today = new Date();
  return { from: isoDay(new Date(today.getTime() - (n - 1) * DAY)), to: isoDay(today) };
};
const dayFmt = new Intl.DateTimeFormat("en", { day: "numeric", month: "short", year: "numeric" });
const showDay = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`));
const greeting = (hour: number) =>
  hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

type Preset = "30" | "90" | "custom";

/** The period the Dashboard shows: last 30 days, last 90 days or custom dates. */
export function usePeriod() {
  const [preset, setPreset] = useState<Preset>("30");
  const [range, setRange] = useState(() => lastDays(30));
  const [custom, setCustom] = useState(range);
  return { preset, setPreset, range, setRange, custom, setCustom };
}

/** "Good afternoon, Olivia", what the period is, and the period buttons. */
export function PeriodHeader({
  period,
  what,
}: {
  period: ReturnType<typeof usePeriod>;
  /** "How your forms are doing" */
  what: string;
}) {
  const { user } = useSession();
  const { preset, setPreset, range, setRange, custom, setCustom } = period;
  const pick = (p: Preset) => {
    setPreset(p);
    if (p !== "custom") setRange(lastDays(Number(p)));
  };
  const customError =
    preset === "custom" && custom.from && custom.to && custom.from > custom.to
      ? "The start date is after the end date"
      : undefined;
  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold text-fg">
            {greeting(new Date().getHours())}, {user.name.split(" ")[0]}
          </h2>
          <p className="text-sm text-fg-muted">
            {what} from {showDay(range.from)} to {showDay(range.to)}.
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
          {(["from", "to"] as const).map((k) => (
            <label key={k} className="flex flex-col gap-1 text-sm font-medium text-fg">
              {k === "from" ? "From" : "To"}
              <Input
                type="date"
                value={custom[k]}
                max={isoDay(new Date())}
                onChange={(e) => setCustom((c) => ({ ...c, [k]: e.target.value }))}
                className="w-44"
              />
            </label>
          ))}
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
    </>
  );
}

export function Shortcut({
  href,
  icon,
  children,
}: {
  href: string;
  icon: ReactNode;
  children: string;
}) {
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

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** "N this week" with a bar per day, today last (every app dashboard's side column). */
export function WeekCard({ title, week }: { title: string; week: number[] | undefined }) {
  const total = week?.reduce((a, b) => a + b, 0) ?? 0;
  const max = Math.max(1, ...(week ?? [0]));
  const today = new Date().getDay();
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody className="flex flex-col gap-3 pt-0">
        {!week ? (
          <Skeleton className="h-28 w-full" />
        ) : (
          <>
            <p className="flex items-end gap-2">
              <span className="text-3xl font-semibold tabular-nums text-fg">{total}</span>
              <span className="pb-1 text-sm text-fg-muted">this week</span>
            </p>
            <ul aria-label={`${title} by day`} className="flex h-20 items-end gap-1.5">
              {week.map((n, i) => {
                const day = i === week.length - 1 ? "Today" : weekdays[(today - 6 + i + 7) % 7]!;
                return (
                  <li
                    key={i}
                    className="flex h-full flex-1 flex-col items-center justify-end gap-1"
                  >
                    <span
                      aria-hidden
                      className={`w-full rounded-sm ${i === week.length - 1 ? "bg-primary" : "bg-primary/25"}`}
                      style={{ height: `${Math.max(4, (n / max) * 100)}%` }}
                    />
                    <span className="text-[10px] text-fg-muted">
                      <span className="sr-only">{`${n} on `}</span>
                      {day}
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
