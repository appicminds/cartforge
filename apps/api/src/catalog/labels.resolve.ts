import {
  LOW_STOCK_MAX,
  MAX_PRODUCT_LABELS,
  type AutoLabelKey,
  type LabelStyle,
  type StorefrontLabel,
} from "@cartforge/types";

/** A label as the resolver needs it. */
export interface LabelDef {
  id: string;
  key: string;
  name: string;
  style: LabelStyle;
  /** Custom style only. */
  bg_color?: string | null;
  text_color?: string | null;
  position: number;
  kind: "manual" | "auto";
  enabled: boolean;
}

/** What the store's default list looks like (docs/LABELS.md). Automatic ones start switched off. */
export const DEFAULT_LABELS: {
  key: string;
  name: string;
  style: LabelStyle;
  kind: "manual" | "auto";
  days?: number;
}[] = [
  { key: "new", name: "New", style: "neutral", kind: "auto", days: 30 },
  { key: "exclusive", name: "Exclusive", style: "neutral", kind: "manual" },
  { key: "most_desired", name: "Most desired", style: "neutral", kind: "manual" },
  { key: "limited_edition", name: "Limited edition", style: "neutral", kind: "manual" },
  { key: "gift_with_purchase", name: "Gift with purchase", style: "tint", kind: "manual" },
  { key: "back_in_stock", name: "Back in stock", style: "neutral", kind: "auto", days: 7 },
  { key: "new_to_sale", name: "New to sale", style: "tint", kind: "auto", days: 7 },
  { key: "further_reduction", name: "Further reduction", style: "tint", kind: "auto" },
  { key: "low_stock", name: "Low stock", style: "neutral", kind: "auto" },
];

export const DEFAULT_DAYS: Partial<Record<AutoLabelKey, number>> = {
  new: 30,
  new_to_sale: 7,
  back_in_stock: 7,
};

/** Stock facts about a product, from its storefront variants. */
export function isLowStock(
  variants: { available: boolean; stock_left?: number | null }[],
): boolean {
  const buyable = variants.filter((v) => v.available);
  return (
    buyable.length > 0 &&
    buyable.every((v) => v.stock_left != null && v.stock_left <= LOW_STOCK_MAX)
  );
}

/**
 * The labels a product shows, strongest first: picked on the product (in its order), then
 * collection rules and automatic labels by rank. Switched-off labels never show;
 * `hideAuto` keeps only the product's own.
 */
export function resolveLabels(input: {
  own: LabelDef[];
  rules: LabelDef[];
  auto: LabelDef[];
  hideAuto: boolean;
}): StorefrontLabel[] {
  const out: LabelDef[] = [];
  const seen = new Set<string>();
  const add = (l: LabelDef) => {
    if (!l.enabled || seen.has(l.id) || out.length >= MAX_PRODUCT_LABELS) return;
    seen.add(l.id);
    out.push(l);
  };
  input.own.forEach(add);
  if (!input.hideAuto)
    [...input.rules, ...input.auto]
      .sort((a, b) => a.position - b.position || a.key.localeCompare(b.key))
      .forEach(add);
  return out.map((l) =>
    l.style === "custom" && l.bg_color && l.text_color
      ? { key: l.key, text: l.name, style: l.style, bg: l.bg_color, fg: l.text_color }
      : { key: l.key, text: l.name, style: l.style === "custom" ? "neutral" : l.style },
  );
}
