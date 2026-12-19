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

/** Values this store already uses for an option name, most used first, with their picked colours. */
export function useUsedOptionValues(name: string) {
  const storeId = useSession().store?.store_id;
  const n = name.trim();
  return useQuery({
    queryKey: storeKey(storeId, "taxonomy", "values", n.toLowerCase()),
    queryFn: () =>
      apiRequest<{ data: string[]; swatches?: Record<string, string> }>(
        `/taxonomy/option-values?name=${encodeURIComponent(n)}`,
        { storeId },
      ).then((r) => ({ values: r.data, swatches: r.swatches ?? {} })),
    enabled: !!storeId && n.length > 0,
    staleTime: 60_000,
  });
}

/** Options most products have, offered when the category doesn't say. */
export const COMMON_OPTIONS = ["Size", "Color", "Length", "Material", "Style"];

/** Built-in values for options the taxonomy doesn't cover (abaya lengths). */
export const EXTRA_VALUES: Record<string, string[]> = {
  length: ['50"', '52"', '54"', '56"', '58"', '60"', '62"'],
  // Common colours (each has a swatch), for a colour option without a category.
  color: [
    "Black",
    "White",
    "Gray",
    "Navy",
    "Blue",
    "Light blue",
    "Red",
    "Maroon",
    "Pink",
    "Purple",
    "Lilac",
    "Green",
    "Olive",
    "Teal",
    "Yellow",
    "Mustard",
    "Orange",
    "Brown",
    "Beige",
    "Cream",
    "Nude",
    "Gold",
    "Silver",
    "Multicolor",
  ],
};

/** Colour names and their swatches live in @cartforge/types, shared with the storefront. */
export { colorSwatch as swatchFor, isColorOption } from "@cartforge/types";
