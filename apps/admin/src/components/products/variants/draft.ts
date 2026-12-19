"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ProductDetail, ProductVariantSummary } from "@cartforge/types";
import {
  MAX_OPTION_VALUES,
  MAX_OPTIONS,
  MAX_VARIANTS,
  applyRenames,
  comboKey,
  comboTitle,
  minorToDecimalString,
  parseMoneyToMinor,
  planVariants,
  type ExistingVariant,
  type OptionRenames,
  type ProductOptionsApplyInput,
  type VariantDraft,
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
}
export interface DraftOption {
  key: string;
  name: string;
  original: string | null;
  values: DraftValue[];
}

export interface RowFields {
  price: string;
  compare: string;
  cost: string;
  sku: string;
  barcode: string;
  /** Available to sell (on hand − reserved), as typed. */
  available: string;
  threshold: string;
  tracking: boolean;
  cont: boolean;
  media: string;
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
  /** Units held by open orders (on hand = available + reserved). */
  reserved: number;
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
    values: o.values.map((v) => ({ key: v.id, value: v.value, original: v.value })),
  }));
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

function fieldsOf(v: ProductVariantSummary, currency: string): RowFields {
  return {
    price: minorToDecimalString(v.price_minor, currency),
    compare: minorToDecimalString(v.compare_at_minor, currency),
    cost: minorToDecimalString(v.cost_minor, currency),
    sku: v.sku ?? "",
    barcode: v.barcode ?? "",
    available: String(v.inventory.available),
    threshold: v.inventory.low_stock_threshold?.toString() ?? "",
    tracking: v.inventory_tracking,
    cont: v.continue_selling,
    media: v.media_asset_id ?? "",
  };
}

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
};

export function useVariantDraft({
  product,
  currency,
  fallback,
}: {
  product: ProductDetail | undefined;
  currency: string;
  fallback: DraftFallback;
}) {
  const [options, setOptions] = useState<DraftOption[]>(() => fromProduct(product));
  const [edits, setEdits] = useState<Record<string, Partial<RowFields>>>({});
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

  const clean = useMemo(() => cleanOptions(options), [options]);
  const renames = useMemo(() => renamesOf(options), [options]);
  const input = useMemo(
    () => clean.map((o) => ({ name: o.name, values: o.values.map((v) => v.value.trim()) })),
    [clean],
  );
  const count = input.length ? input.reduce((n, o) => n * o.values.length, 1) : 0;

  const plan = useMemo(
    () => (product ? planVariants(input, applyRenames(existing, renames)) : null),
    [product, input, existing, renames],
  );

  const rows: VariantRow[] = useMemo(() => {
    if (!input.length || count > MAX_VARIANTS) return [];
    const byId = new Map((product?.variants ?? []).map((v) => [v.id, v]));
    const kept = new Map(plan?.keep.map((k) => [comboKey(k.combination), k.variant_id]) ?? []);
    const first = plan?.keep[0] ? byId.get(plan.keep[0].variant_id) : product?.variants[0];
    const template: RowFields = first
      ? { ...fieldsOf(first, currency), sku: "", barcode: "", available: "0", threshold: "" }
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
        };
    const keyOf = clean.map((o) => new Map(o.values.map((v) => [norm(v.value), v.key])));
    const combos = input.reduce<string[][]>(
      (acc, o) => acc.flatMap((c) => o.values.map((v) => [...c, v])),
      [[]],
    );
    return combos.map((combination) => {
      const key = combination.map((v, i) => keyOf[i]!.get(norm(v))!).join("|");
      const id = kept.get(comboKey(combination));
      const variant = id ? (byId.get(id) ?? null) : null;
      const base = variant ? fieldsOf(variant, currency) : template;
      return {
        key,
        combination,
        title: comboTitle(combination),
        variant,
        base,
        fields: { ...base, ...edits[key] },
        reserved: variant ? variant.inventory.on_hand - variant.inventory.available : 0,
      };
    });
  }, [input, count, clean, plan, product, currency, fallback, edits]);

  const removals: Removal[] = useMemo(() => {
    if (!plan) return [];
    const byId = new Map((product?.variants ?? []).map((v) => [v.id, v]));
    return plan.remove.map((r) => {
      const v = byId.get(r.id);
      return { title: r.title, sku: v?.sku ?? null, on_hand: v?.inventory.on_hand ?? 0 };
    });
  }, [plan, product]);

  const problems = useMemo(() => optionProblems(options), [options]);

  const optionsChanged = useMemo(() => {
    const saved = (product?.options ?? []).map((o) => ({
      name: o.name,
      values: o.values.map((v) => v.value),
    }));
    return JSON.stringify(saved) !== JSON.stringify(input) || options.length !== clean.length;
  }, [product, input, options.length, clean.length]);

  const rowsChanged = rows.some((r) =>
    (Object.keys(r.base) as RowField[]).some((f) => r.fields[f] !== r.base[f]),
  );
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
      if (r.fields.tracking && !/^\d{1,7}$/.test(r.fields.available.trim()))
        e.available = "Enter a whole number";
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

  const reset = useCallback((p: ProductDetail | undefined) => {
    setOptions(fromProduct(p));
    setEdits({});
    setServerErrors({});
    setShowErrors(false);
  }, []);

  // Server-side changes (stock sold, another tab) refresh the draft when nothing is unsaved.
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;
  const serverKey = product
    ? `${product.updated_at}|${product.variants.map((v) => `${v.id}:${v.inventory.on_hand}:${v.inventory.available}`).join(",")}`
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
      const variants: VariantDraft[] = rows.map((r) => {
        const f = r.fields;
        const money = (v: string) => parseMoneyToMinor(v, currency);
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
        if (f.media !== r.base.media || (!r.variant && f.media)) d.media_asset_id = f.media || null;
        if (f.threshold !== r.base.threshold || (!r.variant && f.threshold))
          d.low_stock_threshold = f.threshold.trim() ? Number(f.threshold) : null;
        const avail = Number(f.available);
        if (
          f.tracking &&
          (f.available !== r.base.available || (!r.variant && avail > 0) || !r.base.tracking)
        )
          d.on_hand = avail + r.reserved;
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
          ...(confirm_removals && { confirm_removals: true }),
        },
      };
    },
    [dirty, problems, count, rowErrors, rows, renames, input, removals, currency],
  );

  /**
   * Puts the server's errors on the right rows (`variants.<i>.<field>`). Returns the
   * error with those fields taken out, for the rest of the form.
   */
  const takeServerErrors = useCallback(
    (err: unknown): unknown => {
      if (!(err instanceof ApiError) || !err.fields.length) return err;
      const mine: Record<string, RowErrors> = {};
      const rest = err.fields.filter((f) => {
        const m = /^(?:variant_setup\.)?variants\.(\d+)\.([a-z_]+)/.exec(f.path);
        const row = m ? rows[Number(m[1])] : undefined;
        if (!m || !row) return !/^(?:variant_setup\.)?variants?\b/.test(f.path);
        const field = ROW_FIELD_OF[m[2]!] ?? "price";
        mine[row.key] = { ...mine[row.key], [field]: f.message.replace(/^[^:]+: /, "") };
        return false;
      });
      setServerErrors(mine);
      if (Object.keys(mine).length) setShowErrors(true);
      return new ApiError(err.status, err.code, err.message, err.requestId, rest);
    },
    [rows],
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
    editRow,
    reset,
    build,
    takeServerErrors,
    newOption: (): DraftOption => ({
      key: uid(),
      name: "",
      original: null,
      values: [{ key: uid(), value: "", original: null }],
    }),
    newValue: (): DraftValue => ({ key: uid(), value: "", original: null }),
  };
}

export type VariantDraftState = ReturnType<typeof useVariantDraft>;
