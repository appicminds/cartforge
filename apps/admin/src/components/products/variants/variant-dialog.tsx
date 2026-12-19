"use client";

import { useEffect, useState } from "react";
import { WEIGHT_UNITS, type WeightUnit } from "@cartforge/validation";
import { Alert, Button, Dialog, Field, Input, Select, cn } from "@cartforge/ui";
import { CountrySelect, MoneyInput } from "./cells";
import type { RowFields, VariantDraftState, VariantRow } from "./draft";

export interface GalleryImage {
  media_asset_id: string;
  url: string;
  thumb_url: string | null;
  alt_text: string | null;
}

/**
 * Every field of one variant. Changes go into the product's unsaved changes (saved with
 * the product's Save), like the table's cells.
 */
export function VariantDialog({
  row,
  draft,
  currency,
  images,
  canAdjust,
  onClose,
}: {
  row: VariantRow | null;
  draft: VariantDraftState;
  currency: string;
  images: GalleryImage[];
  canAdjust: boolean;
  onClose: () => void;
}) {
  const [f, setF] = useState<RowFields | null>(null);
  /** Available at the other locations, as typed (location id → count). */
  const [stock, setStock] = useState<Record<string, string>>({});
  useEffect(() => {
    setF(row ? { ...row.fields } : null);
    setStock(row ? Object.fromEntries(row.levels.map((l) => [l.location_id, l.value])) : {});
  }, [row]);
  const mainName = draft.locations[0]?.name;
  const errors = row ? draft.rowErrors[row.key] : undefined;
  const set =
    <K extends keyof RowFields>(k: K) =>
    (v: RowFields[K]) =>
      setF((s) => (s ? { ...s, [k]: v } : s));

  return (
    <Dialog
      open={Boolean(row && f)}
      onClose={onClose}
      title={row ? row.title : "Variant"}
      description={row && !row.variant ? "New: created when you save the product." : undefined}
      className="w-[min(36rem,calc(100vw-2rem))]"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            onClick={() => {
              if (row && f) {
                draft.editRow([row.key], f);
                for (const l of row.levels)
                  if (stock[l.location_id] !== l.value)
                    draft.editStock([row.key], l.location_id, stock[l.location_id] ?? "0");
              }
              onClose();
            }}
          >
            Done
          </Button>
        </>
      }
    >
      {row && f && (
        <div className="flex max-h-[60vh] flex-col gap-4 overflow-y-auto">
          {errors && Object.keys(errors).length > 0 && (
            <Alert tone="danger" title="Check this variant">
              {Object.values(errors).join(" ")}
            </Alert>
          )}
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Price">
              {({ id }) => (
                <MoneyInput id={id} currency={currency} value={f.price} onValue={set("price")} />
              )}
            </Field>
            <Field label="Compare-at price">
              {({ id }) => (
                <MoneyInput
                  id={id}
                  currency={currency}
                  value={f.compare}
                  onValue={set("compare")}
                />
              )}
            </Field>
            <Field label="Cost per item" hint="Customers never see this.">
              {({ id, describedBy }) => (
                <MoneyInput
                  id={id}
                  aria-describedby={describedBy}
                  currency={currency}
                  value={f.cost}
                  onValue={set("cost")}
                />
              )}
            </Field>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="SKU">
              {({ id }) => (
                <Input
                  id={id}
                  value={f.sku}
                  maxLength={100}
                  onChange={(e) => set("sku")(e.target.value)}
                />
              )}
            </Field>
            <Field label="Barcode (ISBN, UPC, GTIN…)">
              {({ id }) => (
                <Input
                  id={id}
                  value={f.barcode}
                  maxLength={100}
                  onChange={(e) => set("barcode")(e.target.value)}
                />
              )}
            </Field>
          </div>
          <div className="flex flex-col gap-2 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={f.tracking}
                onChange={(e) => set("tracking")(e.target.checked)}
              />
              Track quantity
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                checked={f.cont}
                onChange={(e) => set("cont")(e.target.checked)}
              />
              Continue selling when out of stock
            </label>
          </div>
          {f.tracking && (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field
                label={row.levels.length ? `Available · ${mainName}` : "Available"}
                hint={
                  !canAdjust
                    ? "Someone with inventory access can change stock."
                    : row.reserved > 0
                      ? `${row.reserved} more held for open orders.`
                      : row.levels.length
                        ? "Your main location."
                        : "At your main location."
                }
              >
                {({ id, describedBy }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    inputMode="numeric"
                    disabled={!canAdjust}
                    value={f.available}
                    onChange={(e) => set("available")(e.target.value)}
                  />
                )}
              </Field>
              {row.levels.map((l) => (
                <Field
                  key={l.location_id}
                  label={`Available · ${l.location_name}`}
                  hint={l.reserved > 0 ? `${l.reserved} more held for open orders.` : undefined}
                >
                  {({ id, describedBy }) => (
                    <Input
                      id={id}
                      aria-describedby={describedBy}
                      inputMode="numeric"
                      disabled={!canAdjust}
                      value={stock[l.location_id] ?? "0"}
                      onChange={(e) => setStock((s) => ({ ...s, [l.location_id]: e.target.value }))}
                    />
                  )}
                </Field>
              ))}
              <Field label="Low-stock alert at" hint="Leave blank for no alert.">
                {({ id, describedBy }) => (
                  <Input
                    id={id}
                    aria-describedby={describedBy}
                    inputMode="numeric"
                    value={f.threshold}
                    onChange={(e) => set("threshold")(e.target.value)}
                  />
                )}
              </Field>
            </div>
          )}
          <fieldset className="grid gap-3 sm:grid-cols-3">
            <legend className="mb-1 text-sm font-medium">Shipping</legend>
            <Field label="Weight">
              {({ id }) => (
                <div className="flex gap-1.5">
                  <Input
                    id={id}
                    inputMode="decimal"
                    value={f.weight}
                    onChange={(e) => set("weight")(e.target.value)}
                  />
                  <Select
                    aria-label="Weight unit"
                    className="w-20"
                    value={f.unit}
                    onChange={(e) => set("unit")(e.target.value as WeightUnit)}
                  >
                    {WEIGHT_UNITS.map((u) => (
                      <option key={u} value={u}>
                        {u}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </Field>
            <Field label="Country of origin">
              {({ id }) => <CountrySelect id={id} value={f.origin} onValue={set("origin")} />}
            </Field>
            <Field label="HS code" hint="For customs.">
              {({ id, describedBy }) => (
                <Input
                  id={id}
                  aria-describedby={describedBy}
                  inputMode="numeric"
                  value={f.hs}
                  maxLength={20}
                  onChange={(e) => set("hs")(e.target.value)}
                />
              )}
            </Field>
          </fieldset>
          {images.length > 0 && (
            <fieldset>
              <legend className="mb-1 text-sm">Variant image</legend>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={!f.media}
                  onClick={() => set("media")("")}
                  className={cn(
                    "flex size-14 items-center justify-center rounded-lg border-2 text-xs text-fg-muted",
                    !f.media ? "border-primary" : "border-border",
                  )}
                >
                  None
                </button>
                {images.map((m, i) => (
                  <button
                    key={m.media_asset_id}
                    type="button"
                    aria-pressed={f.media === m.media_asset_id}
                    aria-label={m.alt_text || `Product image ${i + 1}`}
                    onClick={() => set("media")(m.media_asset_id)}
                    className={cn(
                      "size-14 overflow-hidden rounded-lg border-2",
                      f.media === m.media_asset_id ? "border-primary" : "border-transparent",
                    )}
                  >
                    <img src={m.thumb_url ?? m.url} alt="" className="size-full object-cover" />
                  </button>
                ))}
              </div>
            </fieldset>
          )}
        </div>
      )}
    </Dialog>
  );
}
