"use server";

import { headers } from "next/headers";
import type { ReviewRequestOwnReview } from "@cartforge/types";
import { customerToken } from "@/lib/commerce";
import { config, site } from "@/lib/config";

const TOKEN = /^[\w-]{22}\.[\w-]{22}$/;

export type ReviewFormState =
  | { ok: true; review: ReviewRequestOwnReview }
  | { ok: false; message: string; errors: Record<string, string> };

async function call(
  path: string,
  body?: FormData,
  extra: Record<string, string> = {},
): Promise<Response> {
  const { storeId } = await site();
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || h.get("x-real-ip") || "";
  return fetch(`${config.apiUrl}/api/v1/storefront${path}`, {
    method: "POST",
    headers: { "X-Store-Id": storeId, Accept: "application/json", "X-Shopper-IP": ip, ...extra },
    body,
    cache: "no-store",
  });
}

const FIELDS = [
  "product_id",
  "rating",
  "title",
  "body",
  "author_name",
  "keep_media_ids",
  "video_id",
  "answers",
];

/**
 * Sends one product's review (with its photos) from the write-a-review page.
 * Only the known fields and image files are passed on.
 */
export async function submitReview(token: string, fd: FormData): Promise<ReviewFormState> {
  if (!TOKEN.test(token))
    return { ok: false, message: "This review link isn't valid any more.", errors: {} };
  const out = new FormData();
  for (const k of FIELDS) {
    const v = fd.get(k);
    if (typeof v === "string") out.set(k, v);
  }
  for (const f of fd.getAll("photos"))
    if (f instanceof File && f.size > 0 && f.type.startsWith("image/")) out.append("photos", f);

  let res: Response;
  try {
    res = await call(`/review-requests/${token}/reviews`, out);
  } catch {
    return { ok: false, message: "We couldn't send your review. Please try again.", errors: {} };
  }
  const json = (await res.json().catch(() => null)) as {
    data?: { review: ReviewRequestOwnReview };
    error?: { message?: string; fields?: { path: string; message: string }[] };
  } | null;
  if (res.ok && json?.data) return { ok: true, review: json.data.review };
  if (res.status === 404)
    return { ok: false, message: "This review link has expired.", errors: {} };
  if (res.status === 429)
    return { ok: false, message: "Too many tries. Please wait a few minutes.", errors: {} };
  const errors: Record<string, string> = {};
  for (const f of json?.error?.fields ?? []) errors[f.path] ??= f.message;
  return {
    ok: false,
    message:
      res.status === 413
        ? "Photos can be up to 5 MB each."
        : Object.keys(errors).length
          ? "Please check the highlighted fields."
          : (json?.error?.message ?? "We couldn't send your review. Please try again."),
    errors: res.status === 413 ? { photos: "Photos can be up to 5 MB each." } : errors,
  };
}

/** "Unsubscribe from review emails" (a button, so link scanners can't trigger it). */
export async function unsubscribeReviews(token: string): Promise<{ ok: boolean }> {
  if (!TOKEN.test(token)) return { ok: false };
  try {
    return { ok: (await call(`/review-unsubscribe/${token}`)).status === 204 };
  } catch {
    return { ok: false };
  }
}

// ───────────── Product page "Write a review" ─────────────

const HANDLE = /^[a-z0-9][a-z0-9-]{0,254}$/;
const PRODUCT_FIELDS = [
  "rating",
  "title",
  "body",
  "author_name",
  "author_email",
  "website",
  "elapsed_ms",
  "video_id",
  "answers",
];

export type ProductReviewState =
  | { ok: true; status: "published" | "pending"; verified: boolean }
  | { ok: false; message: string; errors: Record<string, string>; sign_in?: boolean };

/** Whether the shopper has the sign-in cookie (checked on click, so product pages stay cached). */
export async function reviewFormAccess(): Promise<{ signed_in: boolean }> {
  return { signed_in: Boolean(await customerToken()) };
}

/** Sends a review written on the product page, as the signed-in customer when there is one. */
export async function submitProductReview(
  handle: string,
  fd: FormData,
): Promise<ProductReviewState> {
  if (!HANDLE.test(handle))
    return { ok: false, message: "We couldn't send your review. Please try again.", errors: {} };
  const out = new FormData();
  for (const k of PRODUCT_FIELDS) {
    const v = fd.get(k);
    if (typeof v === "string") out.set(k, v);
  }
  for (const f of fd.getAll("photos"))
    if (f instanceof File && f.size > 0 && f.type.startsWith("image/")) out.append("photos", f);
  const token = await customerToken();

  let res: Response;
  try {
    res = await call(
      `/products/${handle}/reviews`,
      out,
      token ? { "X-Customer-Token": token } : {},
    );
  } catch {
    return { ok: false, message: "We couldn't send your review. Please try again.", errors: {} };
  }
  const json = (await res.json().catch(() => null)) as {
    data?: { status: "published" | "pending"; verified: boolean };
    error?: { message?: string; fields?: { path: string; message: string }[] };
  } | null;
  if (res.ok && json?.data) return { ok: true, ...json.data };
  if (res.status === 401)
    return { ok: false, message: "Sign in to write a review.", errors: {}, sign_in: true };
  if (res.status === 404)
    return {
      ok: false,
      message: "Reviews can't be written for this product right now.",
      errors: {},
    };
  if (res.status === 409)
    return {
      ok: false,
      message: json?.error?.message ?? "You've already reviewed this product.",
      errors: {},
    };
  if (res.status === 429)
    return {
      ok: false,
      message: "Too many reviews from here. Please try again tomorrow.",
      errors: {},
    };
  const errors: Record<string, string> = {};
  for (const f of json?.error?.fields ?? []) errors[f.path] ??= f.message;
  return {
    ok: false,
    message:
      res.status === 413
        ? "Photos can be up to 5 MB each."
        : Object.keys(errors).length
          ? "Please check the highlighted fields."
          : (json?.error?.message ?? "We couldn't send your review. Please try again."),
    errors: res.status === 413 ? { photos: "Photos can be up to 5 MB each." } : errors,
  };
}
