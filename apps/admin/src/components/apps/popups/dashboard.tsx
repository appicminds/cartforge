"use client";

import Link from "next/link";
import { LayoutTemplate, Mail, PanelBottom, Plus, Target } from "lucide-react";
import { formatMoney } from "@cartforge/validation";
import { SIGNUP_FORM_TYPE_LABELS, type PopupsDashboard } from "@cartforge/types";
import { Alert, Button, Card, CardBody, CardHeader, Skeleton } from "@cartforge/ui";
import { usePopupsDashboard, useRefreshPopups } from "@/lib/popups";
import { PeriodHeader, Shortcut, usePeriod } from "../dashboard-parts";
import { KpiStrip, type Kpi } from "../kpi-strip";
import { SetupChecklist, ShowGettingStarted } from "../reviews/getting-started";

const BASE = "/admin/apps/popups";

const STEP_LINKS: Record<string, { href: string; hint: string }> = {
  template: { href: `${BASE}/forms/new`, hint: "Popup, slide-in, bar or footer form." },
  offer: {
    href: `${BASE}/forms`,
    hint: "A one-time code: % off, an amount off or free shipping.",
  },
  turn_on: { href: `${BASE}/forms`, hint: "Shoppers see it on your store straight away." },
  footer: {
    href: `${BASE}/forms/new?layout=footer_form`,
    hint: "A signup form at the bottom of every page, no popup.",
  },
  welcome_email: {
    href: `${BASE}/settings`,
    hint: "Subscribers get their code in their inbox too.",
  },
};

const num = new Intl.NumberFormat("en");

function kpis(d: PopupsDashboard): Kpi[] {
  const m = d.metrics;
  return [
    {
      key: "views",
      label: "Form views",
      ...m.views,
      format: (n) => num.format(n),
      chartTitle: "Form views per day",
    },
    {
      key: "signups",
      label: "New subscribers",
      ...m.signups,
      format: (n) => num.format(n),
      chartTitle: "New subscribers per day",
    },
    {
      key: "rate",
      label: "Signup rate",
      ...m.signup_rate,
      change: "pts",
      format: (n) => `${n.toFixed(1)}%`,
      chartTitle: "Signup rate per day",
    },
    {
      key: "codes",
      label: "Codes used",
      ...m.codes_used,
      format: (n) => num.format(n),
      chartTitle: "Codes used per day",
    },
    {
      key: "sales",
      label: "Sales from codes",
      ...m.sales_minor,
      format: (n) => formatMoney(n, d.currency),
      chartTitle: "Sales from codes per day",
    },
  ];
}

/** Apps → Popups → Dashboard: the Reviews layout and parts, with Popups' own figures. */
export function PopupsDashboardView() {
  const period = usePeriod();
  const q = usePopupsDashboard(period.range);
  const refresh = useRefreshPopups();
  const d = q.data;

  return (
    <div className="flex flex-col gap-6">
      <PeriodHeader period={period} what="How your forms are doing" />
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
                appKey="popups"
                steps={d.setup.steps}
                links={STEP_LINKS}
                intro="A few steps to start growing your email list."
                doneText="You're all set. New subscribers will keep coming in."
                onSaved={refresh}
              />
            )}
            {d && d.setup.hidden && d.setup.steps.some((s) => s.state === "todo") && (
              <ShowGettingStarted appKey="popups" onSaved={refresh} />
            )}
            <KpiStrip kpis={d && kpis(d)} from={d?.from.slice(0, 10)} defaultKey="signups" />
            {d && d.codes_given > 0 && (
              <p className="-mt-3 text-sm text-fg-muted">
                {num.format(d.codes_given)} code{d.codes_given === 1 ? "" : "s"} given in this
                period, {num.format(d.metrics.codes_used.value)} used.
              </p>
            )}
            <TopForms d={d} />
          </div>

          <aside className="flex flex-col gap-6" aria-label="This week, forms on and shortcuts">
            <WeekCard week={d?.week} />
            <FormsOnCard d={d} />
            <Card>
              <CardHeader title="Shortcuts" />
              <CardBody className="flex flex-col gap-1 pt-0">
                <Shortcut href={`${BASE}/forms/new`} icon={<Plus />}>
                  Create a form
                </Shortcut>
                <Shortcut href={`${BASE}/forms/new?layout=footer_form`} icon={<PanelBottom />}>
                  Add the signup form to your footer
                </Shortcut>
                <Shortcut href={`${BASE}/settings`} icon={<Mail />}>
                  Welcome email
                </Shortcut>
                <Shortcut href={`${BASE}/forms`} icon={<Target />}>
                  Who sees your forms and when
                </Shortcut>
              </CardBody>
            </Card>
          </aside>
        </div>
      )}
    </div>
  );
}

const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function WeekCard({ week }: { week: number[] | undefined }) {
  const total = week?.reduce((a, b) => a + b, 0) ?? 0;
  const max = Math.max(1, ...(week ?? [0]));
  const today = new Date().getDay();
  return (
    <Card>
      <CardHeader title="New subscribers" />
      <CardBody className="flex flex-col gap-3 pt-0">
        {!week ? (
          <Skeleton className="h-28 w-full" />
        ) : (
          <>
            <p className="flex items-end gap-2">
              <span className="text-3xl font-semibold tabular-nums text-fg">{total}</span>
              <span className="pb-1 text-sm text-fg-muted">this week</span>
            </p>
            <ul aria-label="New subscribers by day" className="flex h-20 items-end gap-1.5">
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

const PLAN_NAMES: Record<string, string> = {
  trial: "Free",
  starter: "Starter",
  growth: "Growth",
  scale: "Scale",
};

function FormsOnCard({ d }: { d: PopupsDashboard | undefined }) {
  const on = d?.forms_on;
  return (
    <Card>
      <CardHeader title="Forms on now" />
      <CardBody className="flex flex-col gap-3 pt-0">
        {!on ? (
          <Skeleton className="h-16 w-full" />
        ) : (
          <>
            <p className="text-sm text-fg">
              <span className="text-3xl font-semibold tabular-nums">{on.count}</span>{" "}
              <span className="text-fg-muted">of {on.limit}</span>
            </p>
            <span
              role="progressbar"
              aria-label="Forms on"
              aria-valuemin={0}
              aria-valuemax={on.limit}
              aria-valuenow={on.count}
              className="h-1.5 overflow-hidden rounded-full bg-surface-sunken"
            >
              <span
                className="block h-full rounded-full bg-primary"
                style={{ width: `${Math.min(100, (on.count / on.limit) * 100)}%` }}
              />
            </span>
            <p className="text-xs text-fg-muted">
              Your {PLAN_NAMES[on.plan] ?? on.plan} plan can have {on.limit} form
              {on.limit === 1 ? "" : "s"} on at once. Making forms is unlimited.
            </p>
          </>
        )}
      </CardBody>
    </Card>
  );
}

function TopForms({ d }: { d: PopupsDashboard | undefined }) {
  const rows = d?.top_forms ?? [];
  return (
    <Card>
      <CardHeader
        title={d ? `Forms that are on (${d.forms_on.count})` : "Forms that are on"}
        description="Showing on your store now, best first."
        actions={
          <Button asChild size="sm" variant="secondary">
            <Link href={`${BASE}/forms`}>See all</Link>
          </Button>
        }
      />
      {!d ? (
        <CardBody>
          <Skeleton className="h-24 w-full" />
        </CardBody>
      ) : rows.length ? (
        <ul className="divide-y divide-border border-t border-border">
          {rows.map((f) => (
            <li key={f.id}>
              <Link
                href={`${BASE}/forms/${f.id}`}
                className="flex items-center gap-3 px-4 py-3 hover:bg-surface-sunken"
              >
                <LayoutTemplate aria-hidden className="size-5 shrink-0 text-fg-subtle" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-fg">{f.name}</span>
                  <span className="block text-xs text-fg-muted">
                    {SIGNUP_FORM_TYPE_LABELS[f.type]}
                  </span>
                </span>
                <span className="text-right text-sm">
                  <span className="block tabular-nums text-fg">
                    {num.format(f.signups)} signup{f.signups === 1 ? "" : "s"}
                  </span>
                  <span className="block text-xs text-fg-muted">
                    {f.signup_rate === null ? "–" : `${(f.signup_rate * 100).toFixed(1)}%`} signup
                    rate
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <CardBody>
          <div className="flex flex-col items-center gap-2 py-6 text-center">
            <p className="font-medium text-fg">No forms are on yet</p>
            <p className="max-w-sm text-sm text-fg-muted">
              Pick a template, set your offer and turn it on. It takes your theme&apos;s look.
            </p>
            <Button asChild size="sm">
              <Link href={`${BASE}/forms/new`}>Create a form</Link>
            </Button>
          </div>
        </CardBody>
      )}
    </Card>
  );
}
