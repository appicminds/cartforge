"use server";

import { headers } from "next/headers";
import type { StorefrontSignupForms, StorefrontSignupResult } from "@cartforge/types";
import { customerToken } from "@/lib/commerce";
import { config, site } from "@/lib/config";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The shopper's IP and country, passed on so the API can rate-limit and pick double opt-in. */
async function shopper(): Promise<Record<string, string>> {
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || h.get("x-real-ip") || "";
  const country = h.get("x-vercel-ip-country") ?? h.get("cf-ipcountry") ?? "";
  const token = await customerToken();
  return {
    ...(ip && { "X-Shopper-IP": ip }),
    ...(/^[A-Z]{2}$/.test(country) && { "X-Shopper-Country": country }),
    ...(token && { "X-Customer-Token": token }),
  };
}

async function call(path: string, init: { method: "GET" | "POST"; body?: object }) {
  const { storeId } = await site();
  return fetch(`${config.apiUrl}/api/v1/storefront/popups${path}`, {
    method: init.method,
    headers: {
      "X-Store-Id": storeId,
      Accept: "application/json",
      ...(init.body && { "Content-Type": "application/json" }),
      ...(await shopper()),
    },
    ...(init.body && { body: JSON.stringify(init.body) }),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
}

/**
 * The forms that are on, for this shopper (none when the app isn't installed, or when a
 * signed-in customer is already subscribed). Read per visit, never cached.
 */
export async function loadSignupForms(): Promise<StorefrontSignupForms | null> {
  try {
    const res = await call("/forms", { method: "GET" });
    if (!res.ok) return null;
    return ((await res.json()) as { data: StorefrontSignupForms }).data;
  } catch {
    return null;
  }
}

/** A form was seen or closed (counted once a day per shopper). Errors are ignored. */
export async function signupFormEvent(formId: string, event: "view" | "close"): Promise<void> {
  if (!UUID.test(formId) || (event !== "view" && event !== "close")) return;
  try {
    await call(`/forms/${formId}/events`, { method: "POST", body: { event } });
  } catch {
    // Stats only.
  }
}

export type SignupAnswer =
  | { ok: true; result: StorefrontSignupResult }
  | { ok: false; message: string; fields?: Record<string, string> };

export interface SignupInput {
  email: string;
  first_name?: string;
  phone?: string;
  birthday?: string;
  consent?: boolean;
  /** The hidden field only bots fill. */
  website?: string;
  elapsed_ms: number;
  page: string;
}

const clip = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : undefined);

/** Sign up through a form. */
export async function signUp(formId: string, input: SignupInput): Promise<SignupAnswer> {
  if (!UUID.test(formId)) return { ok: false, message: "This form isn't available." };
  const body = {
    email: clip(input.email, 254) ?? "",
    ...(input.first_name && { first_name: clip(input.first_name, 100) }),
    ...(input.phone && { phone: clip(input.phone, 30) }),
    ...(input.birthday && { birthday: clip(input.birthday, 10) }),
    ...(input.consent !== undefined && { consent: input.consent === true }),
    ...(input.website && { website: clip(input.website, 200) }),
    elapsed_ms: Math.max(0, Math.min(86_400_000, Math.round(Number(input.elapsed_ms) || 0))),
    page: clip(input.page, 500) ?? "/",
  };
  try {
    const res = await call(`/forms/${formId}/signup`, { method: "POST", body });
    const json = (await res.json().catch(() => null)) as {
      data?: StorefrontSignupResult;
      error?: { message?: string; fields?: { field: string; message: string }[] };
    } | null;
    if (res.ok && json?.data) return { ok: true, result: json.data };
    if (res.status === 429)
      return { ok: false, message: "Too many tries. Please wait a little and try again." };
    const fields = Object.fromEntries((json?.error?.fields ?? []).map((f) => [f.field, f.message]));
    return {
      ok: false,
      message: json?.error?.message ?? "Something went wrong. Please try again.",
      ...(Object.keys(fields).length && { fields }),
    };
  } catch {
    return { ok: false, message: "Couldn't reach the store. Please try again." };
  }
}

/** The link from the confirm email. */
export async function confirmSignup(token: string): Promise<StorefrontSignupResult | null> {
  if (typeof token !== "string" || token.length > 600) return null;
  try {
    const res = await call("/confirm", { method: "POST", body: { token } });
    if (!res.ok) return null;
    return ((await res.json()) as { data: StorefrontSignupResult }).data;
  } catch {
    return null;
  }
}
