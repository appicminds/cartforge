"use server";

import type { StorefrontProductReviews, StorefrontReviewSort } from "@cartforge/types";
import { storefront } from "@/lib/api";

const SORTS: StorefrontReviewSort[] = ["newest", "highest", "lowest", "with_photos"];
const HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

/** "Load more", sort and stars filter in the Product reviews section (public data only). */
export async function loadReviews(input: {
  handle: string;
  page: number;
  page_size: number;
  sort: StorefrontReviewSort;
  rating: number | null;
}): Promise<Pick<StorefrontProductReviews, "data" | "meta"> | null> {
  if (input.handle.length > 255 || !HANDLE.test(input.handle)) return null;
  const int = (n: unknown, min: number, max: number) =>
    typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : null;
  const page = int(input.page, 1, 500);
  const pageSize = int(input.page_size, 1, 20);
  if (!page || !pageSize || !SORTS.includes(input.sort)) return null;
  const rating = input.rating === null ? undefined : (int(input.rating, 1, 5) ?? undefined);
  const r = await storefront.productReviews(input.handle, {
    page,
    page_size: pageSize,
    sort: input.sort,
    rating,
  });
  return r && { data: r.data, meta: r.meta };
}
