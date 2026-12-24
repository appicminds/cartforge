"use server";

import { headers } from "next/headers";
import type { StorefrontQuestion } from "@cartforge/types";
import { storefront } from "@/lib/api";
import { customerToken } from "@/lib/commerce";
import { config, site } from "@/lib/config";

const HANDLE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface LoadedQuestions {
  data: StorefrontQuestion[];
  meta: { page: number; page_size: number; total: number; total_pages: number };
}

/** "Show more" in the Questions tab. Public data only. */
export async function loadQuestions(input: {
  handle: string;
  page: number;
  page_size: number;
}): Promise<LoadedQuestions | null> {
  if (input.handle.length > 255 || !HANDLE.test(input.handle)) return null;
  const ok = (n: unknown, max: number) =>
    typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= max;
  if (!ok(input.page, 500) || !ok(input.page_size, 20)) return null;
  const r = await storefront.productQuestions(input.handle, input.page, input.page_size);
  return r && { data: r.data, meta: r.meta };
}

export async function questionFormAccess(): Promise<{ signed_in: boolean }> {
  return { signed_in: Boolean(await customerToken()) };
}

export type AskQuestionState =
  | { ok: true }
  | { ok: false; message: string; errors: Record<string, string>; sign_in?: boolean };

const FAILED = "We couldn't send your question. Please try again.";

/** "Ask a question": sent as the signed-in customer when there is one. */
export async function askQuestion(handle: string, fd: FormData): Promise<AskQuestionState> {
  if (!HANDLE.test(handle)) return { ok: false, message: FAILED, errors: {} };
  const text = (k: string) => {
    const v = fd.get(k);
    return typeof v === "string" ? v : "";
  };
  const token = await customerToken();
  const body: Record<string, unknown> = {
    body: text("body"),
    asker_name: text("asker_name"),
    website: text("website"),
  };
  if (!token || text("asker_email")) body.asker_email = text("asker_email");

  let res: Response;
  try {
    const { storeId } = await site();
    const h = await headers();
    const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || h.get("x-real-ip") || "";
    res = await fetch(`${config.apiUrl}/api/v1/storefront/products/${handle}/questions`, {
      method: "POST",
      headers: {
        "X-Store-Id": storeId,
        Accept: "application/json",
        "Content-Type": "application/json",
        "X-Shopper-IP": ip,
        ...(token ? { "X-Customer-Token": token } : {}),
      },
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    return { ok: false, message: FAILED, errors: {} };
  }
  if (res.ok) return { ok: true };
  const json = (await res.json().catch(() => null)) as {
    error?: { message?: string; fields?: { path: string; message: string }[] };
  } | null;
  if (res.status === 401)
    return { ok: false, message: "Sign in to ask a question.", errors: {}, sign_in: true };
  if (res.status === 404)
    return {
      ok: false,
      message: "Questions can't be asked about this product right now.",
      errors: {},
    };
  if (res.status === 429)
    return {
      ok: false,
      message: json?.error?.message ?? "Too many questions from here. Please try again tomorrow.",
      errors: {},
    };
  const errors: Record<string, string> = {};
  for (const f of json?.error?.fields ?? []) errors[f.path] ??= f.message;
  return {
    ok: false,
    message: Object.keys(errors).length
      ? "Please check the highlighted fields."
      : (json?.error?.message ?? FAILED),
    errors,
  };
}
