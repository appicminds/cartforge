"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeftRight, ArrowRight } from "lucide-react";
import { PERMISSIONS } from "@cartforge/types";
import {
  Alert,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
} from "@cartforge/ui";
import { TransferDialog } from "@/components/inventory/transfer-dialog";
import { formatDateTime } from "@/lib/format";
import { useLocations, useTransfers } from "@/lib/locations";
import { useSession } from "@/lib/session";

/** Inventory → Transfers: stock moved between locations (POS-0), newest first. */
export default function TransfersPage() {
  const { can } = useSession();
  const canAdjust = can(PERMISSIONS.INVENTORY_ADJUST);
  const locations = useLocations();
  const [location, setLocation] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [open, setOpen] = useState(false);
  const transfers = useTransfers({
    page,
    page_size: pageSize,
    ...(location && { location_id: location }),
  });
  const data = transfers.data;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Transfers"
        description="Stock moved between your locations."
        primaryAction={
          canAdjust && (locations.data?.length ?? 0) > 1 ? (
            <Button onClick={() => setOpen(true)}>
              <ArrowLeftRight aria-hidden /> Transfer stock
            </Button>
          ) : undefined
        }
      />
      <Card>
        <div className="border-b border-border p-2">
          <Select
            aria-label="Filter by location"
            className="sm:w-64"
            value={location}
            onChange={(e) => {
              setLocation(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All locations</option>
            {locations.data?.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </Select>
        </div>
        {transfers.isError ? (
          <div className="p-4">
            <Alert tone="danger" title="Couldn't load transfers">
              {transfers.error.message}
            </Alert>
          </div>
        ) : !data ? (
          <div className="flex flex-col gap-2 p-4">
            <Skeleton className="h-14" />
            <Skeleton className="h-14" />
          </div>
        ) : data.data.length === 0 ? (
          <EmptyState
            icon={<ArrowLeftRight />}
            title="No transfers yet"
            description="Move stock from your default location to a shop, or between shops."
            action={
              <Button variant="secondary" asChild>
                <Link href="/admin/settings/locations">Manage locations</Link>
              </Button>
            }
          />
        ) : (
          <>
            <ul className="divide-y divide-border" aria-label="Transfers">
              {data.data.map((t) => (
                <li key={t.id} className="flex flex-col gap-1 px-4 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{t.number}</span>
                    <span className="flex items-center gap-1.5">
                      {t.from_location.name}
                      <ArrowRight aria-label="to" className="size-3.5 text-fg-muted" />
                      {t.to_location.name}
                    </span>
                    <span className="ml-auto tabular-nums text-fg-muted">
                      {t.total_units} {t.total_units === 1 ? "unit" : "units"}
                    </span>
                  </div>
                  <p className="text-xs text-fg-muted">
                    {formatDateTime(t.created_at)}
                    {t.created_by && <> · {t.created_by.name}</>}
                    {t.note && <> · {t.note}</>}
                  </p>
                  <p className="truncate text-xs text-fg-subtle">
                    {t.items
                      .map(
                        (i) =>
                          `${i.quantity} × ${i.product_title}${i.variant_title && i.variant_title !== "Default" ? ` — ${i.variant_title}` : ""}`,
                      )
                      .join(", ")}
                  </p>
                </li>
              ))}
            </ul>
            <Pagination
              className="border-t border-border p-4"
              page={data.meta.page}
              pageSize={data.meta.page_size}
              total={data.meta.total}
              totalPages={data.meta.total_pages}
              pageSizes={[25, 50, 100]}
              onPageChange={setPage}
              onPageSizeChange={(s) => {
                setPageSize(s);
                setPage(1);
              }}
            />
          </>
        )}
      </Card>
      <TransferDialog open={open} onClose={() => setOpen(false)} />
    </div>
  );
}
