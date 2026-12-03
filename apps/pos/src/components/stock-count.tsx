"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Trash2 } from "lucide-react";
import type { PosCatalogItem } from "@cartforge/types";
import { Alert, Button, Dialog, Field, IconButton, Input } from "@cartforge/ui";
import { lineTitle } from "@/lib/cart";
import { useRegister } from "@/lib/use-register";
import { CameraButton, CameraScanDialog } from "./camera-scan";

interface Line {
  item: PosCatalogItem;
  counted: number;
}

/**
 * Stock count at the shop (POS-3): scan each item on the shelf (every scan adds one) or
 * type the number, then save. Only items in the count change; works offline.
 */
export function StockCountDialog({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: (items: number) => void;
}) {
  const { register, state } = useRegister();
  const [query, setQuery] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const scan = useRef<HTMLInputElement>(null);
  const [camera, setCamera] = useState(false);
  const [hasCamera, setHasCamera] = useState(false);
  useEffect(() => setHasCamera(Boolean(navigator.mediaDevices?.getUserMedia)), []);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setLines([]);
    setNote("");
    setError(null);
  }, [open]);

  const tracked = useMemo(() => state.catalog.filter((i) => i.available !== null), [state.catalog]);
  const q = query.trim().toLowerCase();
  const matches = q
    ? tracked
        .filter(
          (i) =>
            i.barcode === query.trim() ||
            i.sku?.toLowerCase() === q ||
            lineTitle(i).toLowerCase().includes(q),
        )
        .slice(0, 8)
    : [];

  const add = (item: PosCatalogItem) => {
    setLines((ls) => {
      const at = ls.findIndex((l) => l.item.variant_id === item.variant_id);
      if (at === -1) return [{ item, counted: 1 }, ...ls];
      return ls.map((l, i) => (i === at ? { ...l, counted: l.counted + 1 } : l));
    });
    setQuery("");
    setError(null);
    scan.current?.focus();
  };

  const onEnter = () => {
    const exact = tracked.find(
      (i) => i.barcode === query.trim() || (i.sku && i.sku.toLowerCase() === q),
    );
    const pick = exact ?? (matches.length === 1 ? matches[0] : undefined);
    if (pick) add(pick);
    else if (q) setError(matches.length ? "Pick the item below." : `Nothing matches “${query}”.`);
  };

  const save = async () => {
    setBusy(true);
    try {
      await register.recordCount(
        lines.map((l) => ({ variant_id: l.item.variant_id, counted: l.counted })),
        note.trim() || undefined,
      );
      onDone(lines.length);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the count.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !busy && onClose()}
      title="Count stock"
      description={`Scan each item on the shelf at ${state.device?.bootstrap.location.name ?? "this shop"}, or type how many there are. Only the items you count change.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy} disabled={lines.length === 0}>
            Save count
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <CameraScanDialog
          open={camera}
          onClose={() => setCamera(false)}
          onScan={(code) => {
            setCamera(false);
            const hit = tracked.find(
              (i) => i.barcode === code || i.sku?.toLowerCase() === code.toLowerCase(),
            );
            if (hit) add(hit);
            else setError(`Nothing matches “${code}”.`);
          }}
        />
        <div className="flex items-center gap-2">
          <form
            role="search"
            className="relative flex-1"
            onSubmit={(e) => {
              e.preventDefault();
              onEnter();
            }}
          >
            <Search
              aria-hidden
              className="pointer-events-none absolute left-3 top-1/2 size-5 -translate-y-1/2 text-fg-subtle"
            />
            <Input
              ref={scan}
              type="search"
              autoFocus
              aria-label="Scan or search an item to count"
              placeholder="Scan a barcode, or search"
              className="h-11 pl-10"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </form>
          {hasCamera && <CameraButton onClick={() => setCamera(true)} />}
        </div>
        {matches.length > 0 && (
          <ul
            className="divide-y divide-border rounded-lg border border-border"
            aria-label="Matches"
          >
            {matches.map((i) => (
              <li key={i.variant_id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-sunken"
                  onClick={() => add(i)}
                >
                  <span>{lineTitle(i)}</span>
                  <span className="text-xs text-fg-muted">{i.sku ?? i.barcode ?? ""}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {error && <Alert tone="warning" title={error} />}
        {lines.length > 0 ? (
          <ul className="divide-y divide-border" aria-label="Counted items">
            {lines.map((l, idx) => {
              const diff = l.counted - (l.item.available ?? 0);
              return (
                <li key={l.item.variant_id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium">{lineTitle(l.item)}</span>
                    <span className="block text-xs text-fg-muted">
                      Register shows {l.item.available}
                      {diff !== 0 && ` · ${diff > 0 ? "+" : ""}${diff}`}
                    </span>
                  </span>
                  <Field label={`Counted, ${lineTitle(l.item)}`}>
                    {({ id }) => (
                      <Input
                        id={id}
                        type="number"
                        inputMode="numeric"
                        min={0}
                        className="w-20 text-right"
                        value={l.counted}
                        onChange={(e) => {
                          const n = Math.max(0, Math.floor(Number(e.target.value) || 0));
                          setLines((ls) =>
                            ls.map((x, i) => (i === idx ? { ...x, counted: n } : x)),
                          );
                        }}
                      />
                    )}
                  </Field>
                  <IconButton
                    label={`Remove ${lineTitle(l.item)}`}
                    icon={<Trash2 aria-hidden />}
                    onClick={() => setLines((ls) => ls.filter((_, i) => i !== idx))}
                  />
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="py-4 text-center text-sm text-fg-muted">Nothing counted yet.</p>
        )}
        <Field label="Note (optional)">
          {({ id }) => (
            <Input
              id={id}
              value={note}
              maxLength={500}
              placeholder="e.g. Back room shelf B"
              onChange={(e) => setNote(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}
