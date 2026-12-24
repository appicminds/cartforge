"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  History,
  ImageIcon,
  MoreHorizontal,
  Pencil,
  Search,
  Sheet,
  Trash2,
  X,
} from "lucide-react";
import { MAX_VARIANTS, parseMoneyToMinor, formatMoney } from "@cartforge/validation";
import {
  Alert,
  Button,
  Card,
  CardBody,
  CardHeader,
  ConfirmDialog,
  Input,
  Menu,
  Select,
  cn,
  useToast,
  type MenuItem,
} from "@cartforge/ui";
import { MovementsDialog } from "@/components/inventory/movements-dialog";
import { useCategoryAttributes } from "@/lib/taxonomy";
import { BulkEditDialog, type BulkField } from "./variants/bulk-edit-dialog";
import { BulkEditor } from "./variants/bulk-editor";
import { CellError, MoneyInput } from "./variants/cells";
import type { RowFields, VariantDraftState, VariantRow } from "./variants/draft";
import { OptionsEditor } from "./variants/options-editor";
import { VariantDialog, type GalleryImage } from "./variants/variant-dialog";

/**
 * Options and variants (PRD §8.4 F), laid out like Shopify's product page: options at
 * the top, then every variant with its price and stock typed straight into the table,
 * grouped by an option when there are two or more. Everything here is part of the
 * product's unsaved changes and saves with its Save button.
 */
export function VariantsCard({
  draft,
  currency,
  images,
  categoryId,
  canWrite,
  canAdjust,
  productTitle,
  variantHref,
}: {
  draft: VariantDraftState;
  currency: string;
  /** The product's images as currently in the form (variants pick one of them). */
  images: GalleryImage[];
  categoryId: string | null;
  canWrite: boolean;
  canAdjust: boolean;
  productTitle: string;
  /**
   * The variant's own page, or null to edit in a dialog instead (a product not saved
   * yet, or one with unsaved changes the page would lose).
   */
  variantHref?: (variantId: string) => string | null;
}) {
  const attributes = useCategoryAttributes(categoryId);
  const { rows, count } = draft;
  const optionNames = draft.options.map((o) => o.name.trim()).filter(Boolean);

  return (
    <Card>
      <CardHeader title="Variants" />
      <CardBody className="flex flex-col gap-4">
        <OptionsEditor
          draft={draft}
          attributes={attributes.data ?? []}
          readOnly={!canWrite}
          categoryChosen={Boolean(categoryId)}
        />
        {count > MAX_VARIANTS && (
          <Alert
            tone="danger"
            title={`These options make ${count} variants. The most a product can have is ${MAX_VARIANTS}.`}
          />
        )}
        {rows.length > 0 && (
          <VariantsTable
            rows={rows}
            draft={draft}
            currency={currency}
            images={images}
            optionNames={optionNames}
            canWrite={canWrite}
            canAdjust={canAdjust}
            productTitle={productTitle}
            variantHref={variantHref}
          />
        )}
      </CardBody>
    </Card>
  );
}

function priceRange(rows: VariantRow[], currency: string): string {
  const prices = rows
    .map((r) => parseMoneyToMinor(r.fields.price, currency))
    .filter((p): p is number => p !== null && !Number.isNaN(p));
  if (!prices.length) return "";
  const lo = Math.min(...prices);
  const hi = Math.max(...prices);
  return lo === hi
    ? formatMoney(lo, currency)
    : `${formatMoney(lo, currency)} – ${formatMoney(hi, currency)}`;
}

function VariantsTable({
  rows,
  draft,
  currency,
  images,
  optionNames,
  canWrite,
  canAdjust,
  productTitle,
  variantHref,
}: {
  rows: VariantRow[];
  draft: VariantDraftState;
  currency: string;
  images: GalleryImage[];
  optionNames: string[];
  canWrite: boolean;
  canAdjust: boolean;
  productTitle: string;
  variantHref?: (variantId: string) => string | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [query, setQuery] = useState("");
  /** Option index → values shown (none = all). */
  const [filters, setFilters] = useState<Record<number, string[]>>({});
  const [page, setPage] = useState(0);
  const [deleting, setDeleting] = useState<VariantRow[] | null>(null);
  const [sheet, setSheet] = useState<VariantRow[] | null>(null);
  const locations = draft.locations;
  const mainId = locations[0]?.id ?? "";
  /** Location whose stock the table shows ("all" adds them up, read-only). */
  const [loc, setLoc] = useState<string>(mainId);
  useEffect(() => {
    if (loc !== "all" && !locations.some((l) => l.id === loc)) setLoc(mainId);
  }, [locations, loc, mainId]);
  const [groupBy, setGroupBy] = useState(0);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<VariantRow | null>(null);
  const [bulk, setBulk] = useState<BulkField | null>(null);
  const [history, setHistory] = useState<{ variant_id: string; label: string } | null>(null);

  // Rows that no longer exist (an option value removed) drop out of the selection.
  const keys = rows.map((r) => r.key).join(",");
  useEffect(() => {
    const live = new Set(keys.split(","));
    setSelected((s) => new Set([...s].filter((k) => live.has(k))));
  }, [keys]);
  const grouping = optionNames.length >= 2;
  const by = Math.min(groupBy, optionNames.length - 1);
  useEffect(() => {
    if (groupBy >= optionNames.length) setGroupBy(0);
  }, [groupBy, optionNames.length]);

  /** Rows matching the search (title, SKU or barcode) and the value filters. */
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (!q ||
          r.title.toLowerCase().includes(q) ||
          r.fields.sku.toLowerCase().includes(q) ||
          r.fields.barcode.toLowerCase().includes(q)) &&
        Object.entries(filters).every(
          ([i, vals]) => !vals.length || vals.includes(r.combination[Number(i)]!),
        ),
    );
  }, [rows, query, filters]);
  const filtering = Boolean(query.trim()) || Object.values(filters).some((v) => v.length);

  const allGroups = useMemo(() => {
    if (!grouping) return [{ value: "", rows: visible }];
    const map = new Map<string, VariantRow[]>();
    for (const r of visible) {
      const v = r.combination[by]!;
      map.set(v, [...(map.get(v) ?? []), r]);
    }
    return [...map].map(([value, list]) => ({ value, rows: list }));
  }, [visible, grouping, by]);

  // Long lists come in pages: 50 variants, or 25 groups, at a time.
  const perPage = grouping ? 25 : 50;
  const units = grouping ? allGroups.length : visible.length;
  const pages = Math.max(1, Math.ceil(units / perPage));
  const current = Math.min(page, pages - 1);
  useEffect(() => setPage(0), [query, filters, by]);
  const groups = grouping
    ? allGroups.slice(current * perPage, (current + 1) * perPage)
    : [{ value: "", rows: visible.slice(current * perPage, (current + 1) * perPage) }];

  const stockOf = (r: VariantRow, at: string): number => {
    if (at === "all")
      return (
        (Number(r.fields.available) || 0) + r.levels.reduce((n, l) => n + (Number(l.value) || 0), 0)
      );
    if (at === mainId) return Number(r.fields.available) || 0;
    return Number(r.levels.find((l) => l.location_id === at)?.value) || 0;
  };
  const stockText = (r: VariantRow, at: string): string =>
    at === mainId ? r.fields.available : (r.levels.find((l) => l.location_id === at)?.value ?? "0");
  const setStock = (keys: string[], at: string, value: string) => {
    if (at === mainId) draft.editRow(keys, { available: value });
    else draft.editStock(keys, at, value);
  };

  const openVariant = (r: VariantRow) => {
    const href = r.variant ? variantHref?.(r.variant.id) : null;
    if (href) router.push(href);
    else setEditing(r);
  };

  const selectedRows = rows.filter((r) => selected.has(r.key));
  const toggle = (ks: string[], on: boolean) =>
    setSelected((s) => {
      const next = new Set(s);
      for (const k of ks) {
        if (on) next.add(k);
        else next.delete(k);
      }
      return next;
    });
  const errorsShown = (r: VariantRow, f: keyof RowFields) =>
    draft.showErrors || r.fields[f] !== r.base[f] ? draft.rowErrors[r.key]?.[f] : undefined;

  const totalAvailable = rows
    .filter((r) => r.fields.tracking)
    .reduce((n, r) => n + stockOf(r, loc), 0);
  const locName =
    loc === "all" ? "all locations" : (locations.find((l) => l.id === loc)?.name ?? "");

  const bulkItems: MenuItem[] = [
    {
      label: "Open bulk editor",
      icon: <Sheet />,
      onSelect: () => setSheet(selectedRows),
    },
    ...(
      [
        ["price", "Edit prices"],
        ["compare", "Edit compare-at prices"],
        ["cost", "Edit costs"],
        ["sku", "Edit SKUs"],
        ["barcode", "Edit barcodes"],
      ] as const
    ).map(([f, label]) => ({ label, onSelect: () => setBulk(f) })),
    ...(canAdjust
      ? [{ label: "Edit quantities", onSelect: () => setBulk("available" as const) }]
      : []),
    {
      label: "Track quantity",
      onSelect: () => draft.editRow([...selected], { tracking: true }),
    },
    {
      label: "Don't track quantity",
      onSelect: () => draft.editRow([...selected], { tracking: false }),
    },
    {
      label: "Continue selling when out of stock",
      onSelect: () => draft.editRow([...selected], { cont: true }),
    },
    {
      label: "Stop selling when out of stock",
      onSelect: () => draft.editRow([...selected], { cont: false }),
    },
    {
      label: "Delete variants",
      icon: <Trash2 />,
      destructive: true,
      onSelect: () => setDeleting(selectedRows),
    },
  ];

  const confirmDelete = () => {
    if (!deleting) return;
    const keys = deleting.map((r) => r.key);
    if (!draft.deleteRows(keys)) {
      toast.error("A product needs at least one variant.");
    } else {
      setSelected((s) => new Set([...s].filter((k) => !keys.includes(k))));
      toast.success(
        `${keys.length === 1 ? deleting[0]!.title : `${keys.length} variants`} will be deleted when you save.`,
      );
    }
    setDeleting(null);
  };

  const selectBy = (option: number, value: string) =>
    setSelected(new Set(rows.filter((r) => r.combination[option] === value).map((r) => r.key)));

  return (
    <div className="flex flex-col gap-2">
      {(rows.length > 8 || filtering) && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-48 flex-1">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-fg-subtle"
            />
            <Input
              type="search"
              aria-label="Search variants"
              placeholder="Search variants by name, SKU or barcode"
              className="h-8 pl-8"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {draft.options
            .filter((o) => o.name.trim() && o.values.some((v) => v.value.trim()))
            .map((o, i) => {
              const on = filters[i] ?? [];
              return (
                <Menu
                  key={o.key}
                  label={`Filter by ${o.name}`}
                  align="start"
                  triggerClassName={cn(
                    "size-auto h-8 whitespace-nowrap rounded-md border px-2.5 text-sm",
                    on.length
                      ? "border-primary bg-primary/5 text-primary"
                      : "border-border-strong bg-surface text-fg",
                  )}
                  trigger={
                    <span className="inline-flex items-center gap-1">
                      {o.name}
                      {on.length > 0 && `: ${on.length === 1 ? on[0] : on.length}`}
                      <ChevronDown aria-hidden className="size-3.5" />
                    </span>
                  }
                  items={[
                    ...o.values
                      .filter((v) => v.value.trim())
                      .map((v) => {
                        const val = v.value.trim();
                        const checked = on.includes(val);
                        return {
                          label: `${checked ? "✓ " : ""}${val}`,
                          onSelect: () =>
                            setFilters((f) => ({
                              ...f,
                              [i]: checked ? on.filter((x) => x !== val) : [...on, val],
                            })),
                        };
                      }),
                    ...(on.length
                      ? [
                          {
                            label: "Show all",
                            onSelect: () => setFilters((f) => ({ ...f, [i]: [] })),
                          },
                        ]
                      : []),
                  ]}
                />
              );
            })}
          {filtering && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setQuery("");
                setFilters({});
              }}
            >
              <X aria-hidden /> Clear
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        {canWrite && (
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1" aria-label="Select variants">
            <span className="text-fg-muted">Select</span>
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => setSelected(new Set(visible.map((r) => r.key)))}
            >
              All
            </button>
            <button
              type="button"
              className="text-primary hover:underline"
              onClick={() => setSelected(new Set())}
            >
              None
            </button>
            {draft.options
              .filter((o) => o.name.trim() && o.values.some((v) => v.value.trim()))
              .map((o, i) => (
                <Menu
                  key={o.key}
                  label={`Select by ${o.name}`}
                  triggerClassName="size-auto h-auto whitespace-nowrap text-primary hover:bg-transparent hover:text-primary hover:underline inline-flex items-center gap-0.5"
                  trigger={
                    <>
                      {o.name} <ChevronDown aria-hidden className="size-3.5" />
                    </>
                  }
                  items={o.values
                    .filter((v) => v.value.trim())
                    .map((v) => ({ label: v.value, onSelect: () => selectBy(i, v.value.trim()) }))}
                />
              ))}
          </div>
        )}
        {locations.length > 1 && (
          <label className="ml-auto flex items-center gap-2 text-fg-muted">
            Stock at
            <Select
              aria-label="Show stock at"
              value={loc}
              onChange={(e) => setLoc(e.target.value)}
              className="h-8 w-auto"
            >
              <option value="all">All locations</option>
              {locations.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </label>
        )}
        {grouping && (
          <label
            className={cn(
              "flex items-center gap-2 text-fg-muted",
              locations.length <= 1 && "ml-auto",
            )}
          >
            Group by
            <Select
              aria-label="Group variants by"
              value={String(by)}
              onChange={(e) => setGroupBy(Number(e.target.value))}
              className="h-8 w-auto"
            >
              {optionNames.map((n, i) => (
                <option key={n} value={i}>
                  {n}
                </option>
              ))}
            </Select>
          </label>
        )}
      </div>

      {selected.size > 0 && canWrite && (
        <div
          className="flex items-center gap-3 rounded-lg bg-surface-sunken px-3 py-2 text-sm"
          role="region"
          aria-label="Bulk actions"
        >
          <span className="font-medium">{selected.size} selected</span>
          <Menu
            label="Bulk actions"
            align="start"
            trigger={
              <span className="inline-flex items-center gap-1">
                Bulk actions <ChevronDown aria-hidden className="size-3.5" />
              </span>
            }
            triggerClassName="size-auto h-8 whitespace-nowrap rounded-md border border-border-strong bg-surface px-2.5 text-sm text-fg"
            items={bulkItems}
          />
          <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())}>
            Clear
          </Button>
        </div>
      )}

      <div className="-mx-4 overflow-x-auto">
        <table className="w-full min-w-[34rem] text-sm">
          <caption className="sr-only">Variants</caption>
          <thead>
            <tr className="border-y border-border bg-surface-sunken/60 text-left text-xs font-medium text-fg-muted">
              {canWrite && (
                <th className="w-10 py-2 pl-4">
                  <input
                    type="checkbox"
                    aria-label="Select all variants"
                    className="size-4 accent-primary"
                    checked={visible.length > 0 && visible.every((r) => selected.has(r.key))}
                    ref={(el) => {
                      if (el)
                        el.indeterminate =
                          visible.some((r) => selected.has(r.key)) &&
                          !visible.every((r) => selected.has(r.key));
                    }}
                    onChange={(e) =>
                      toggle(
                        visible.map((r) => r.key),
                        e.target.checked,
                      )
                    }
                  />
                </th>
              )}
              <th className={cn("py-2", !canWrite && "pl-4")}>Variant</th>
              <th className="w-36 py-2">Price</th>
              <th className="w-28 py-2">
                Available
                {locations.length > 1 && (
                  <span className="block font-normal text-fg-subtle">
                    {loc === "all" ? "All locations" : locations.find((l) => l.id === loc)?.name}
                  </span>
                )}
              </th>
              <th className="w-12 py-2 pr-4">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-sm text-fg-muted">
                  No variants match.
                </td>
              </tr>
            )}
            {groups.map((g) => {
              const open = !grouping || !collapsed.has(g.value);
              const gKeys = g.rows.map((r) => r.key);
              const gSel = gKeys.filter((k) => selected.has(k)).length;
              return (
                <Fragment key={g.value || "all"}>
                  {grouping && (
                    <GroupRow
                      value={g.value}
                      rows={g.rows}
                      open={open}
                      selectedCount={gSel}
                      canWrite={canWrite}
                      currency={currency}
                      images={images}
                      onToggleOpen={() =>
                        setCollapsed((c) => {
                          const next = new Set(c);
                          if (next.has(g.value)) next.delete(g.value);
                          else next.add(g.value);
                          return next;
                        })
                      }
                      onSelect={(on) => toggle(gKeys, on)}
                      onPrice={(price) => draft.editRow(gKeys, { price })}
                      available={g.rows
                        .filter((r) => r.fields.tracking)
                        .reduce((n, r) => n + stockOf(r, loc), 0)}
                    />
                  )}
                  {open &&
                    g.rows.map((r) => (
                      <VariantLine
                        key={r.key}
                        row={r}
                        nested={grouping}
                        label={
                          grouping ? r.combination.filter((_, i) => i !== by).join(" / ") : r.title
                        }
                        selected={selected.has(r.key)}
                        canWrite={canWrite}
                        canAdjust={canAdjust}
                        currency={currency}
                        images={images}
                        errorOf={(f) => errorsShown(r, f)}
                        onSelect={(on) => toggle([r.key], on)}
                        onEdit={(patch) => draft.editRow([r.key], patch)}
                        stock={{
                          editable: loc !== "all",
                          text: loc === "all" ? String(stockOf(r, "all")) : stockText(r, loc),
                          onChange: (v) => setStock([r.key], loc, v),
                        }}
                        menu={[
                          ...(canWrite
                            ? [
                                {
                                  label: "Edit variant",
                                  icon: <Pencil />,
                                  onSelect: () => openVariant(r),
                                },
                              ]
                            : []),
                          ...(r.variant
                            ? [
                                {
                                  label: "Stock history",
                                  icon: <History />,
                                  onSelect: () =>
                                    setHistory({
                                      variant_id: r.variant!.id,
                                      label: `${productTitle} — ${r.title}`,
                                    }),
                                },
                              ]
                            : []),
                          ...(canWrite
                            ? [
                                {
                                  label: "Delete variant",
                                  icon: <Trash2 />,
                                  destructive: true,
                                  onSelect: () => setDeleting([r]),
                                },
                              ]
                            : []),
                        ]}
                        onOpen={() => openVariant(r)}
                      />
                    ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-fg-muted">
        <p>
          Total inventory at {locations.length > 1 ? locName : "your main location"}:{" "}
          {totalAvailable} available
          {draft.deletedCount > 0 &&
            ` · ${draft.deletedCount} variant${draft.deletedCount === 1 ? "" : "s"} to delete on save`}
        </p>
        {pages > 1 && (
          <nav aria-label="Variant pages" className="flex items-center gap-2">
            <span>
              {grouping ? "Groups" : "Variants"} {current * perPage + 1}–
              {Math.min(units, (current + 1) * perPage)} of {units}
            </span>
            <Button
              size="icon"
              variant="secondary"
              aria-label="Previous page of variants"
              disabled={current === 0}
              onClick={() => setPage(current - 1)}
            >
              <ChevronLeft aria-hidden />
            </Button>
            <Button
              size="icon"
              variant="secondary"
              aria-label="Next page of variants"
              disabled={current >= pages - 1}
              onClick={() => setPage(current + 1)}
            >
              <ChevronRight aria-hidden />
            </Button>
          </nav>
        )}
      </div>

      <VariantDialog
        row={editing}
        draft={draft}
        currency={currency}
        images={images}
        canAdjust={canAdjust}
        onClose={() => setEditing(null)}
      />
      <BulkEditDialog
        field={bulk}
        rows={selectedRows}
        draft={draft}
        currency={currency}
        onClose={() => setBulk(null)}
      />
      <MovementsDialog target={history} onClose={() => setHistory(null)} />
      <BulkEditor
        rows={sheet}
        draft={draft}
        currency={currency}
        canAdjust={canAdjust}
        onClose={() => setSheet(null)}
      />
      <ConfirmDialog
        open={Boolean(deleting)}
        title={
          deleting?.length === 1
            ? `Delete ${deleting[0]!.title}?`
            : `Delete ${deleting?.length ?? 0} variants?`
        }
        description={
          <>
            {deleting?.length === 1 ? "This variant is" : "These variants are"} deleted when you
            save the product.
            {deleting?.some((r) => r.variant && r.variant.inventory.on_hand > 0) &&
              " The stock recorded on them goes with them."}{" "}
            Past orders keep their copies.
          </>
        }
        confirmLabel="Delete"
        destructive
        onClose={() => setDeleting(null)}
        onConfirm={confirmDelete}
      />
    </div>
  );
}

function Thumb({ row, images }: { row: VariantRow; images: GalleryImage[] }) {
  const img = images.find((m) => m.media_asset_id === row.fields.media);
  return img ? (
    <img
      src={img.thumb_url ?? img.url}
      alt=""
      className="size-9 shrink-0 rounded-md border border-border object-cover"
    />
  ) : (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-md border border-dashed border-border text-fg-subtle">
      <ImageIcon aria-hidden className="size-4" />
    </span>
  );
}

function GroupRow({
  value,
  rows,
  open,
  selectedCount,
  canWrite,
  currency,
  images,
  onToggleOpen,
  onSelect,
  onPrice,
  available,
}: {
  value: string;
  rows: VariantRow[];
  open: boolean;
  selectedCount: number;
  canWrite: boolean;
  currency: string;
  images: GalleryImage[];
  onToggleOpen: () => void;
  onSelect: (on: boolean) => void;
  onPrice: (price: string) => void;
  /** Available over the group's tracked variants, at the location shown. */
  available: number;
}) {
  const prices = new Set(rows.map((r) => r.fields.price));
  const same = prices.size === 1 ? [...prices][0]! : null;
  const [price, setPrice] = useState(same ?? "");
  useEffect(() => setPrice(same ?? ""), [same]);
  const tracked = rows.some((r) => r.fields.tracking);
  return (
    <tr className="border-b border-border bg-surface">
      {canWrite && (
        <td className="py-2 pl-4 align-middle">
          <input
            type="checkbox"
            aria-label={`Select all ${value} variants`}
            className="size-4 accent-primary"
            checked={selectedCount === rows.length}
            ref={(el) => {
              if (el) el.indeterminate = selectedCount > 0 && selectedCount < rows.length;
            }}
            onChange={(e) => onSelect(e.target.checked)}
          />
        </td>
      )}
      <td className={cn("py-2", !canWrite && "pl-4")}>
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={open}
          className="flex items-center gap-2 text-left"
        >
          <Thumb row={rows[0]!} images={images} />
          <span className="flex flex-col">
            <span className="font-semibold text-fg">{value}</span>
            <span className="flex items-center gap-0.5 text-xs text-fg-muted">
              {rows.length} variant{rows.length === 1 ? "" : "s"}
              {open ? (
                <ChevronDown aria-hidden className="size-3.5" />
              ) : (
                <ChevronRight aria-hidden className="size-3.5" />
              )}
            </span>
          </span>
        </button>
      </td>
      <td className="py-2 pr-2">
        {canWrite ? (
          <MoneyInput
            aria-label={`Price for all ${value}`}
            currency={currency}
            value={price}
            placeholder={same === null ? priceRange(rows, currency) : undefined}
            onValue={setPrice}
            onBlur={() => {
              if (price.trim() && price !== same) onPrice(price);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                if (price.trim() && price !== same) onPrice(price);
              }
            }}
          />
        ) : (
          <span className="tabular-nums">{priceRange(rows, currency)}</span>
        )}
      </td>
      <td className="py-2 pr-2 tabular-nums text-fg-muted">{tracked ? available : "—"}</td>
      <td className="pr-4" />
    </tr>
  );
}

function VariantLine({
  row,
  nested,
  label,
  selected,
  canWrite,
  canAdjust,
  currency,
  images,
  errorOf,
  onSelect,
  onEdit,
  stock,
  menu,
  onOpen,
}: {
  stock: { editable: boolean; text: string; onChange: (v: string) => void };
  row: VariantRow;
  nested: boolean;
  label: string;
  selected: boolean;
  canWrite: boolean;
  canAdjust: boolean;
  currency: string;
  images: GalleryImage[];
  errorOf: (f: keyof RowFields) => string | undefined;
  onSelect: (on: boolean) => void;
  onEdit: (patch: Partial<RowFields>) => void;
  menu: MenuItem[];
  onOpen: () => void;
}) {
  const f = row.fields;
  const priceErr = errorOf("price") ?? errorOf("compare") ?? errorOf("cost");
  const availErr = errorOf("available");
  const otherErr = errorOf("sku") ?? errorOf("barcode") ?? errorOf("media") ?? errorOf("threshold");
  const idBase = `variant-${row.key.replace(/[^a-z0-9]/gi, "")}`;
  return (
    <tr
      className={cn(
        "border-b border-border",
        selected && "bg-primary/5",
        nested && "bg-surface-sunken/30",
      )}
    >
      {canWrite && (
        <td className="py-2 pl-4 align-top">
          <input
            type="checkbox"
            aria-label={`Select ${row.title}`}
            className="mt-2.5 size-4 accent-primary"
            checked={selected}
            onChange={(e) => onSelect(e.target.checked)}
          />
        </td>
      )}
      <td className={cn("py-2 align-top", !canWrite && "pl-4")}>
        <button
          type="button"
          onClick={onOpen}
          disabled={!canWrite}
          className={cn("flex items-center gap-2 text-left", nested && "pl-6")}
        >
          <Thumb row={row} images={images} />
          <span className="flex flex-col">
            <span className="font-medium text-fg">{label}</span>
            {(f.sku || !row.variant) && (
              <span className="text-xs text-fg-muted">
                {[f.sku, !row.variant && "New"].filter(Boolean).join(" · ")}
              </span>
            )}
          </span>
        </button>
        <CellError id={`${idBase}-other`} message={otherErr} />
      </td>
      <td className="py-2 pr-2 align-top">
        {canWrite ? (
          <>
            <MoneyInput
              aria-label={`Price for ${row.title}`}
              aria-describedby={priceErr ? `${idBase}-price` : undefined}
              currency={currency}
              value={f.price}
              invalid={Boolean(priceErr)}
              onValue={(price) => onEdit({ price })}
            />
            <CellError id={`${idBase}-price`} message={priceErr} />
          </>
        ) : (
          <span className="tabular-nums">
            {f.price ? priceRange([row], currency) : <span className="text-danger">No price</span>}
          </span>
        )}
      </td>
      <td className="py-2 pr-2 align-top">
        {!f.tracking ? (
          <span className="inline-block pt-1.5 text-xs text-fg-subtle">Not tracked</span>
        ) : canWrite && canAdjust && stock.editable ? (
          <>
            <Input
              aria-label={`Available for ${row.title}`}
              aria-describedby={availErr ? `${idBase}-avail` : undefined}
              inputMode="numeric"
              className="tabular-nums"
              value={stock.text}
              invalid={Boolean(availErr)}
              onChange={(e) => stock.onChange(e.target.value)}
            />
            <CellError id={`${idBase}-avail`} message={availErr} />
          </>
        ) : (
          <span className="inline-block pt-1.5 tabular-nums">{stock.text}</span>
        )}
      </td>
      <td className="py-2 pr-4 align-top">
        {menu.length > 0 && (
          <Menu label={`Actions for ${row.title}`} trigger={<MoreHorizontal />} items={menu} />
        )}
      </td>
    </tr>
  );
}
