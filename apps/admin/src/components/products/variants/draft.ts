"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProductDetail, ProductVariantSummary } from "@cartforge/types";
import {
  MAX_OPTION_VALUES,
  MAX_OPTIONS,
  MAX_VARIANTS,
  applyRenames,
  combinationCount,
  comboKey,
  comboTitle,
  minorToDecimalString,
  parseMoneyToMinor,
  planVariants,
  type ExistingVariant,
  type OptionRenames,
  type ProductOptionsApplyInput,
  type VariantDraft,
  type WeightUnit,
} from "@cartforge/validation";
import { ApiError } from "@/lib/api-client";

/**
 * The product page's variants, edited beside the product form and saved with the same
 * Save button (as `variant_setup`). Options and values keep stable keys, so renaming
 * one in place keeps its variants, and edits typed in the table follow a row even when
 * its values are renamed.
 */

export interface DraftValue {
  key: string;
  value: string;
  /** The saved value this one was renamed from; null when added in this edit. */
  original: string | null;
  /** The colour picked for it ("#16807a"); none = its name's colour, if it has one. */
  swatch?: string | null;
}
export interface DraftOption {
  key: string;
  name: string;
  original: string | null;
  /** Category attribute the option follows (values come from its standard list). */
  linked: string | null;
  values: DraftValue[];
}

export interface RowFields {
  price: string;
  compare: string;
  cost: string;
  sku: string;
  barcode: string;
  /** Available to sell at the main location (on hand − reserved), as typed. */
  available: string;
  threshold: string;
  tracking: boolean;
  cont: boolean;
  media: string;
  weight: string;
  unit: WeightUnit;
  /** Country of origin (ISO code) or "". */
  origin: string;
  hs: string;
}
export type RowField = keyof RowFields;
export type RowErrors = Partial<Record<RowField, string>>;

export interface VariantRow {
  /** Stable while values are renamed: the value keys, joined. */
  key: string;
  combination: string[];
  title: string;
  /** The saved variant this row keeps; null for a variant this save creates. */
  variant: ProductVariantSummary | null;
  base: RowFields;
  fields: RowFields;
  /** Units held by open orders at the main location (on hand = available + reserved). */
  reserved: number;
  /** Stock at the other active locations. */
  levels: RowLevel[];
}

export interface RowLevel {
  location_id: string;
  location_name: string;
  /** Available there, as saved and as typed. */
  base: string;
  value: string;
  reserved: number;
}

/** An active stock location (main first). */
export interface DraftLocation {
  id: string;
  name: string;
}

export interface Removal {
  title: string;
  sku: string | null;
  on_hand: number;
}

/** Product-level values a brand-new variant starts from on a product not saved yet. */
export interface DraftFallback {
  price: string;
  compare: string;
  cost: string;
  tracking: boolean;
  cont: boolean;
}

const uid = () => crypto.randomUUID();
const norm = (s: string) => s.trim().toLowerCase();

function fromProduct(p: ProductDetail | undefined): DraftOption[] {
  return (p?.options ?? []).map((o) => ({
    key: o.id,
    name: o.name,
    original: o.name,
    linked: o.linked,
    values: o.values.map((v) => ({
      key: v.id,
      value: v.value,
      original: v.value,
      swatch: v.swatch,
    })),
  }));
}

/** `{ swatches }` for the values that have a picked colour, or nothing when none do. */
function swatchesOf(values: { value: string; swatch?: string | null }[]) {
  const picked = values.filter((v) => v.swatch);
  return picked.length
    ? { swatches: Object.fromEntries(picked.map((v) => [v.value, v.swatch!])) }
    : {};
}

/** Options as they would be saved: named, with their distinct non-empty values. */
export function cleanOptions(options: DraftOption[]) {
  return options
    .map((o) => {
      const seen = new Set<string>();
      const values = o.values.filter((v) => {
        const k = norm(v.value);
        if (!k || seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      return { option: o, name: o.name.trim(), values };
    })
    .filter((o) => o.name && o.values.length);
}

/** Problems that stop an option from being saved, by option key. */
export function optionProblems(options: DraftOption[]): Record<string, string> {
  const out: Record<string, string> = {};
  const names = new Map<string, number>();
  for (const o of options) names.set(norm(o.name), (names.get(norm(o.name)) ?? 0) + 1);
  for (const o of options) {
    const filled = o.values.filter((v) => v.value.trim());
    const distinct = new Set(filled.map((v) => norm(v.value)));
    if (!o.name.trim()) out[o.key] = "Give the option a name, like Size or Color.";
    else if ((names.get(norm(o.name)) ?? 0) > 1) out[o.key] = "Each option needs its own name.";
    else if (!filled.length) out[o.key] = "Add at least one value.";
    else if (distinct.size !== filled.length) out[o.key] = "Each value can only be used once.";
    else if (filled.length > MAX_OPTION_VALUES)
      out[o.key] = `Up to ${MAX_OPTION_VALUES} values per option.`;
  }
  return out;
}

function renamesOf(options: DraftOption[]): OptionRenames {
  const out: OptionRenames = { options: [], values: [] };
  for (const { option, name, values } of cleanOptions(options)) {
    if (option.original && option.original !== name)
      out.options.push({ from: option.original, to: name });
    for (const v of values)
      if (v.original && v.original !== v.value.trim())
        out.values.push({ option: name, from: v.original, to: v.value.trim() });
  }
  return out;
}

function fieldsOf(v: ProductVariantSummary, currency: string, mainId?: string): RowFields {
  const main = v.levels.find((l) => l.location_id === mainId) ?? v.levels[0];
  return {
    price: minorToDecimalString(v.price_minor, currency),
    compare: minorToDecimalString(v.compare_at_minor, currency),
    cost: minorToDecimalString(v.cost_minor, currency),
    sku: v.sku ?? "",
    barcode: v.barcode ?? "",
    available: String(main?.available ?? v.inventory.available),
    threshold: v.inventory.low_stock_threshold?.toString() ?? "",
    tracking: v.inventory_tracking,
    cont: v.continue_selling,
    media: v.media_asset_id ?? "",
    weight: v.weight === null ? "" : String(v.weight),
    unit: v.weight_unit,
    origin: v.country_of_origin ?? "",
    hs: v.hs_code ?? "",
  };
}

const WEIGHT = /^\d{1,7}(\.\d{1,3})?$/;

export const ROW_FIELD_OF: Record<string, RowField> = {
  price_minor: "price",
  compare_at_minor: "compare",
  cost_minor: "cost",
  sku: "sku",
  barcode: "barcode",
  on_hand: "available",
  low_stock_threshold: "threshold",
  media_asset_id: "media",
  inventory_tracking: "tracking",
  continue_selling: "cont",
  levels: "available",
  weight: "weight",
  weight_unit: "unit",
  country_of_origin: "origin",
  hs_code: "hs",
};

export function useVariantDraft({
  product,
  currency,
  fallback,
  locations: activeLocations,
}: {
  product: ProductDetail | undefined;
  currency: string;
  fallback: DraftFallback;
  /** The store's active locations, main first (the product's own levels while loading). */
  locations?: DraftLocation[];
}) {
  const [options, setOptions] = useState<DraftOption[]>(() => fromProduct(product));
  const [edits, setEdits] = useState<Record<string, Partial<RowFields>>>({});
  /** Typed stock at the other locations: row key → location id → available. */
  const [stockEdits, setStockEdits] = useState<Record<string, Record<string, string>>>({});
  /** Rows deleted on their own (row keys). */
  const [deleted, setDeleted] = useState<Set<string>>(() => new Set());
  const [serverErrors, setServerErrors] = useState<Record<string, RowErrors>>({});
  const [showErrors, setShowErrors] = useState(false);

  const existing: ExistingVariant[] = useMemo(
    () =>
      (product?.variants ?? []).map((v) => ({
        id: v.id,
        title: v.title,
        position: v.position,
        values: Object.fromEntries(v.option_values.map((ov) => [ov.option, ov.value])),
      })),
    [product],
  );

  const locations = useMemo<DraftLocation[]>(
    () =>
      activeLocations?.length
        ? activeLocations
        : (product?.variants[0]?.levels ?? []).map((l) => ({
            id: l.location_id,
            name: l.location_name,
          })),
    [activeLocations, product],
  );
  const mainId = locations[0]?.id;
  const others = locations.slice(1);

  const clean = useMemo(() => cleanOptions(options), [options]);
  const renames = useMemo(() => renamesOf(options), [options]);
  const input = useMemo(
    () =>
      clean.map((o) => ({
        name: o.name,
        ...(o.option.linked && { linked: o.option.linked }),
        values: o.values.map((v) => v.value.trim()),
        ...swatchesOf(o.values.map((v) => ({ value: v.value.trim(), swatch: v.swatch }))),
      })),
    [clean],
  );
  /** Combinations the options allow (an upper bound on the variant count). */
  const count = combinationCount(input);

  /** Row key (value keys joined) ↔ combination, for the current options. */
  const keyOf = useMemo(
    () => clean.map((o) => new Map(o.values.map((v) => [norm(v.value), v.key]))),
    [clean],
  );
  const rowKey = useCallback(
    (combination: string[]) => combination.map((v, i) => keyOf[i]!.get(norm(v))!).join("|"),
    [keyOf],
  );
  const deletedCombos = useMemo(() => {
    const valueOf = clean.map((o) => new Map(o.values.map((v) => [v.key, v.value.trim()])));
    const out: string[][] = [];
    for (const k of deleted) {
      const parts = k.split("|");
      if (parts.length !== valueOf.length) continue;
      const combo = parts.map((p, i) => valueOf[i]!.get(p));
      if (combo.every((x): x is string => x !== undefined)) out.push(combo);
    }
    return out;
  }, [deleted, clean]);

  const plan = useMemo(
    () =>
      input.length && count <= MAX_VARIANTS
        ? planVariants(input, applyRenames(existing, renames), { deleted: deletedCombos })
        : null,
    [input, count, existing, renames, deletedCombos],
  );

  const rows: VariantRow[] = useMemo(() => {
    if (!plan) return [];
    const byId = new Map((product?.variants ?? []).map((v) => [v.id, v]));
    const kept = new Map(plan.keep.map((k) => [comboKey(k.combination), k.variant_id]));
    const first = plan.keep[0] ? byId.get(plan.keep[0].variant_id) : product?.variants[0];
    const template: RowFields = first
      ? {
          ...fieldsOf(first, currency, mainId),
          sku: "",
          barcode: "",
          available: "0",
          threshold: "",
          media: "",
        }
      : {
          price: fallback.price,
          compare: fallback.compare,
          cost: fallback.cost,
          sku: "",
          barcode: "",
          available: "0",
          threshold: "",
          tracking: fallback.tracking,
          cont: fallback.cont,
          media: "",
          weight: "",
          unit: "kg",
          origin: "",
          hs: "",
        };
    return plan.ordered.map((combination) => {
      const key = rowKey(combination);
      const id = kept.get(comboKey(combination));
      const variant = id ? (byId.get(id) ?? null) : null;
      const base = variant ? fieldsOf(variant, currency, mainId) : template;
      const level = (locId: string | undefined) =>
        variant?.levels.find((l) => l.location_id === locId);
      return {
        key,
        combination,
        title: comboTitle(combination),
        variant,
        base,
        fields: { ...base, ...edits[key] },
        reserved: level(mainId)?.reserved ?? 0,
        levels: others.map((loc) => {
          const saved = String(level(loc.id)?.available ?? 0);
          return {
            location_id: loc.id,
            location_name: loc.name,
            base: saved,
            value: stockEdits[key]?.[loc.id] ?? saved,
            reserved: level(loc.id)?.reserved ?? 0,
          };
        }),
      };
    });
  }, [plan, rowKey, product, currency, fallback, edits, stockEdits, mainId, others]);

  /** Variants this save removes because an option or value went (not deleted one by one). */
  const removals: Removal[] = useMemo(() => {
    if (!plan) return [];
    const byId = new Map((product?.variants ?? []).map((v) => [v.id, v]));
    const gone = new Set(deletedCombos.map(comboKey));
    const renamed = new Map(applyRenames(existing, renames).map((e) => [e.id, e]));
    return plan.remove
      .filter((r) => {
        const vals = renamed.get(r.id)?.values ?? {};
        const lookup = new Map(Object.entries(vals).map(([k, v]) => [norm(k), v]));
        const combo = input.map((o) => lookup.get(norm(o.name)) ?? "");
        return !gone.has(comboKey(combo));
      })
      .map((r) => {
        const v = byId.get(r.id);
        return { title: r.title, sku: v?.sku ?? null, on_hand: v?.inventory.on_hand ?? 0 };
      });
  }, [plan, product, deletedCombos, existing, renames, input]);

  const problems = useMemo(() => optionProblems(options), [options]);

  const optionsChanged = useMemo(() => {
    const saved = (product?.options ?? []).map((o) => ({
      name: o.name,
      ...(o.linked && { linked: o.linked }),
      values: o.values.map((v) => v.value),
      ...swatchesOf(o.values),
    }));
    return JSON.stringify(saved) !== JSON.stringify(input) || options.length !== clean.length;
  }, [product, input, options.length, clean.length]);

  const rowChanged = (r: VariantRow) =>
    (Object.keys(r.base) as RowField[]).some((f) => r.fields[f] !== r.base[f]) ||
    r.levels.some((l) => l.value !== l.base);
  const rowsChanged = rows.some(rowChanged) || deletedCombos.length > 0;
  // A new product's variants are always "changes": they are created with it.
  const dirty = optionsChanged || rowsChanged || (!product && input.length > 0);

  /** Field problems in the table, worked out from what was typed. */
  const rowErrors = useMemo(() => {
    const out: Record<string, RowErrors> = {};
    for (const r of rows) {
      const e: RowErrors = { ...serverErrors[r.key] };
      const money = (f: "price" | "compare" | "cost") => {
        const m = parseMoneyToMinor(r.fields[f], currency);
        if (Number.isNaN(m)) e[f] = "Enter an amount like 19.99";
        return Number.isNaN(m) ? null : m;
      };
      const price = money("price");
      const compare = money("compare");
      money("cost");
      if (price !== null && compare !== null && compare <= price)
        e.compare = "Must be higher than the price";
      if (
        r.fields.tracking &&
        (!/^\d{1,7}$/.test(r.fields.available.trim()) ||
          r.levels.some((l) => !/^\d{1,7}$/.test(l.value.trim())))
      )
        e.available = "Enter a whole number";
      if (r.fields.weight.trim() && !WEIGHT.test(r.fields.weight.trim()))
        e.weight = "Enter a weight like 0.5";
      if (r.fields.origin && !/^[A-Z]{2}$/.test(r.fields.origin)) e.origin = "Choose a country";
      if (r.fields.hs.trim() && !/^\d{6,13}$/.test(r.fields.hs.replace(/[.\s]/g, "")))
        e.hs = "Use 6 to 13 digits";
      if (r.fields.threshold.trim() && !/^\d{1,7}$/.test(r.fields.threshold.trim()))
        e.threshold = "Enter a whole number";
      if (Object.keys(e).length) out[r.key] = e;
    }
    return out;
  }, [rows, serverErrors, currency]);

  const setOptionsSafe = useCallback((next: (o: DraftOption[]) => DraftOption[]) => {
    setOptions((o) => next(o).slice(0, MAX_OPTIONS));
  }, []);

  const editRow = useCallback((keys: string[], patch: Partial<RowFields>) => {
    setEdits((e) => {
      const next = { ...e };
      for (const k of keys) next[k] = { ...next[k], ...patch };
      return next;
    });
    setServerErrors((s) => {
      const next = { ...s };
      for (const k of keys) {
        if (!next[k]) continue;
        const left = { ...next[k] };
        for (const f of Object.keys(patch) as RowField[]) delete left[f];
        next[k] = left;
      }
      return next;
    });
  }, []);

  const editStock = useCallback((keys: string[], locationId: string, value: string) => {
    setStockEdits((e) => {
      const next = { ...e };
      for (const k of keys) next[k] = { ...next[k], [locationId]: value };
      return next;
    });
  }, []);

  /**
   * Deletes variants on their own (Shopify's "Delete variant"). A value none of the
   * remaining variants use is taken off its option. At least one variant stays.
   */
  const deleteRows = useCallback(
    (keys: string[]): boolean => {
      const gone = new Set(keys);
      const left = rows.filter((r) => !gone.has(r.key));
      if (!left.length) return false;
      setDeleted((d) => new Set([...d, ...keys]));
      const used = clean.map((_, i) => new Set(left.map((r) => norm(r.combination[i]!))));
      const cleanKeys = new Map(clean.map((c, i) => [c.option.key, i]));
      setOptions((opts) =>
        opts.map((o) => {
          const i = cleanKeys.get(o.key);
          if (i === undefined) return o;
          return {
            ...o,
            values: o.values.filter((v) => !v.value.trim() || used[i]!.has(norm(v.value))),
          };
        }),
      );
      return true;
    },
    [rows, clean],
  );

  const reset = useCallback((p: ProductDetail | undefined) => {
    setOptions(fromProduct(p));
    setEdits({});
    setStockEdits({});
    setDeleted(new Set());
    setServerErrors({});
    setShowErrors(false);
  }, []);

  // Server-side changes (stock sold, another tab) refresh the draft when nothing is unsaved.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const serverKey = product
    ? `${product.updated_at}|${product.variants.map((v) => `${v.id}:${v.levels.map((l) => `${l.on_hand}/${l.available}`).join(";")}`).join(",")}`
    : "";
  useEffect(() => {
    if (product && !dirtyRef.current) reset(product);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- react to server-side changes only
  }, [serverKey]);

  /**
   * The save payload, or why it can't be saved yet. `null` setup = nothing to send.
   */
  const build = useCallback(
    (
      confirm_removals = false,
    ):
      | { ok: true; setup: ProductOptionsApplyInput | null; removals: Removal[] }
      | { ok: false; message: string } => {
      if (!dirty) return { ok: true, setup: null, removals: [] };
      if (Object.keys(problems).length) {
        setShowErrors(true);
        return { ok: false, message: "Finish your variant options before saving." };
      }
      if (count > MAX_VARIANTS)
        return {
          ok: false,
          message: `These options make ${count} variants; the most is ${MAX_VARIANTS}.`,
        };
      if (Object.keys(rowErrors).length) {
        setShowErrors(true);
        return { ok: false, message: "Fix the highlighted variants before saving." };
      }
      const money = (v: string) => parseMoneyToMinor(v, currency);
      // A new product sends every variant; a saved one only new and changed variants.
      const variants: VariantDraft[] = rows
        .filter((r) => !product || !r.variant || rowChanged(r))
        .map((r) => {
          const f = r.fields;
          const d: VariantDraft = {
            combination: r.combination,
            price_minor: money(f.price),
            compare_at_minor: money(f.compare),
            cost_minor: money(f.cost),
            sku: f.sku.trim() || null,
            barcode: f.barcode.trim() || null,
            inventory_tracking: f.tracking,
            continue_selling: f.cont,
          };
          const changed = (k: RowField) => f[k] !== r.base[k] || (!r.variant && Boolean(f[k]));
          if (changed("media")) d.media_asset_id = f.media || null;
          if (changed("threshold"))
            d.low_stock_threshold = f.threshold.trim() ? Number(f.threshold) : null;
          if (changed("weight") || changed("unit")) {
            d.weight = f.weight.trim() ? Number(f.weight) : null;
            d.weight_unit = f.unit;
          }
          if (changed("origin")) d.country_of_origin = f.origin || null;
          if (changed("hs")) d.hs_code = f.hs.trim() || null;
          if (f.tracking) {
            const startTracking = !r.base.tracking;
            const avail = Number(f.available);
            if (
              mainId &&
              (f.available !== r.base.available || (!r.variant && avail > 0) || startTracking)
            )
              d.on_hand = avail + r.reserved;
            const levels = r.levels
              .filter(
                (l) => l.value !== l.base || (!r.variant && Number(l.value) > 0) || startTracking,
              )
              .map((l) => ({ location_id: l.location_id, on_hand: Number(l.value) + l.reserved }));
            if (levels.length) d.levels = levels;
          }
          return d;
        });
      const hasRenames = renames.options.length || renames.values.length;
      return {
        ok: true,
        removals,
        setup: {
          options: input,
          ...(hasRenames && { renames }),
          ...(variants.length && { variants }),
          ...(deletedCombos.length && { deleted: deletedCombos }),
          // Variants deleted one by one were confirmed when deleted.
          ...((confirm_removals || (!removals.length && plan?.remove.length)) && {
            confirm_removals: true,
          }),
        },
      };
    },

    [
      dirty,
      problems,
      count,
      rowErrors,
      rows,
      renames,
      input,
      removals,
      currency,
      product,
      mainId,
      deletedCombos,
      plan,
    ],
  );

  /**
   * Puts the server's errors on the right rows (`variants.<i>.<field>`). Returns the
   * error with those fields taken out, for the rest of the form.
   */
  const takeServerErrors = useCallback(
    (err: unknown): unknown => {
      if (!(err instanceof ApiError) || !err.fields.length) return err;
      const mine: Record<string, RowErrors> = {};
      // Errors point into the variants that were sent (`variants.<i>`), not every row.
      const sent = rows.filter((r) => !product || !r.variant || rowChanged(r));
      const rest = err.fields.filter((f) => {
        const m = /^(?:variant_setup\.)?variants\.(\d+)\.([a-z_]+)/.exec(f.path);
        const row = m ? sent[Number(m[1])] : undefined;
        if (!m || !row) return !/^(?:variant_setup\.)?variants?\b/.test(f.path);
        const field = ROW_FIELD_OF[m[2]!] ?? "price";
        mine[row.key] = { ...mine[row.key], [field]: f.message.replace(/^[^:]+: /, "") };
        return false;
      });
      setServerErrors(mine);
      if (Object.keys(mine).length) setShowErrors(true);
      return new ApiError(err.status, err.code, err.message, err.requestId, rest);
    },

    [rows, product],
  );

  return {
    options,
    setOptions: setOptionsSafe,
    rows,
    count,
    removals,
    problems,
    rowErrors,
    showErrors,
    dirty,
    variable: input.length > 0,
    locations,
    deletedCount: deletedCombos.length,
    editRow,
    editStock,
    deleteRows,
    reset,
    build,
    takeServerErrors,
    newOption: (): DraftOption => ({
      key: uid(),
      name: "",
      original: null,
      linked: null,
      values: [{ key: uid(), value: "", original: null }],
    }),
    newValue: (): DraftValue => ({ key: uid(), value: "", original: null }),
  };
}

export type VariantDraftState = ReturnType<typeof useVariantDraft>;
