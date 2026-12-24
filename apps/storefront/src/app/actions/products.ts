"use server";

import { createElement, type ReactNode } from "react";
import { ProductCards } from "@/components/product-card";
import { storefront } from "@/lib/api";

const LOCALE = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const int = (n: unknown, min: number, max: number) =>
  typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : null;

/**
 * The next page of the New arrivals section ("Load more products as shoppers
 * scroll"): newest products, rendered as cards. Public catalog data only.
 */
export async function loadNewArrivals(input: {
  page: number;
  page_size: number;
  /** At most this many of the page (the section's "Stop after" limit). */
  take: number;
  locale?: string;
}): Promise<{ cards: ReactNode; count: number; hasMore: boolean } | null> {
  const page = int(input.page, 2, 50);
  const pageSize = int(input.page_size, 2, 12);
  const take = int(input.take, 1, 12);
  if (!page || !pageSize || !take) return null;
  const locale =
    typeof input.locale === "string" && input.locale.length <= 35 && LOCALE.test(input.locale)
      ? input.locale
      : undefined;
  const res = await storefront.products({ sort: "newest", page, page_size: pageSize });
  return {
    cards: createElement(ProductCards, { products: res.data.slice(0, take), locale }),
    count: Math.min(take, res.data.length),
    hasMore: page < res.meta.total_pages,
  };
}
