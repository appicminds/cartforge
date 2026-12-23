"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { WEIGHT_UNITS, type WeightUnit } from "@cartforge/validation";
import { Button, Dialog, Input, Select, cn } from "@cartforge/ui";
import { CountrySelect, MoneyInput } from "./cells";
import type { RowFields, VariantDraftState, VariantRow } from "./draft";

type Kind = "text" | "money" | "count" | "bool" | "unit" | "country";

interface Column {
  id: string;
  label: string;
  kind: Kind;
  get: (r: VariantRow) => string | boolean;
  set: (keys: string[], v: string | boolean) => void;
  /** Width class for the column. */
  width: string;
}

const PER_PAGE = 100;

/**
 * A spreadsheet of the selected variants (Shopify's bulk editor): one row per variant,
 * a column per field, a top row that fills a whole column, and arrow keys/Enter to move
 * between cells. Edits go into the product's unsaved changes and save with its Save.
 */
export function BulkEditor({
  rows,
  draft,
  currency,
  canAdjust,
  onClose,
}: {
  /** The variants to edit; null = closed. */
  rows: VariantRow[] | null;
  draft: VariantDraftState;
  currency: string;
  canAdjust: boolean;
  onClose: () => void;
}) {
  const open = Boolean(rows);
  // Keep the opening set of variants (rows re-render as edits come in).
  const keys = useMemo(() => rows?.map((r) => r.key) ?? [], [rows]);
  const live = useMemo(() => {
    const byKey = new Map(draft.rows.map((r) => [r.key, r]));
    return keys.map((k) => byKey.get(k)).filter((r): r is VariantRow => Boolean(r));
  }, [keys, draft.rows]);

  const field =
    (f: keyof RowFields) =>
    (ks: string[], v: string | boolean): void =>
      draft.editRow(ks, { [f]: v } as Partial<RowFields>);

  const locations = draft.locations;
  const mainId = locations[0]?.id;
  const columns: Column[] = useMemo(
    () => [
      {
        id: "price",
        label: "Price",
        kind: "money",
        get: (r) => r.fields.price,
        set: field("price"),
        width: "w-32",
      },
      {
        id: "compare",
        label: "Compare-at price",
        kind: "money",
        get: (r) => r.fields.compare,
        set: field("compare"),
        width: "w-32",
      },
      {
        id: "cost",
        label: "Cost per item",
        kind: "money",
        get: (r) => r.fields.cost,
        set: field("cost"),
        width: "w-32",
      },
      {
        id: "sku",
        label: "SKU",
        kind: "text",
        get: (r) => r.fields.sku,
        set: field("sku"),
        width: "w-36",
      },
      {
        id: "barcode",
        label: "Barcode",
        kind: "text",
        get: (r) => r.fields.barcode,
        set: field("barcode"),
        width: "w-36",
      },
      ...(canAdjust
        ? locations.map<Column>((l) => ({
            id: l.id === mainId ? "stock:main" : `stock:${l.id}`,
            label: locations.length > 1 ? `Available · ${l.name}` : "Available",
            kind: "count",
            get: (r) =>
              l.id === mainId
                ? r.fields.available
                : (r.levels.find((x) => x.location_id === l.id)?.value ?? "0"),
            set: (ks, v) =>
              l.id === mainId
                ? draft.editRow(ks, { available: String(v) })
                : draft.editStock(ks, l.id, String(v)),
            width: "w-24",
          }))
        : []),
      {
        id: "tracking",
        label: "Track quantity",
        kind: "bool",
        get: (r) => r.fields.tracking,
        set: field("tracking"),
        width: "w-20",
      },
      {
        id: "cont",
        label: "Sell when out of stock",
        kind: "bool",
        get: (r) => r.fields.cont,
        set: field("cont"),
        width: "w-20",
      },
      {
        id: "weight",
        label: "Weight",
        kind: "text",
        get: (r) => r.fields.weight,
        set: field("weight"),
        width: "w-24",
      },
      {
        id: "unit",
        label: "Unit",
        kind: "unit",
        get: (r) => r.fields.unit,
        set: field("unit"),
        width: "w-20",
      },
      {
        id: "hs",
        label: "HS code",
        kind: "text",
        get: (r) => r.fields.hs,
        set: field("hs"),
        width: "w-32",
      },
      {
        id: "origin",
        label: "Country of origin",
        kind: "country",
        get: (r) => r.fields.origin,
        set: field("origin"),
        width: "w-44",
      },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps -- field() only wraps draft.editRow
    [draft.editRow, draft.editStock, locations, mainId, canAdjust],
  );

  const [shown, setShown] = useState<Set<string>>(
    () => new Set(["price", "compare", "sku", "stock:main", "weight"]),
  );
  const cols = columns.filter((c) => shown.has(c.id));

  const [page, setPage] = useState(0);
  useEffect(() => setPage(0), [keys]);
  const pages = Math.max(1, Math.ceil(live.length / PER_PAGE));
  const slice = live.slice(page * PER_PAGE, (page + 1) * PER_PAGE);

  const grid = useRef<HTMLTableElement>(null);
  /** Arrow keys and Enter move between cells (row, column), like a spreadsheet. */
  const onKey = (e: KeyboardEvent<HTMLElement>, row: number, col: number) => {
    const to = (r: number, c: number) => {
      const el = grid.current?.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`);
      if (!el) return false;
      e.preventDefault();
      el.focus();
      if (el instanceof HTMLInputElement) el.select();
      return true;
    };
    const input = e.currentTarget instanceof HTMLInputElement ? e.currentTarget : null;
    const atStart = !input || (input.selectionStart === 0 && input.selectionEnd === 0);
    const atEnd = !input || input.selectionStart === input.value.length;
    if (e.key === "ArrowDown" || (e.key === "Enter" && !e.shiftKey)) to(row + 1, col);
    else if (e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey)) to(row - 1, col);
    else if (e.key === "ArrowLeft" && atStart) to(row, col - 1);
    else if (e.key === "ArrowRight" && atEnd) to(row, col + 1);
  };

  const cell = (
    c: Column,
    value: string | boolean,
    onValue: (v: string | boolean) => void,
    label: string,
    pos: { row: number; col: number },
    error?: string,
  ) => {
    const common = {
      "aria-label": label,
      "data-cell": `${pos.row}:${pos.col}`,
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => onKey(e, pos.row, pos.col),
    };
    switch (c.kind) {
      case "bool":
        return (
          <input
            type="checkbox"
            className="size-4 accent-primary"
            checked={value === true}
            onChange={(e) => onValue(e.target.checked)}
            {...common}
          />
        );
      case "money":
        return (
          <MoneyInput
            currency={currency}
            value={String(value)}
            onValue={onValue}
            invalid={Boolean(error)}
            className="h-8"
            {...common}
          />
        );
      case "unit":
        return (
          <Select
            className="h-8"
            value={String(value)}
            onChange={(e) => onValue(e.target.value as WeightUnit)}
            {...common}
          >
            {WEIGHT_UNITS.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </Select>
        );
      case "country":
        return (
          <CountrySelect className="h-8" value={String(value)} onValue={onValue} {...common} />
        );
      default:
        return (
          <Input
            className={cn("h-8", c.kind === "count" && "tabular-nums")}
            inputMode={c.kind === "count" ? "numeric" : undefined}
            value={String(value)}
            invalid={Boolean(error)}
            onChange={(e) => onValue(e.target.value)}
            {...common}
          />
        );
    }
  };

  const errorFor = (r: VariantRow, c: Column): string | undefined => {
    const e = draft.rowErrors[r.key];
    if (!e) return undefined;
    if (c.id.startsWith("stock:")) return e.available;
    return e[c.id as keyof RowFields];
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={`Bulk edit ${live.length} variant${live.length === 1 ? "" : "s"}`}
      description="Type in any cell; arrow keys and Enter move between cells. The top row fills a whole column. Changes save with the product."
      className="w-[min(90rem,calc(100vw-2rem))]"
      footer={
        <>
          {pages > 1 && (
            <div className="mr-auto flex items-center gap-2 text-sm text-fg-muted">
              <Button
                size="icon"
                variant="secondary"
                aria-label="Previous page of the bulk editor"
                disabled={page === 0}
                onClick={() => setPage(page - 1)}
              >
                <ChevronLeft aria-hidden />
              </Button>
              {page * PER_PAGE + 1}–{Math.min(live.length, (page + 1) * PER_PAGE)} of {live.length}
              <Button
                size="icon"
                variant="secondary"
                aria-label="Next page of the bulk editor"
                disabled={page >= pages - 1}
                onClick={() => setPage(page + 1)}
              >
                <ChevronRight aria-hidden />
              </Button>
            </div>
          )}
          <Button onClick={onClose}>Done</Button>
        </>
      }
    >
      <fieldset className="mb-3 flex flex-wrap gap-x-4 gap-y-1.5 text-sm">
        <legend className="mb-1 text-xs font-medium text-fg-muted">Columns</legend>
        {columns.map((c) => (
          <label key={c.id} className="flex items-center gap-1.5">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={shown.has(c.id)}
              onChange={(e) =>
                setShown((s) => {
                  const next = new Set(s);
                  if (e.target.checked) next.add(c.id);
                  else next.delete(c.id);
                  return next;
                })
              }
            />
            {c.label}
          </label>
        ))}
      </fieldset>
      <div className="max-h-[60vh] overflow-auto rounded-lg border border-border">
        <table ref={grid} className="w-max min-w-full border-collapse text-sm">
          <caption className="sr-only">Variants to edit</caption>
          <thead className="sticky top-0 z-10 bg-surface-sunken text-left text-xs font-medium text-fg-muted">
            <tr>
              <th className="sticky left-0 z-10 min-w-48 bg-surface-sunken px-3 py-2">Variant</th>
              {cols.map((c) => (
                <th key={c.id} className={cn("px-1.5 py-2", c.width)}>
                  {c.label}
                </th>
              ))}
            </tr>
            <tr className="border-b border-border bg-surface">
              <th className="sticky left-0 z-10 bg-surface px-3 py-1.5 text-xs font-normal text-fg-muted">
                Apply to all
              </th>
              {cols.map((c, ci) => (
                <td key={c.id} className="px-1.5 py-1.5">
                  <FillCell
                    column={c}
                    render={(value, onValue) =>
                      cell(c, value, onValue, `${c.label} for all`, { row: -1, col: ci })
                    }
                    onApply={(v) => c.set(keys, v)}
                  />
                </td>
              ))}
            </tr>
          </thead>
          <tbody>
            {slice.map((r, ri) => (
              <tr key={r.key} className="border-b border-border last:border-b-0">
                <th
                  scope="row"
                  className="sticky left-0 bg-surface px-3 py-1 text-left font-medium whitespace-nowrap"
                >
                  {r.title}
                </th>
                {cols.map((c, ci) => {
                  const err = errorFor(r, c);
                  return (
                    <td key={c.id} className="px-1.5 py-1 align-top" title={err}>
                      {cell(
                        c,
                        c.get(r),
                        (v) => c.set([r.key], v),
                        `${c.label} for ${r.title}`,
                        { row: ri, col: ci },
                        err,
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Dialog>
  );
}

/** The top row: type a value, then Enter (or leave the cell) to fill the whole column. */
function FillCell({
  column,
  render,
  onApply,
}: {
  column: Column;
  render: (value: string | boolean, onValue: (v: string | boolean) => void) => ReactNode;
  onApply: (v: string | boolean) => void;
}) {
  const [value, setValue] = useState<string | boolean>(
    column.kind === "bool" ? false : column.kind === "unit" ? "kg" : "",
  );
  const immediate = column.kind === "bool" || column.kind === "unit" || column.kind === "country";
  return (
    <div
      onBlur={() => {
        if (!immediate && value !== "") onApply(value);
      }}
      onKeyDown={(e) => {
        if (!immediate && e.key === "Enter" && value !== "") {
          e.preventDefault();
          e.stopPropagation();
          onApply(value);
        }
      }}
    >
      {render(value, (v) => {
        setValue(v);
        if (immediate) onApply(v);
      })}
    </div>
  );
}
