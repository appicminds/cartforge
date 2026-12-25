"use server";

import { headers } from "next/headers";
import {
  REVIEW_REPORT_REASONS,
  STOREFRONT_REVIEW_SORTS,
  type ReviewReportReason,
  type StorefrontFeaturedReview,
  type StorefrontReview,
  type StorefrontReviewSort,
} from "@cartforge/types";
import { storefront } from "@/lib/api";
import { config, site } from "@/lib/config";

const HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface LoadedReviews {
  data: (StorefrontReview | StorefrontFeaturedReview)[];
  meta: { page: number; page_size: number; total: number; total_pages: number };
}

/**
 * "Show more", sort and the stars filter in Product reviews (one product) and All reviews
 * (the whole store, handle null). Public data only.
 */
export async function loadReviews(input: {
  handle: string | null;
  page: number;
  page_size: number;
  sort: StorefrontReviewSort;
  rating: number | null;
  /** The "With photos" and "Verified buyers" filters. */
  withMedia?: boolean;
  verified?: boolean;
}): Promise<LoadedReviews | null> {
  if (input.handle !== null && (input.handle.length > 255 || !HANDLE.test(input.handle)))
    return null;
  const int = (n: unknown, min: number, max: number) =>
    typeof n === "number" && Number.isInteger(n) && n >= min && n <= max ? n : null;
  const page = int(input.page, 1, 500);
  const pageSize = int(input.page_size, 1, 24);
  if (!page || !pageSize || !STOREFRONT_REVIEW_SORTS.includes(input.sort)) return null;
  const rating = input.rating === null ? undefined : (int(input.rating, 1, 5) ?? undefined);
  const q = {
    page,
    page_size: pageSize,
    sort: input.sort,
    rating,
    ...(input.withMedia === true && { media: "with" as const }),
    ...(input.verified === true && { verified: true as const }),
  };
  const r =
    input.handle === null
      ? await storefront.storeReviews(q)
      : await storefront.productReviews(input.handle, { ...q, page_size: Math.min(20, pageSize) });
  return r && { data: r.data, meta: r.meta };
}

async function post(path: string, body?: object): Promise<Response> {
  const { storeId } = await site();
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || h.get("x-real-ip") || "";
  return fetch(`${config.apiUrl}/api/v1/storefront${path}`, {
    method: "POST",
    headers: {
      "X-Store-Id": storeId,
      Accept: "application/json",
      "Content-Type": "application/json",
      "X-Shopper-IP": ip,
    },
    body: JSON.stringify(body ?? {}),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
}

/** "Helpful" on a review: the new count, or null when it couldn't be saved. */
export async function markHelpful(id: string): Promise<number | null> {
  if (!UUID.test(id)) return null;
  try {
    const res = await post(`/reviews/${id}/helpful`);
    if (!res.ok) return null;
    return ((await res.json()) as { data: { helpful_count: number } }).data.helpful_count;
  } catch {
    return null;
  }
}

/** "Report" on a review: true once the store has it. */
export async function reportReview(id: string, reason: ReviewReportReason): Promise<boolean> {
  if (!UUID.test(id) || !REVIEW_REPORT_REASONS.includes(reason)) return false;
  try {
    return (await post(`/reviews/${id}/report`, { reason })).ok;
  } catch {
    return false;
  }
}
