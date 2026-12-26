"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { PERMISSIONS, type WishlistWantedProduct } from "@cartforge/types";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  Input,
  Skeleton,
  Table,
  TBody,
  Td,
  Th,
  THead,
  Tr,
  useToast,
} from "@cartforge/ui";
import { formatDate } from "@/lib/format";
import { useSession } from "@/lib/session";
import { useDebounced } from "@/lib/use-debounced";
import { useMostWanted, useNotifyNow, type WantedParams } from "@/lib/wishlist";

const FILTERS: [WantedParams["filter"], string][] = [
  ["all", "All"],
  ["sold_out", "Sold out"],
  ["low", "Low stock"],
];
const num = new Intl.NumberFormat();

/** The stock badge: what a merchant needs to restock first. */
export function StockBadge({ p }: { p: WishlistWantedProduct }) {
  if (p.stock === "sold_out")
    return (
      <Badge tone="danger">
        {p.sold_out_variants.length ? `Sold out in ${p.sold_out_variants.join(", ")}` : "Sold out"}
      </Badge>
    );
  if (p.available === null) return <Badge>In stock</Badge>;
  if (p.stock === "low") return <Badge tone="warning">{num.format(p.available)} left</Badge>;
  return <Badge tone="success">{num.format(p.available)} in stock</Badge>;
}

/** Apps → Wishlist → Most wanted: saves and Notify me requests per product. */
export function MostWanted() {
  const asked = useSearchParams().get("filter");
  const [filter, setFilter] = useState<WantedParams["filter"]>(
    FILTERS.find(([v]) => v === asked)?.[0] ?? "all",
  );
  const [q, setQ] = useState("");
  const query = useDebounced(q, 300);
  const list = useMostWanted({ filter, q: query || undefined });
  const notify = useNotifyNow();
  const toast = useToast();
  const { can } = useSession();
  const canEmail = can(PERMISSIONS.WISHLIST_MANAGE);
  const rows = list.data ?? [];

  const send = (p: WishlistWantedProduct) =>
    notify.mutate(p.product_id, {
      onSuccess: (r) =>
        toast.success(
          r.sent === 1 ? "1 shopper emailed" : `${num.format(r.sent)} shoppers emailed`,
        ),
      onError: (e) => toast.error(e.message),
    });

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-lg font-semibold text-fg">Most wanted</h2>
        <p className="text-sm text-fg-muted">
          Saves and Notify me requests per product. Waiting shoppers are emailed by themselves when
          stock comes back.
        </p>
      </div>
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-border p-3">
          <div role="tablist" aria-label="Stock" className="flex gap-1">
            {FILTERS.map(([v, label]) => (
              <Button
                key={v}
                role="tab"
                aria-selected={filter === v}
                size="sm"
                variant={filter === v ? "secondary" : "ghost"}
                onClick={() => setFilter(v)}
              >
                {label}
              </Button>
            ))}
          </div>
          <Input
            aria-label="Search products"
            placeholder="Search products"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="ml-auto w-full sm:w-64"
          />
        </div>
        {list.isPending ? (
          <div className="p-4">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : list.isError ? (
          <div className="p-4">
            <Alert tone="danger" title="Couldn't load products">
              {list.error.message}
            </Alert>
          </div>
        ) : !rows.length ? (
          <EmptyState
            title={query || filter !== "all" ? "No products match" : "Nothing saved yet"}
            description={
              query || filter !== "all"
                ? undefined
                : "When shoppers tap the heart or ask to be told when a size is back, the products show up here."
            }
          />
        ) : (
          <Table>
            <THead>
              <Tr>
                <Th>Product</Th>
                <Th className="text-right">Saves</Th>
                <Th className="text-right">Waiting for stock</Th>
                <Th>Stock</Th>
                <Th className="hidden lg:table-cell">Last saved</Th>
                <Th>
                  <span className="sr-only">Actions</span>
                </Th>
              </Tr>
            </THead>
            <TBody>
              {rows.map((p) => (
                <Tr key={p.product_id} data-testid="wanted-row">
                  <Td>
                    <Link
                      href={`/admin/products/${p.product_id}`}
                      className="flex items-center gap-3 hover:underline"
                    >
                      {p.image_url ? (
                        <img
                          src={p.image_url}
                          alt=""
                          className="size-10 shrink-0 rounded-md border border-border object-cover"
                        />
                      ) : (
                        <span className="size-10 shrink-0 rounded-md border border-border bg-surface-sunken" />
                      )}
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-fg">{p.title}</span>
                        {p.variant_title && (
                          <span className="block text-xs text-fg-muted">{p.variant_title}</span>
                        )}
                      </span>
                    </Link>
                  </Td>
                  <Td className="text-right tabular-nums">{num.format(p.saves)}</Td>
                  <Td className="text-right tabular-nums">
                    {p.waiting ? num.format(p.waiting) : "–"}
                  </Td>
                  <Td>
                    <StockBadge p={p} />
                  </Td>
                  <Td className="hidden text-fg-muted lg:table-cell">
                    {p.last_saved_at ? formatDate(p.last_saved_at) : "–"}
                  </Td>
                  <Td className="text-right">
                    {p.waiting > 0 && canEmail && (
                      <Button
                        size="sm"
                        variant={p.stock === "sold_out" ? "secondary" : "primary"}
                        disabled={p.stock === "sold_out" || notify.isPending}
                        title={
                          p.stock === "sold_out"
                            ? "Still sold out. Shoppers are emailed by themselves when it's back."
                            : undefined
                        }
                        onClick={() => send(p)}
                      >
                        {p.stock === "sold_out"
                          ? `Email ${num.format(p.waiting)} waiting`
                          : `Email ${num.format(p.waiting)} waiting now`}
                      </Button>
                    )}
                  </Td>
                </Tr>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
      <p className="text-xs text-fg-muted">
        &quot;Email waiting now&quot; sends right away instead of waiting for the next check. It is
        greyed out while the item is still sold out.
      </p>
    </div>
  );
}
