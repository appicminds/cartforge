"use server";

import { headers } from "next/headers";
import type { ReviewRequestOwnReview } from "@cartforge/types";
import { config, site } from "@/lib/config";

const TOKEN = /^[\w-]{22}\.[\w-]{22}$/;

export type ReviewFormState =
  | { ok: true; review: ReviewRequestOwnReview }
  | { ok: false; message: string; errors: Record<string, string> };

async function call(path: string, body?: FormData): Promise<Response> {
  const { storeId } = await site();
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || h.get("x-real-ip") || "";
  return fetch(`${config.apiUrl}/api/v1/storefront${path}`, {
    method: "POST",
    headers: { "X-Store-Id": storeId, Accept: "application/json", "X-Shopper-IP": ip },
    body,
    cache: "no-store",
  });
}

const FIELDS = ["product_id", "rating", "title", "body", "author_name", "keep_media_ids"];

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
