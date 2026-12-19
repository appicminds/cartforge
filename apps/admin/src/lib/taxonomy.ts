"use client";

import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "./api-client";
import { storeKey, useSession } from "./session";

/** A standard product category (Shopify's Standard Product Taxonomy). */
export interface TaxonomyCategory {
  id: string;
  name: string;
  full_name: string;
}
export interface TaxonomyAttribute {
  handle: string;
  name: string;
  values: string[];
}

const DAY = 24 * 60 * 60 * 1000;

/** Likely categories for a product title (empty until there's a title). */
export function useCategorySuggestions(text: string) {
  const storeId = useSession().store?.store_id;
  const t = text.trim();
  return useQuery({
    queryKey: storeKey(storeId, "taxonomy", "suggest", t),
    queryFn: () =>
      apiRequest<{ data: TaxonomyCategory[] }>(`/taxonomy/suggest?text=${encodeURIComponent(t)}`, {
        storeId,
      }).then((r) => r.data),
    enabled: !!storeId && t.length > 2,
    staleTime: DAY,
  });
}

export function useCategorySearch(q: string) {
  const storeId = useSession().store?.store_id;
  const t = q.trim();
  return useQuery({
    queryKey: storeKey(storeId, "taxonomy", "search", t),
    queryFn: () =>
      apiRequest<{ data: TaxonomyCategory[] }>(`/taxonomy/categories?q=${encodeURIComponent(t)}`, {
        storeId,
      }).then((r) => r.data),
    enabled: !!storeId && t.length > 1,
    staleTime: DAY,
  });
}

/** The options (attributes) that fit a category, with their usual values. */
export function useCategoryAttributes(id: string | null | undefined) {
  const storeId = useSession().store?.store_id;
  return useQuery({
    queryKey: storeKey(storeId, "taxonomy", "category", id ?? ""),
    queryFn: () =>
      apiRequest<{ data: TaxonomyCategory & { attributes: TaxonomyAttribute[] } }>(
        `/taxonomy/categories/${encodeURIComponent(id!)}`,
        { storeId },
      ).then((r) => r.data.attributes),
    enabled: !!storeId && !!id,
    staleTime: DAY,
  });
}

/** Values this store already uses for an option name, most used first. */
export function useUsedOptionValues(name: string) {
  const storeId = useSession().store?.store_id;
  const n = name.trim();
  return useQuery({
    queryKey: storeKey(storeId, "taxonomy", "values", n.toLowerCase()),
    queryFn: () =>
      apiRequest<{ data: string[] }>(`/taxonomy/option-values?name=${encodeURIComponent(n)}`, {
        storeId,
      }).then((r) => r.data),
    enabled: !!storeId && n.length > 0,
    staleTime: 60_000,
  });
}

/** Options most products have, offered when the category doesn't say. */
export const COMMON_OPTIONS = ["Size", "Color", "Length", "Material", "Style"];

/** Built-in values for options the taxonomy doesn't cover (abaya lengths). */
export const EXTRA_VALUES: Record<string, string[]> = {
  length: ['50"', '52"', '54"', '56"', '58"', '60"', '62"'],
};

/** Swatch colours for colour names (taxonomy colours plus common fashion ones). */
const SWATCH: Record<string, string> = {
  beige: "#e8d9b5",
  black: "#111111",
  blue: "#1f4fd6",
  bronze: "#b87333",
  brown: "#7a4a2a",
  clear: "#ffffff",
  gold: "#c9a227",
  gray: "#8a8a8a",
  grey: "#8a8a8a",
  green: "#3c9a46",
  multicolor: "conic-gradient(#e33, #fc3, #3c6, #39f, #c3c, #e33)",
  navy: "#1f2a6b",
  orange: "#f07a1a",
  pink: "#f2a6c0",
  purple: "#7b3fb0",
  red: "#d62828",
  "rose gold": "#e0a899",
  silver: "#c0c0c0",
  white: "#ffffff",
  yellow: "#f5d21f",
  maroon: "#6d1a2a",
  burgundy: "#6d1a2a",
  wine: "#5e1a2b",
  olive: "#6b7a2f",
  cream: "#f6efdc",
  ivory: "#fbf6e9",
  nude: "#e3bc9a",
  mauve: "#b784a7",
  lilac: "#c8a2c8",
  mint: "#a8e6cf",
  teal: "#16807a",
  mustard: "#d1a128",
  khaki: "#b9a77a",
  charcoal: "#36454f",
  camel: "#c19a6b",
  rose: "#d98a94",
  emerald: "#1f8a5b",
  sand: "#d8c3a0",
  taupe: "#8b7d70",
};
export const swatchFor = (value: string): string | undefined => SWATCH[value.trim().toLowerCase()];
export const isColorOption = (name: string) => /^(colou?r|shade)s?$/i.test(name.trim());
