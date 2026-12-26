"use client";

import { useId, useState } from "react";
import { cn, Skeleton } from "@cartforge/ui";

/**
 * At a glance, as every app's Dashboard shows it (docs/APPS.md §7.1): one strip of figures,
 * each with its change against the period before and a small trend line. The chosen
 * figure opens a daily chart against the period before.
 */
export interface Kpi {
  key: string;
  label: string;
  value: number;
  previous: number | null;
  daily: number[];
  format: (n: number) => string;
  /** "pts" for rates: the change is shown in points, not percent. */
  change?: "percent" | "pts";
  /** Name of the daily chart ("New subscribers per day"). */
  chartTitle: string;
}

const dayFmt = new Intl.DateTimeFormat("en", { day: "numeric", month: "short" });

export function KpiStrip({
  title = "At a glance",
  kpis,
  from,
  defaultKey,
}: {
  title?: string;
  kpis: Kpi[] | undefined;
  /** First day of the period (YYYY-MM-DD), for the chart's dates. */
  from?: string;
  defaultKey?: string;
}) {
  const [chosen, setChosen] = useState(defaultKey);
  const tabsId = useId();
  if (!kpis)
    return (
      <section aria-label={title} className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-fg">{title}</h3>
        <Skeleton className="h-72 w-full rounded-xl" />
      </section>
    );
  const active = kpis.find((k) => k.key === chosen) ?? kpis[0]!;
  return (
    <section aria-label={title} className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-fg">{title}</h3>
      <div className="overflow-hidden rounded-xl border border-border bg-surface shadow-card">
        <div
          role="tablist"
          aria-label={title}
          className="grid grid-cols-2 divide-border sm:grid-cols-3 xl:grid-cols-5 xl:divide-x"
        >
          {kpis.map((k) => {
            const on = k.key === active.key;
            return (
              <button
                key={k.key}
                type="button"
                role="tab"
                aria-selected={on}
                aria-controls={`${tabsId}-chart`}
                onClick={() => setChosen(k.key)}
                className={cn(
                  "flex flex-col gap-1 border-b border-t-2 border-b-border p-4 text-left transition-colors",
                  on
                    ? "border-t-primary bg-primary-subtle/40"
                    : "border-t-transparent hover:bg-surface-sunken",
                )}
              >
                <span className="text-sm text-fg-muted">{k.label}</span>
                <span className="text-2xl font-semibold tabular-nums text-fg">
                  {k.format(k.value)}
                </span>
                <Change k={k} />
                <Spark values={k.daily} on={on} />
              </button>
            );
          })}
        </div>
        <div id={`${tabsId}-chart`} role="tabpanel" className="p-4">
          <Chart k={active} from={from} />
        </div>
      </div>
    </section>
  );
}

function Change({ k }: { k: Kpi }) {
  if (k.previous === null)
    return <span className="text-xs text-fg-muted">No data for the period before</span>;
  const diff =
    k.change === "pts"
      ? k.value - k.previous
      : k.previous === 0
        ? k.value === 0
          ? 0
          : null
        : ((k.value - k.previous) / k.previous) * 100;
  if (diff === null) return <span className="text-xs text-fg-muted">New this period</span>;
  const up = diff > 0;
  const flat = Math.abs(diff) < 0.05;
  const shown = `${up ? "+" : flat ? "" : "−"}${Math.abs(diff).toFixed(1)}${k.change === "pts" ? " pts" : "%"}`;
  return (
    <span className="text-xs text-fg-muted">
      <span
        className={cn("font-medium", flat ? "text-fg-muted" : up ? "text-success" : "text-danger")}
      >
        <span aria-hidden>{flat ? "" : up ? "▲ " : "▼ "}</span>
        {shown}
      </span>{" "}
      vs last period
    </span>
  );
}

function path(values: number[], w: number, h: number, max: number) {
  if (values.length < 2) return "";
  const step = w / (values.length - 1);
  return values
    .map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)},${(h - (v / max) * h).toFixed(1)}`)
    .join("");
}

function Spark({ values, on }: { values: number[]; on: boolean }) {
  const max = Math.max(1, ...values);
  return (
    <svg aria-hidden viewBox="0 0 120 28" className="mt-1 h-7 w-full" preserveAspectRatio="none">
      <path
        d={path(values, 120, 26, max)}
        fill="none"
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        className={on ? "stroke-primary" : "stroke-fg-subtle"}
      />
    </svg>
  );
}

/** The chosen figure per day, this period against the one before (dashed). */
function Chart({ k, from }: { k: Kpi; from?: string }) {
  const n = k.daily.length;
  const W = 720;
  const H = 180;
  // The period before isn't sent per day; a flat dashed line shows its daily average.
  const prevAvg = k.previous !== null && n ? k.previous / n : null;
  const max = Math.max(1, ...k.daily, prevAvg ?? 0) * 1.15;
  const start = from ? new Date(`${from}T00:00:00Z`) : null;
  const ticks = n > 1 ? [0, Math.round((n - 1) / 3), Math.round(((n - 1) * 2) / 3), n - 1] : [0];
  const label = (i: number) =>
    start ? dayFmt.format(new Date(start.getTime() + i * 86_400_000)) : `Day ${i + 1}`;
  const total = k.daily.reduce((a, b) => a + b, 0);
  return (
    <figure className="flex flex-col gap-2">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium text-fg">{k.chartTitle}</span>
        <span className="flex items-center gap-4 text-xs text-fg-muted">
          <span className="flex items-center gap-1.5">
            <span aria-hidden className="h-0.5 w-4 rounded bg-primary" />
            This period
          </span>
          {prevAvg !== null && k.change !== "pts" && (
            <span className="flex items-center gap-1.5">
              <span aria-hidden className="w-4 border-t border-dashed border-fg-subtle" />
              Daily average before
            </span>
          )}
        </span>
      </figcaption>
      <svg
        role="img"
        aria-label={`${k.chartTitle}: ${k.format(k.change === "pts" ? k.value : total)} over ${n} days`}
        viewBox={`0 0 ${W} ${H}`}
        className="h-44 w-full overflow-visible"
        preserveAspectRatio="none"
      >
        {[0, 0.5, 1].map((f) => (
          <line
            key={f}
            x1={0}
            x2={W}
            y1={H - f * (H - 4)}
            y2={H - f * (H - 4)}
            className="stroke-border"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        ))}
        {prevAvg !== null && k.change !== "pts" && (
          <line
            x1={0}
            x2={W}
            y1={H - (prevAvg / max) * H}
            y2={H - (prevAvg / max) * H}
            strokeDasharray="4 4"
            className="stroke-fg-subtle"
            strokeWidth={1.25}
            vectorEffect="non-scaling-stroke"
          />
        )}
        <path
          d={path(k.daily, W, H, max)}
          fill="none"
          className="stroke-primary"
          strokeWidth={2}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div aria-hidden className="flex justify-between text-[11px] text-fg-muted">
        {ticks.map((i) => (
          <span key={i}>{label(i)}</span>
        ))}
      </div>
    </figure>
  );
}
