"use client";

import Link from "next/link";
import { useState } from "react";
import { PERMISSIONS, type WishlistRequestView } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Pagination,
  Skeleton,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
} from "@cartforge/ui";
import { ExportButton } from "@/components/csv/export-button";
import { formatDate, formatDateTime } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useDebounced } from "@/lib/use-debounced";
import { useWishlistRequests, type RequestParams } from "@/lib/wishlist";

const num = new Intl.NumberFormat();

function Status({ r }: { r: WishlistRequestView }) {
  if (!r.notified_at) return <Badge>Waiting</Badge>;
  const what = r.ordered ? " · bought" : r.clicked_at ? " · clicked" : "";
  return <Badge tone="success">{`Sent ${formatDate(r.notified_at)}${what}`}</Badge>;
}

/** Apps → Wishlist → Requests: every "Notify me when it's back" request. */
export function WishlistRequests() {
  const [params, setParams] = useState<RequestParams>({ status: "all", page: 1, page_size: 25 });
  const [q, setQ] = useState("");
  const query = useDebounced(q, 300);
  const list = useWishlistRequests({ ...params, q: query || undefined });
  const { can } = useSession();
  const rows = list.data?.data ?? [];
  const counts = list.data;
  const tabs: [RequestParams["status"], string][] = [
    ["all", counts ? `All (${num.format(counts.waiting + counts.sent)})` : "All"],
    ["waiting", counts ? `Waiting (${num.format(counts.waiting)})` : "Waiting"],
    ["sent", counts ? `Sent (${num.format(counts.sent)})` : "Sent"],
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-fg">Requests</h2>
          <p className="text-sm text-fg-muted">
            Every &quot;Notify me when it&apos;s back&quot; request. Each shopper is emailed once,
            when their size is back.
          </p>
        </div>
        {can(PERMISSIONS.WISHLIST_MANAGE) && (
          <ExportButton path="/wishlist/requests.csv" label="Export CSV" />
        )}
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-3">
          <div role="tablist" aria-label="Status" className="flex gap-1">
            {tabs.map(([v, label]) => (
              <Button
                key={v}
                role="tab"
                aria-selected={params.status === v}
                size="sm"
                variant={params.status === v ? "secondary" : "ghost"}
                onClick={() => setParams((p) => ({ ...p, status: v, page: 1 }))}
              >
                {label}
              </Button>
            ))}
          </div>
          <Input
            aria-label="Search requests"
            placeholder="Search email or product"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setParams((p) => ({ ...p, page: 1 }));
            }}
            className="ml-auto w-full sm:w-64"
          />
        </div>
        {list.isPending ? (
          <div className="p-4">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : list.isError ? (
          <div className="p-4">
            <Alert tone="danger" title="Couldn't load requests">
              {list.error.message}
            </Alert>
          </div>
        ) : !rows.length ? (
          <EmptyState
            title={query || params.status !== "all" ? "No requests match" : "No requests yet"}
            description={
              query || params.status !== "all"
                ? undefined
                : "When a size is sold out, shoppers can ask to be emailed when it's back. Their requests show up here."
            }
          />
        ) : (
          <Table>
            <THead>
              <Tr>
                <Th>Shopper</Th>
                <Th>Product</Th>
                <Th className="hidden md:table-cell">Asked</Th>
                <Th>Status</Th>
              </Tr>
            </THead>
            <TBody>
              {rows.map((r) => (
                <Tr key={r.id} data-testid="request-row">
                  <Td>
                    <span className="block font-medium text-fg">{r.email}</span>
                    <span className="block text-xs text-fg-muted">
                      {r.signed_in ? "Signed in" : "Guest"}
                    </span>
                  </Td>
                  <Td>
                    <Link href={`/admin/products/${r.product_id}`} className="hover:underline">
                      {r.product_title}
                    </Link>
                    {r.variant_title && (
                      <span className="block text-xs text-fg-muted">{r.variant_title}</span>
                    )}
                  </Td>
                  <Td className="hidden text-fg-muted md:table-cell">
                    {formatDateTime(r.created_at)}
                  </Td>
                  <Td>
                    <Status r={r} />
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
        {counts && counts.total > params.page_size && (
          <Pagination
            className="border-t border-border p-3"
            page={params.page}
            pageSize={params.page_size}
            total={counts.total}
            totalPages={Math.ceil(counts.total / params.page_size)}
            onPageChange={(page) => setParams((p) => ({ ...p, page }))}
            onPageSizeChange={(page_size) => setParams((p) => ({ ...p, page_size, page: 1 }))}
          />
        )}
      </Card>
    </div>
  );
}
