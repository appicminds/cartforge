"use client";

import Link from "next/link";
import { useState } from "react";
import { PERMISSIONS, type OrderReviewRequest } from "@cartforge/types";
import { Button, Card, CardBody, CardHeader, Skeleton, useToast } from "@cartforge/ui";
import { useInstalledAppKeys } from "@/lib/apps";
import { formatDate } from "@/lib/format";
import { useOrderReviewRequest, useOrderReviewRequestAction } from "@/lib/reviews";
import { useSession } from "@/lib/session";

const BLOCKED: Record<NonNullable<OrderReviewRequest["blocked"]>, string> = {
  no_email: "This order has no email address, so no review request can be sent.",
  order_canceled: "Canceled and refunded orders aren't asked for reviews.",
  unsubscribed: "This customer unsubscribed from review emails.",
  already_sent: "",
  all_reviewed: "Every product in this order has a review.",
};

const SKIPPED: Record<string, string> = {
  canceled: "Canceled. It won't be sent.",
  unsubscribed: "Not sent: the customer unsubscribed from review emails.",
  nothing_to_review: "Not sent: nothing left to review in this order.",
  order_canceled: "Not sent: the order was canceled.",
};

/** One plain sentence for where the request is. */
function statusLine(c: OrderReviewRequest): string {
  const r = c.request;
  if (!r) return "Goes out automatically a few days after the order is delivered.";
  switch (r.status) {
    case "scheduled":
      return `Scheduled for ${formatDate(r.due_at)}.`;
    case "waiting":
      return "Waiting for next month: this month's review requests are used. It goes out when they reset, or right away if you upgrade.";
    case "sent":
      return `Sent ${formatDate(r.sent_at!)}.${
        r.reminder_sent_at
          ? ` Reminder sent ${formatDate(r.reminder_sent_at)}.`
          : r.reminder_due_at
            ? ` Reminder on ${formatDate(r.reminder_due_at)} if there's no review.`
            : ""
      }`;
    case "completed":
      return `Reviewed ${formatDate(r.completed_at!)}.`;
    case "skipped":
      return SKIPPED[r.skip_reason ?? ""] ?? "Not sent.";
  }
}

/**
 * The "Review request" card on an order (docs/APPS.md §6.2): where the request is, Send now
 * (all products or some) and Cancel. Shown only while the Reviews app is installed.
 */
export function OrderReviewRequestCard({ orderId }: { orderId: string }) {
  const installed = useInstalledAppKeys().includes("reviews");
  const { can } = useSession();
  const q = useOrderReviewRequest(orderId, installed);
  const action = useOrderReviewRequestAction(orderId);
  const toast = useToast();
  const [chosen, setChosen] = useState<string[] | null>(null);
  if (!installed) return null;
  const c = q.data;
  const canSend = can(PERMISSIONS.REVIEWS_MODERATE);
  const open = c?.products.filter((p) => !p.reviewed) ?? [];
  const picked = chosen ?? open.map((p) => p.product_id);
  const r = c?.request;
  const cancelable =
    r &&
    (r.status === "scheduled" ||
      r.status === "waiting" ||
      (r.status === "sent" && !r.reminder_sent_at && r.reminder_due_at));

  const run = async (
    a: Parameters<typeof action.mutateAsync>[0],
    done: (x: OrderReviewRequest) => string,
  ) => {
    try {
      const out = await action.mutateAsync(a);
      toast.success(done(out));
      setChosen(null);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't update the review request");
    }
  };

  return (
    <Card role="region" aria-label="Review request">
      <CardHeader title="Review request" />
      <CardBody className="flex flex-col gap-3 pt-0 text-sm">
        {!c ? (
          q.isError ? (
            <p className="text-fg-muted">Couldn't load the review request.</p>
          ) : (
            <Skeleton className="h-16 w-full" />
          )
        ) : (
          <>
            <p className="text-fg">{statusLine(c)}</p>
            {c.blocked && BLOCKED[c.blocked] && (
              <p className="text-fg-muted">{BLOCKED[c.blocked]}</p>
            )}
            {canSend && !c.blocked && open.length > 1 && (
              <fieldset className="flex flex-col gap-1.5">
                <legend className="mb-1 font-medium text-fg">Ask about</legend>
                {open.map((p) => (
                  <label key={p.product_id} className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      className="size-4 accent-primary"
                      checked={picked.includes(p.product_id)}
                      onChange={(e) =>
                        setChosen(
                          e.target.checked
                            ? [...picked, p.product_id]
                            : picked.filter((id) => id !== p.product_id),
                        )
                      }
                    />
                    {p.title}
                  </label>
                ))}
              </fieldset>
            )}
            {canSend && (!c.blocked || cancelable) && (
              <div className="flex flex-wrap gap-2">
                {!c.blocked && (
                  <Button
                    size="sm"
                    disabled={action.isPending || !picked.length}
                    onClick={() =>
                      run(
                        {
                          kind: "send",
                          order_id: orderId,
                          product_ids: picked.length === open.length ? [] : picked,
                        },
                        (x) =>
                          x.request?.status === "waiting"
                            ? "This month's requests are used. It will go out next month."
                            : "Review request sent",
                      )
                    }
                  >
                    Send now
                  </Button>
                )}
                {cancelable && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={action.isPending}
                    onClick={() =>
                      run({ kind: "cancel", id: r.id }, () =>
                        r.status === "sent" ? "Reminder canceled" : "Review request canceled",
                      )
                    }
                  >
                    {r.status === "sent" ? "Cancel reminder" : "Cancel"}
                  </Button>
                )}
              </div>
            )}
            <p className="text-xs text-fg-muted">
              {c.usage.used.toLocaleString("en")} of {c.usage.limit.toLocaleString("en")} review
              requests used this month.{" "}
              <Link href="/admin/apps/reviews/settings" className="text-primary underline">
                Settings
              </Link>
            </p>
          </>
        )}
      </CardBody>
    </Card>
  );
}
