"use client";

import { useEffect, useMemo, useState } from "react";
import { Minus, Plus, Search, Trash2 } from "lucide-react";
import type { InventoryRow } from "@cartforge/types";
import {
  Alert,
  Button,
  Dialog,
  Field,
  IconButton,
  Input,
  Select,
  Skeleton,
  Textarea,
  useToast,
} from "@cartforge/ui";
import { ApiError } from "@/lib/api-client";
import { useInventoryList } from "@/lib/inventory";
import { useCreateTransfer, useLocations } from "@/lib/locations";
import { useDebounced } from "@/lib/use-debounced";

interface Line {
  variant_id: string;
  label: string;
  sku: string | null;
  available: number;
  quantity: number;
}

const label = (r: InventoryRow) =>
  r.product_type === "variable" ? `${r.product_title} — ${r.variant_title}` : r.product_title;

/**
 * Move stock from one location to another (POS-0). Applied at once: the source goes down
 * and the destination goes up in the same step, and both show in the stock history.
 */
export function TransferDialog({
  open,
  fromLocationId,
  onClose,
}: {
  open: boolean;
  fromLocationId?: string;
  onClose: () => void;
}) {
  const toast = useToast();
  const locations = useLocations();
  const create = useCreateTransfer();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [lineErrors, setLineErrors] = useState<Record<number, string>>({});
  const q = useDebounced(search.trim(), 250);

  useEffect(() => {
    if (!open || !locations.data) return;
    const first = fromLocationId ?? locations.data.find((l) => l.is_default)?.id ?? "";
    setFrom(first);
    setTo(locations.data.find((l) => l.id !== first && l.kind === "shop")?.id ?? "");
    setLines([]);
    setNote("");
    setSearch("");
    setError(null);
    setLineErrors({});
  }, [open, fromLocationId, locations.data]);

  const results = useInventoryList({
    q: q || undefined,
    stock: "all",
    location_id: from || undefined,
    page: 1,
    page_size: 8,
  });
  const candidates = useMemo(
    () =>
      (open && from && q ? (results.data?.data ?? []) : []).filter(
        (r) => r.inventory_tracking && !lines.some((l) => l.variant_id === r.variant_id),
      ),
    [open, from, q, results.data, lines],
  );

  const changeFrom = (id: string) => {
    setFrom(id);
    if (id === to) setTo("");
    // Availability belongs to the old source; start the list again.
    setLines([]);
    setLineErrors({});
  };

  const setQty = (i: number, quantity: number) =>
    setLines((ls) => ls.map((l, j) => (j === i ? { ...l, quantity: Math.max(1, quantity) } : l)));

  const units = lines.reduce((n, l) => n + l.quantity, 0);

  const submit = async () => {
    setError(null);
    setLineErrors({});
    if (!from || !to) return setError("Choose where the stock comes from and where it goes.");
    if (!lines.length) return setError("Add at least one item.");
    const over = Object.fromEntries(
      lines.flatMap((l, i) =>
        l.quantity > l.available ? [[i, `Only ${Math.max(l.available, 0)} available`]] : [],
      ),
    );
    if (Object.keys(over).length) return setLineErrors(over);
    try {
      const t = await create.mutateAsync({
        from_location_id: from,
        to_location_id: to,
        items: lines.map((l) => ({ variant_id: l.variant_id, quantity: l.quantity })),
        ...(note.trim() && { note: note.trim() }),
      });
      toast.success(`Transfer ${t.number}: ${t.total_units} units moved to ${t.to_location.name}`);
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.fields.some((f) => f.path.startsWith("items."))) {
        setLineErrors(
          Object.fromEntries(
            err.fields.map((f) => [Number(f.path.split(".")[1]), f.message] as const),
          ),
        );
      } else {
        setError(err instanceof ApiError ? err.message : "Couldn't move the stock.");
      }
    }
  };

  const others = locations.data?.filter((l) => l.id !== from) ?? [];

  return (
    <Dialog
      open={open}
      onClose={() => !create.isPending && onClose()}
      title="Transfer stock"
      description="Move stock between your locations. It's applied straight away."
      className="w-[min(44rem,calc(100vw-2rem))]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={create.isPending}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} loading={create.isPending} disabled={!lines.length}>
            {units ? `Move ${units} ${units === 1 ? "unit" : "units"}` : "Move stock"}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alert tone="danger" title={error} />}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="From">
            {({ id }) => (
              <Select id={id} value={from} onChange={(e) => changeFrom(e.target.value)}>
                {locations.data?.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="To">
            {({ id }) => (
              <Select id={id} value={to} onChange={(e) => setTo(e.target.value)}>
                <option value="" disabled>
                  Choose a location
                </option>
                {others.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>

        <div className="relative" role="search">
          <Search
            aria-hidden
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
          />
          <Input
            type="search"
            aria-label="Find products to transfer"
            placeholder="Search by product, SKU or barcode"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8"
          />
        </div>
        {q && (
          <div className="max-h-48 overflow-y-auto rounded-lg border border-border">
            {results.isPending ? (
              <Skeleton className="m-2 h-8" />
            ) : candidates.length === 0 ? (
              <p className="p-3 text-sm text-fg-muted">No tracked products match.</p>
            ) : (
              <ul aria-label="Search results" className="divide-y divide-border">
                {candidates.map((r) => (
                  <li key={r.variant_id}>
                    <button
                      type="button"
                      disabled={r.available <= 0}
                      onClick={() => {
                        setLines((ls) => [
                          ...ls,
                          {
                            variant_id: r.variant_id,
                            label: label(r),
                            sku: r.sku,
                            available: r.available,
                            quantity: 1,
                          },
                        ]);
                        setSearch("");
                      }}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-sunken disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <span className="min-w-0 truncate">
                        {label(r)}
                        {r.sku && <span className="ml-2 text-xs text-fg-muted">{r.sku}</span>}
                      </span>
                      <span className="shrink-0 text-xs tabular-nums text-fg-muted">
                        {r.available} available
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {lines.length > 0 && (
          <ul aria-label="Items to transfer" className="divide-y divide-border">
            {lines.map((l, i) => (
              <li key={l.variant_id} className="flex flex-wrap items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{l.label}</p>
                  <p className={lineErrors[i] ? "text-xs text-danger" : "text-xs text-fg-muted"}>
                    {lineErrors[i] ?? `${l.available} available`}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <IconButton
                    label={`One less ${l.label}`}
                    icon={<Minus aria-hidden />}
                    onClick={() => setQty(i, l.quantity - 1)}
                    disabled={l.quantity <= 1}
                  />
                  <Input
                    aria-label={`Quantity of ${l.label}`}
                    inputMode="numeric"
                    className="w-16 text-center tabular-nums"
                    value={String(l.quantity)}
                    onChange={(e) => setQty(i, Number(e.target.value.replace(/\D/g, "")) || 1)}
                  />
                  <IconButton
                    label={`One more ${l.label}`}
                    icon={<Plus aria-hidden />}
                    onClick={() => setQty(i, l.quantity + 1)}
                  />
                  <IconButton
                    label={`Remove ${l.label}`}
                    icon={<Trash2 aria-hidden />}
                    onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}

        <Field label="Note" hint="Optional, e.g. a delivery reference">
          {({ id, describedBy }) => (
            <Textarea
              id={id}
              aria-describedby={describedBy}
              value={note}
              maxLength={500}
              onChange={(e) => setNote(e.target.value)}
              className="min-h-14"
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}
