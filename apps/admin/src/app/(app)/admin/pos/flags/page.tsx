"use client";

import Link from "next/link";
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import type { PosActivity, PosFlag } from "@cartforge/types";
import { formatMoney } from "@cartforge/validation";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Skeleton,
  Tabs,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { formatDateTime } from "@/lib/format";
import { usePosActivity, usePosFlags, useResolveFlag } from "@/lib/pos";
import { useStoreSettings } from "@/lib/store";

const KIND_LABEL: Record<PosFlag["kind"], string> = {
  negative_stock: "Oversold",
  price_changed: "Old price",
  total_mismatch: "Total differs",
  unknown_item: "Deleted item",
  return_over_limit: "Over-refunded",
  discount_over_limit: "Discount over limit",
  pay_unverified: "Payment not found",
};

/** What a register reported that differs from the server, in plain words. */
function detail(f: PosFlag, money: (m: number) => string): string | null {
  const d = f.details as Record<string, unknown>;
  if (f.kind === "negative_stock")
    return `${String(d.title)}: stock is now ${String(d.on_hand_after)} at the shop.`;
  if (f.kind === "price_changed")
    return `${String(d.title)}: charged ${money(Number(d.charged_minor))}, current price ${money(Number(d.current_minor))}.`;
  if (f.kind === "total_mismatch") {
    const r = d.register as { total_minor: number };
    const s = d.server as { total_minor: number };
    return `Register ${money(r.total_minor)}, server ${money(s.total_minor)}. The order keeps what was charged.`;
  }
  if (f.kind === "pay_unverified")
    return `${money(Number(d.amount_minor))} by ${String(d.provider)}: ${String(d.problem)}. Check the wallet account before closing this.`;
  if (f.kind === "unknown_item") return `${String(d.title)} was deleted before the sale synced.`;
  if (f.kind === "discount_over_limit")
    return `${String(d.code ?? d.title)} was used after reaching its limit. The sale keeps the discount.`;
  if (f.kind === "return_over_limit")
    return d.not_on_sale !== undefined
      ? `${String(d.title)}: ${String(d.not_on_sale)} more came back than were left on the sale.`
      : `Refunded ${money(Number(d.refunded_minor))}, only ${money(Number(d.left_minor))} was left on the sale. The difference wasn't recorded.`;
  return null;
}

/**
 * Point of Sale → Sync flags (docs/POS.md §4): sales made offline are always recorded;
 * anything that didn't match (stock, prices, totals) is listed here for a manager.
 */
export default function PosFlagsPage() {
  const [tab, setTab] = useState<"open" | "resolved" | "activity">("open");
  const flags = usePosFlags(tab === "activity" ? "open" : tab);
  const activity = usePosActivity(tab === "activity");
  const resolve = useResolveFlag();
  const toast = useToast();
  const currency = useStoreSettings().data?.currency ?? "USD";
  const money = (m: number) => formatMoney(m, currency);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Sync flags"
        description="Sales from registers that need a look: sold beyond stock, at an old price, or with a total that doesn't add up."
      />
      <Card>
        <div className="border-b border-border p-2">
          <Tabs<"open" | "resolved" | "activity">
            label="Flag views"
            controls="flags-panel"
            value={tab}
            onChange={setTab}
            items={[
              { value: "open", label: "To review" },
              { value: "resolved", label: "Reviewed" },
              { value: "activity", label: "Voids & approvals" },
            ]}
          />
        </div>
        <div id="flags-panel" role="tabpanel" aria-label="Sync flags">
          {tab === "activity" ? (
            <ActivityList rows={activity.data} loading={activity.isPending} money={money} />
          ) : flags.isError ? (
            <div className="p-4">
              <Alert tone="danger" title="Couldn't load flags">
                {flags.error.message}
              </Alert>
            </div>
          ) : !flags.data ? (
            <Skeleton className="m-4 h-20" />
          ) : flags.data.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 />}
              title={tab === "open" ? "Nothing to review" : "Nothing reviewed yet"}
              description="Register sales that need a look appear here after they sync."
            />
          ) : (
            <ul className="divide-y divide-border" aria-label="Flags">
              {flags.data.map((f) => (
                <li key={f.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
                  <Badge tone={f.kind === "total_mismatch" ? "danger" : "warning"}>
                    {KIND_LABEL[f.kind] ?? f.kind}
                  </Badge>
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{f.message}</p>
                    <p className="text-fg-muted">{detail(f, money)}</p>
                    <p className="text-xs text-fg-subtle">
                      {formatDateTime(f.created_at)}
                      {f.register && <> · {f.register.name}</>}
                      {f.order && (
                        <>
                          {" · "}
                          <Link href={`/admin/orders/${f.order.id}`} className="underline">
                            Order #{f.order.number}
                          </Link>
                          {f.order.receipt_number && <> (receipt {f.order.receipt_number})</>}
                        </>
                      )}
                    </p>
                  </div>
                  {!f.resolved_at && (
                    <Button
                      size="sm"
                      variant="secondary"
                      loading={resolve.isPending && resolve.variables === f.id}
                      onClick={async () => {
                        try {
                          await resolve.mutateAsync(f.id);
                          toast.success("Marked as reviewed");
                        } catch (err) {
                          toast.error(err instanceof ApiError ? err.message : "Couldn't update.");
                        }
                      }}
                    >
                      Mark reviewed
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Card>
    </div>
  );
}

const ACTION_LABEL: Record<PosActivity["action"], string> = {
  void_sale: "Sale voided",
  discount_approved: "Discount approved",
  return_approved: "Return approved",
  drawer_opened: "Drawer opened (no sale)",
};

/** Voided sales and what managers approved with their PIN at the till. */
function ActivityList({
  rows,
  loading,
  money,
}: {
  rows: PosActivity[] | undefined;
  loading: boolean;
  money: (m: number) => string;
}) {
  if (loading || !rows) return <Skeleton className="m-4 h-20" />;
  if (!rows.length)
    return (
      <EmptyState
        icon={<CheckCircle2 />}
        title="Nothing yet"
        description="Voided sales and manager approvals at your registers appear here."
      />
    );
  return (
    <ul className="divide-y divide-border" aria-label="Voids and approvals">
      {rows.map((a) => (
        <li key={a.id} className="flex flex-wrap items-start gap-3 px-4 py-3 text-sm">
          <Badge tone={a.action === "void_sale" ? "warning" : "info"}>
            {ACTION_LABEL[a.action]}
          </Badge>
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {a.staff ?? "Someone"}
              {a.approved_by && <> · approved by {a.approved_by}</>}
              {a.amount_minor !== null && <> · {money(a.amount_minor)}</>}
              {a.items !== null && <> · {a.items} items</>}
            </p>
            {a.reason && <p className="text-fg-muted">{a.reason}</p>}
            <p className="text-xs text-fg-subtle">
              {formatDateTime(a.occurred_at)}
              {a.register && <> · {a.register.name}</>}
              {a.receipt_number && <> · receipt {a.receipt_number}</>}
            </p>
          </div>
        </li>
      ))}
    </ul>
  );
}
