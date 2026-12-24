"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ExportButton } from "@/components/csv/export-button";
import { ImportButton } from "@/components/csv/import-button";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { BellRing, Boxes, History, ImageIcon, PackagePlus, Search, X } from "lucide-react";
import { PERMISSIONS, type InventoryRow } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  PageHeader,
  Pagination,
  Select,
  Skeleton,
  TBody,
  THead,
  Table,
  Tabs,
  Td,
  Th,
  Tr,
  cn,
} from "@cartforge/ui";
import { AdjustStockDialog, type AdjustTarget } from "@/components/inventory/adjust-stock-dialog";
import { MovementsDialog } from "@/components/inventory/movements-dialog";
import {
  STOCK_LABEL,
  STOCK_TONE,
  useActiveLocations,
  useInventoryList,
  type InventoryListParams,
} from "@/lib/inventory";
import { useSession } from "@/lib/session";
import { useDebounced } from "@/lib/use-debounced";

type StockTab = InventoryListParams["stock"];
const PAGE_SIZES = [25, 50, 100];

const label = (r: InventoryRow) =>
  r.product_type === "variable" ? `${r.product_title} — ${r.variant_title}` : r.product_title;

function InventoryInner() {
  const { can } = useSession();
  const qc = useQueryClient();
  const canAdjust = can(PERMISSIONS.INVENTORY_ADJUST);
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const params: InventoryListParams = useMemo(() => {
    const stock = sp.get("stock");
    const size = Number(sp.get("page_size"));
    return {
      q: sp.get("q") ?? undefined,
      stock: stock === "low" || stock === "out" ? stock : "all",
      page: Math.max(1, Number(sp.get("page")) || 1),
      page_size: PAGE_SIZES.includes(size) ? size : 25,
      location_id: sp.get("location") ?? undefined,
    };
  }, [sp]);
  // The URL lags a router.replace by a render: build on the change still on its way, so a tab
  // clicked just as the search applies keeps both.
  const pending = useRef<InventoryListParams | null>(null);
  useEffect(() => {
    pending.current = null;
  }, [params]);
  const update = (patch: Partial<InventoryListParams>, resetPage = true) => {
    const next = { ...(pending.current ?? params), ...(resetPage && { page: 1 }), ...patch };
    pending.current = next;
    const qs = new URLSearchParams();
    if (next.q) qs.set("q", next.q);
    if (next.stock !== "all") qs.set("stock", next.stock);
    if (next.page !== 1) qs.set("page", String(next.page));
    if (next.page_size !== 25) qs.set("page_size", String(next.page_size));
    if (next.location_id) qs.set("location", next.location_id);
    const s = qs.toString();
    router.replace(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  const [search, setSearch] = useState(params.q ?? "");
  const debounced = useDebounced(search.trim(), 300);
  useEffect(() => {
    if ((params.q ?? "") !== debounced) update({ q: debounced || undefined });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only react to the debounced input
  }, [debounced]);

  const list = useInventoryList(params);
  const locations = useActiveLocations().data ?? [];
  const [adjust, setAdjust] = useState<AdjustTarget | null>(null);
  const [history, setHistory] = useState<{ variant_id: string; label: string } | null>(null);
  const data = list.data;
  const filtered = Boolean(params.q || params.stock !== "all");

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Inventory"
        description={
          locations.length > 1
            ? "Stock levels at your locations. Every change is recorded with a reason."
            : "Stock levels at your main location. Every change is recorded with a reason."
        }
        secondaryActions={
          <>
            {can(PERMISSIONS.INVENTORY_ADJUST) && (
              <ImportButton kind="inventory" onDone={() => void qc.invalidateQueries()} />
            )}
            <ExportButton path="/exports/inventory.csv" />
            <Link
              href="/admin/inventory/back-in-stock"
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium hover:bg-surface-sunken"
            >
              <BellRing className="size-4" aria-hidden /> Back in stock requests
            </Link>
          </>
        }
      />
      <Card>
        <div className="flex flex-col gap-2 border-b border-border p-2 sm:flex-row sm:items-center">
          <Tabs<StockTab>
            label="Stock views"
            controls="inventory-panel"
            value={params.stock}
            onChange={(stock) => update({ stock })}
            items={[
              { value: "all", label: "All" },
              { value: "low", label: "Low stock" },
              { value: "out", label: "Out of stock" },
            ]}
          />
          {locations.length > 1 && (
            <Select
              aria-label="Location"
              value={params.location_id ?? ""}
              onChange={(e) => update({ location_id: e.target.value || undefined })}
              className="sm:ml-auto sm:w-48"
            >
              <option value="">All locations</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          )}
          <div
            className={cn("relative flex-1 sm:max-w-80", locations.length > 1 ? "" : "sm:ml-auto")}
            role="search"
          >
            <Search
              aria-hidden
              className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
            />
            <Input
              type="search"
              aria-label="Search inventory"
              placeholder="Search by product, variant or SKU"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-8"
            />
          </div>
        </div>
        <div id="inventory-panel" role="tabpanel" aria-label="Inventory">
          {list.isError ? (
            <div className="p-4">
              <Alert
                tone="danger"
                title="Couldn't load inventory"
                action={
                  <Button size="sm" variant="secondary" onClick={() => list.refetch()}>
                    Retry
                  </Button>
                }
              >
                {list.error.message}
              </Alert>
            </div>
          ) : data && data.data.length === 0 ? (
            <EmptyState
              icon={filtered ? <Search /> : <Boxes />}
              title={filtered ? "Nothing matches" : "No products yet"}
              description={
                filtered
                  ? "Try another search or view."
                  : "Products you add appear here with their stock."
              }
              action={
                filtered ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setSearch("");
                      update({ q: undefined, stock: "all" });
                    }}
                  >
                    <X aria-hidden /> Clear
                  </Button>
                ) : (
                  <Button asChild>
                    <Link href="/admin/products/new">Add product</Link>
                  </Button>
                )
              }
            />
          ) : (
            <>
              <Table
                aria-busy={list.isFetching || undefined}
                className={list.isPlaceholderData ? "opacity-60" : undefined}
              >
                <caption className="sr-only">Inventory</caption>
                <THead>
                  <tr>
                    <Th className="w-14">
                      <span className="sr-only">Image</span>
                    </Th>
                    <Th>Product</Th>
                    <Th>SKU</Th>
                    <Th className="text-right">On hand</Th>
                    <Th className="text-right">Available</Th>
                    <Th>Status</Th>
                    <Th className="text-right">
                      <span className="sr-only">Actions</span>
                    </Th>
                  </tr>
                </THead>
                <TBody>
                  {!data
                    ? Array.from({ length: 6 }, (_, i) => (
                        <tr key={i}>
                          {[9, 48, 20, 10, 10, 16, 24].map((w, j) => (
                            <Td key={j}>
                              <Skeleton className="h-4" style={{ width: w * 4 }} />
                            </Td>
                          ))}
                        </tr>
                      ))
                    : data.data.map((r) => (
                        <Tr key={r.variant_id}>
                          <Td>
                            {r.thumbnail_url ? (
                              <img
                                src={r.thumbnail_url}
                                alt=""
                                loading="lazy"
                                className="size-9 rounded-lg border border-border object-cover"
                              />
                            ) : (
                              <div className="flex size-9 items-center justify-center rounded-lg border border-border bg-surface-sunken text-fg-subtle">
                                <ImageIcon aria-hidden className="size-4" />
                              </div>
                            )}
                          </Td>
                          <Td className="max-w-80">
                            <Link
                              href={`/admin/products/${r.product_id}`}
                              className="block truncate font-medium hover:underline"
                            >
                              {r.product_title}
                            </Link>
                            {r.product_type === "variable" && (
                              <span className="block truncate text-xs text-fg-muted">
                                {r.variant_title}
                              </span>
                            )}
                          </Td>
                          <Td className="text-fg-muted">{r.sku ?? "—"}</Td>
                          <Td className="text-right tabular-nums">
                            {r.inventory_tracking ? r.on_hand : "—"}
                          </Td>
                          <Td className="text-right font-medium tabular-nums">
                            {r.inventory_tracking ? r.available : "—"}
                          </Td>
                          <Td>
                            <Badge tone={STOCK_TONE[r.state]}>{STOCK_LABEL[r.state]}</Badge>
                          </Td>
                          <Td>
                            <div className="flex justify-end gap-1">
                              {canAdjust && r.inventory_tracking && (
                                <Button
                                  size="sm"
                                  variant="secondary"
                                  onClick={() =>
                                    setAdjust({
                                      variant_id: r.variant_id,
                                      label: label(r),
                                      on_hand: r.on_hand,
                                      ...(params.location_id && { location_id: r.location_id }),
                                    })
                                  }
                                  aria-label={`Adjust stock for ${label(r)}`}
                                >
                                  <PackagePlus aria-hidden /> Adjust
                                </Button>
                              )}
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  setHistory({ variant_id: r.variant_id, label: label(r) })
                                }
                                aria-label={`Stock history for ${label(r)}`}
                              >
                                <History aria-hidden />
                              </Button>
                            </div>
                          </Td>
                        </Tr>
                      ))}
                </TBody>
              </Table>
              {data && (
                <Pagination
                  className="border-t border-border p-4"
                  page={data.meta.page}
                  pageSize={data.meta.page_size}
                  total={data.meta.total}
                  totalPages={data.meta.total_pages}
                  pageSizes={PAGE_SIZES}
                  onPageChange={(page) => update({ page }, false)}
                  onPageSizeChange={(page_size) => update({ page_size })}
                />
              )}
            </>
          )}
        </div>
      </Card>
      <AdjustStockDialog target={adjust} onClose={() => setAdjust(null)} />
      <MovementsDialog target={history} onClose={() => setHistory(null)} />
    </div>
  );
}

export default function InventoryPage() {
  return (
    <Suspense>
      <InventoryInner />
    </Suspense>
  );
}
