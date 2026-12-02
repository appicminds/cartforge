"use client";

import Link from "next/link";
import { useState } from "react";
import { Download, PackageCheck } from "lucide-react";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Select,
  Skeleton,
  TBody,
  THead,
  Table,
  Td,
  Th,
  Tr,
} from "@cartforge/ui";
import { useLocations } from "@/lib/locations";
import { downloadCsv, useReorderList, useStockByLocation } from "@/lib/pos-reports";

/**
 * Inventory → Reorder (POS-3): per shop, what's at or below its low-stock alert or sold
 * out after selling recently, with a suggested quantity to order. Download as CSV for the
 * supplier or a transfer from the warehouse.
 */
export default function ReorderPage() {
  const locations = useLocations();
  const stock = useStockByLocation();
  const active = (locations.data ?? []).filter((l) => l.status === "active");
  const [chosen, setChosen] = useState("");
  // Open on the first location that needs something, else the default one.
  const needy = stock.data?.find((x) => x.low + x.out > 0)?.location.id;
  const locationId = chosen || needy || active.find((l) => l.is_default)?.id || active[0]?.id;
  const list = useReorderList(locationId);
  const shop = active.find((l) => l.id === locationId);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Reorder"
        description="What's running low at each location: at or below its low-stock alert, or sold out after selling in the last 30 days."
      />

      {stock.data && stock.data.length > 1 && (
        <ul
          className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4"
          aria-label="Low stock per location"
        >
          {stock.data.map((s) => (
            <li key={s.location.id}>
              <Card className="h-full">
                <button
                  type="button"
                  className="flex h-full w-full flex-col items-start gap-1 rounded-xl p-4 text-left hover:bg-surface-sunken aria-pressed:ring-2 aria-pressed:ring-primary"
                  aria-pressed={s.location.id === locationId}
                  onClick={() => setChosen(s.location.id)}
                >
                  <span className="font-medium">{s.location.name}</span>
                  <span className="flex flex-wrap gap-1">
                    <Badge tone={s.low ? "warning" : "neutral"}>{s.low} low</Badge>
                    <Badge tone={s.out ? "danger" : "neutral"}>{s.out} sold out</Badge>
                  </span>
                </button>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
          {active.length > 1 && (
            <Select
              aria-label="Location"
              className="w-56"
              value={locationId ?? ""}
              onChange={(e) => setChosen(e.target.value)}
            >
              {active.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          )}
          <span className="flex-1" />
          <Button
            size="sm"
            variant="secondary"
            disabled={!list.data?.length}
            onClick={() =>
              list.data &&
              downloadCsv(
                `reorder_${(shop?.name ?? "location").replace(/\W+/g, "-").toLowerCase()}.csv`,
                [
                  "Product",
                  "Variant",
                  "SKU",
                  "Barcode",
                  "Available",
                  "Low-stock alert",
                  "Sold (30 days)",
                  "Suggested order",
                ],
                list.data.map((r) => [
                  r.product_title,
                  r.variant_title,
                  r.sku,
                  r.barcode,
                  r.available,
                  r.low_stock_threshold,
                  r.sold_30d,
                  r.suggested,
                ]),
              )
            }
          >
            <Download aria-hidden className="size-4" />
            Download CSV
          </Button>
        </div>
        {list.error ? (
          <div className="p-4">
            <Alert tone="danger" title="Couldn't load the list">
              {list.error.message}
            </Alert>
          </div>
        ) : !list.data ? (
          <Skeleton className="m-4 h-24" />
        ) : list.data.length === 0 ? (
          <EmptyState
            icon={<PackageCheck />}
            title="Nothing to reorder"
            description={
              <>
                Set a low-stock alert on items in{" "}
                <Link href="/admin/inventory" className="underline">
                  Inventory
                </Link>{" "}
                to see them here when they run low.
              </>
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <Table aria-label={`Reorder at ${shop?.name ?? "this location"}`}>
              <THead>
                <Tr>
                  <Th>Item</Th>
                  <Th className="text-right">Available</Th>
                  <Th className="text-right">Alert at</Th>
                  <Th className="text-right">Sold, 30 days</Th>
                  <Th className="text-right">Suggested</Th>
                </Tr>
              </THead>
              <TBody>
                {list.data.map((r) => (
                  <Tr key={r.variant_id}>
                    <Td>
                      <Link
                        href={`/admin/products/${r.product_id}`}
                        className="font-medium hover:underline"
                      >
                        {r.product_title}
                      </Link>
                      <span className="block text-xs text-fg-muted">
                        {[r.variant_title !== "Default" && r.variant_title, r.sku && `SKU ${r.sku}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </Td>
                    <Td className="text-right tabular-nums">
                      {r.available <= 0 ? <Badge tone="danger">Sold out</Badge> : r.available}
                    </Td>
                    <Td className="text-right tabular-nums">{r.low_stock_threshold ?? "—"}</Td>
                    <Td className="text-right tabular-nums">{r.sold_30d}</Td>
                    <Td className="text-right font-medium tabular-nums">{r.suggested}</Td>
                  </Tr>
                ))}
              </TBody>
            </Table>
          </div>
        )}
        <p className="border-t border-border px-4 py-3 text-xs text-fg-muted">
          Suggested: what sold here in the last 30 days, plus enough to get back above the alert.
        </p>
      </Card>
    </div>
  );
}
