"use server";

import { randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import type {
  StorefrontNotifyResult,
  StorefrontSharedWishlist,
  StorefrontWishlist,
  StorefrontWishlistConfig,
} from "@cartforge/types";
import { customerToken } from "@/lib/commerce";
import { config, site } from "@/lib/config";

/** A guest browser's random wishlist key (the API keeps only its hash). */
const KEY_COOKIE = "cf_wishlist";
const KEY_RE = /^[A-Za-z0-9_-]{24,64}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function guestKey(create: boolean): Promise<string | undefined> {
  const jar = await cookies();
  const have = jar.get(KEY_COOKIE)?.value;
  if (have && KEY_RE.test(have)) return have;
  if (!create) return undefined;
  const key = randomBytes(24).toString("base64url");
  jar.set(KEY_COOKIE, key, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 365 * 24 * 60 * 60,
  });
  return key;
}

async function call(
  path: string,
  init: { method: "GET" | "POST" | "DELETE"; body?: object; createKey?: boolean },
) {
  const { storeId } = await site();
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || h.get("x-real-ip") || "";
  const [token, key] = await Promise.all([customerToken(), guestKey(init.createKey ?? false)]);
  return fetch(`${config.apiUrl}/api/v1/storefront/wishlist${path}`, {
    method: init.method,
    headers: {
      "X-Store-Id": storeId,
      Accept: "application/json",
      ...(init.body && { "Content-Type": "application/json" }),
      ...(ip && { "X-Shopper-IP": ip }),
      ...(token && { "X-Customer-Token": token }),
      ...(key && { "X-Wishlist-Key": key }),
    },
    ...(init.body && { body: JSON.stringify(init.body) }),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
}

async function data<T>(res: Response): Promise<T | null> {
  if (!res.ok) return null;
  return ((await res.json()) as { data: T }).data;
}

/** What the layout needs: where hearts go and what is saved (null: the app is off). */
export interface WishlistState {
  config: StorefrontWishlistConfig;
  product_ids: string[];
  signed_in: boolean;
}

export async function loadWishlistState(): Promise<WishlistState | null> {
  try {
    const cfg = await data<StorefrontWishlistConfig>(await call("/config", { method: "GET" }));
    if (!cfg) return null;
    const signedIn = !!(await customerToken());
    // No key and not signed in: nothing saved yet, so no need to ask.
    if (!signedIn && !(await guestKey(false)))
      return { config: cfg, product_ids: [], signed_in: false };
    const list = await data<StorefrontWishlist>(await call("", { method: "GET" }));
    return { config: cfg, product_ids: list?.product_ids ?? [], signed_in: signedIn };
  } catch {
    return null;
  }
}

export async function loadWishlist(): Promise<StorefrontWishlist | null> {
  try {
    if (!(await customerToken()) && !(await guestKey(false)))
      return { items: [], product_ids: [], share_token: null, signed_in: false };
    return await data<StorefrontWishlist>(await call("", { method: "GET" }));
  } catch {
    return null;
  }
}

export async function loadSharedWishlist(token: string): Promise<StorefrontSharedWishlist | null> {
  if (!/^[A-Za-z0-9_-]{16,32}$/.test(token)) return null;
  try {
    return await data<StorefrontSharedWishlist>(await call(`/shared/${token}`, { method: "GET" }));
  } catch {
    return null;
  }
}

export type WishlistAnswer =
  | { ok: true; product_ids: string[] }
  | { ok: false; message: string; sign_in?: boolean };

/** The heart: save or remove. Returns what is saved now. */
export async function setSaved(
  productId: string,
  saved: boolean,
  variantId?: string,
): Promise<WishlistAnswer> {
  if (!UUID.test(productId) || (variantId && !UUID.test(variantId)))
    return { ok: false, message: "That product can't be saved." };
  try {
    const res = saved
      ? await call("/items", {
          method: "POST",
          body: { product_id: productId, ...(variantId && { variant_id: variantId }) },
          createKey: true,
        })
      : await call(`/items/${productId}`, { method: "DELETE" });
    if (res.status === 401)
      return { ok: false, message: "Sign in to save products.", sign_in: true };
    const list = await data<StorefrontWishlist>(res);
    if (!list) return { ok: false, message: "Couldn't save that. Please try again." };
    return { ok: true, product_ids: list.product_ids };
  } catch {
    return { ok: false, message: "Couldn't save that. Please try again." };
  }
}

/** A read-only link to the shopper's list. */
export async function shareWishlist(): Promise<{ ok: true; url: string } | { ok: false }> {
  try {
    const r = await data<{ share_token: string }>(await call("/share", { method: "POST" }));
    if (!r) return { ok: false };
    const { siteUrl } = await site();
    return { ok: true, url: `${siteUrl.replace(/\/+$/, "")}/wishlist/shared/${r.share_token}` };
  } catch {
    return { ok: false };
  }
}

export type NotifyAnswer =
  | { ok: true; result: StorefrontNotifyResult }
  | { ok: false; message: string };

/** Notify me: signed-in shoppers send no email (their account's is used). */
export async function notifyMe(input: {
  variant_id: string;
  email?: string;
  add_to_wishlist?: boolean;
  marketing?: boolean;
  website?: string;
}): Promise<NotifyAnswer> {
  if (!UUID.test(input.variant_id)) return { ok: false, message: "Pick a size first." };
  try {
    const res = await call("/notify", {
      method: "POST",
      createKey: input.add_to_wishlist === true,
      body: {
        variant_id: input.variant_id,
        ...(input.email && { email: String(input.email).slice(0, 254) }),
        add_to_wishlist: input.add_to_wishlist === true,
        marketing: input.marketing === true,
        website: String(input.website ?? "").slice(0, 200),
      },
    });
    if (res.status === 422) return { ok: false, message: "Enter a valid email address." };
    if (res.status === 429) return { ok: false, message: "Too many tries. Please wait a little." };
    const result = await data<StorefrontNotifyResult>(res);
    if (!result) return { ok: false, message: "Couldn't save that. Please try again." };
    return { ok: true, result };
  } catch {
    return { ok: false, message: "Couldn't save that. Please try again." };
  }
}

/**
 * After sign-in: the guest browser's list joins the account's, then the guest key is
 * forgotten. Never fails sign-in.
 */
export async function mergeGuestWishlist(): Promise<void> {
  try {
    if (!(await guestKey(false))) return;
    const res = await call("/merge", { method: "POST" });
    if (res.ok) (await cookies()).delete(KEY_COOKIE);
  } catch {
    // The guest list stays in this browser; it can join next time.
  }
}

// ───────────── Wishlist emails: unsubscribe ─────────────

const EMAIL_TOKEN = /^[a-f0-9]{32}$/;

/** The unsubscribe page: already out (true), not yet (false), or an unknown link (null). */
export async function wishlistUnsubscribed(token: string): Promise<boolean | null> {
  if (!EMAIL_TOKEN.test(token)) return null;
  try {
    const res = await call(`/unsubscribe/${token}`, { method: "GET" });
    return (await data<{ unsubscribed: boolean }>(res))?.unsubscribed ?? null;
  } catch {
    return null;
  }
}

/** "Unsubscribe from wishlist emails" (a button, so link scanners can't trigger it). */
export async function unsubscribeWishlist(token: string): Promise<{ ok: boolean }> {
  if (!EMAIL_TOKEN.test(token)) return { ok: false };
  try {
    return { ok: (await call(`/unsubscribe/${token}`, { method: "POST" })).status === 204 };
  } catch {
    return { ok: false };
  }
}
