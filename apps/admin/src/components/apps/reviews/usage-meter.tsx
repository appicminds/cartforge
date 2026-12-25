"use client";

import Link from "next/link";
import type { ReviewRequestUsage } from "@cartforge/types";
import { Alert, Button, Card, CardBody, CardHeader, cn, Skeleton } from "@cartforge/ui";
import { useReviewUsage } from "@/lib/reviews";

const dayFmt = new Intl.DateTimeFormat("en", { day: "numeric", month: "long" });
const n = (x: number) => x.toLocaleString("en");

/** "Resets on 1 January": the reset is midnight on the 1st, store time; show that day. */
const resetDay = (u: ReviewRequestUsage) => {
  const [y, m] = u.month.split("-").map(Number) as [number, number];
  return dayFmt.format(new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1, 12)));
};

/**
 * Review requests this month against the plan's allowance (docs/APPS.md §6.3), with a
 * notice from 80% and at the limit. Only review requests count.
 */
export function UsageMeter({ compact = false }: { compact?: boolean }) {
  const q = useReviewUsage();
  const u = q.data;
  const share = u ? Math.min(1, u.used / u.limit) : 0;
  return (
    <Card>
      <CardHeader
        title="Review emails this month"
        description={compact ? undefined : "Only review requests count. Reminders are included."}
      />
      <CardBody className="flex flex-col gap-3 pt-0">
        {!u ? (
          <Skeleton className="h-12 w-full" />
        ) : (
          <>
            <p className="text-sm text-fg">
              <span className="text-lg font-semibold tabular-nums">{n(u.used)}</span>
              <span className="text-fg-muted"> of {n(u.limit)} requests</span>
            </p>
            <div
              role="meter"
              aria-label="Review requests used this month"
              aria-valuemin={0}
              aria-valuemax={u.limit}
              aria-valuenow={Math.min(u.used, u.limit)}
              aria-valuetext={`${n(u.used)} of ${n(u.limit)}`}
              className="h-2 overflow-hidden rounded-full bg-surface-sunken"
            >
              <span
                className={cn(
                  "block h-full rounded-full",
                  u.level === "reached"
                    ? "bg-danger"
                    : u.level === "near"
                      ? "bg-warning"
                      : "bg-primary",
                )}
                style={{ width: `${Math.round(share * 100)}%` }}
              />
            </div>
            <p className="text-xs text-fg-muted">Resets on {resetDay(u)}.</p>
            {u.level !== "ok" && (
              <Alert
                tone={u.level === "reached" ? "danger" : "warning"}
                title={
                  u.level === "reached"
                    ? "You've used this month's review requests"
                    : "You're close to this month's limit"
                }
                action={
                  <Button asChild size="sm" variant="secondary">
                    <Link href="/pricing" target="_blank" rel="noopener">
                      See plans
                    </Link>
                  </Button>
                }
              >
                {u.level === "reached"
                  ? `New requests wait and go out on ${resetDay(u)}, or right away if you upgrade. Nothing is lost.`
                  : `${n(u.limit - u.used)} requests left until ${resetDay(u)}.`}
                {u.waiting > 0 &&
                  ` ${n(u.waiting)} request${u.waiting === 1 ? " is" : "s are"} waiting.`}
              </Alert>
            )}
          </>
        )}
      </CardBody>
    </Card>
  );
}
