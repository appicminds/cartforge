"use server";

import { headers } from "next/headers";
import { config, site } from "@/lib/config";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MB = 8;

export type PaymentProofState =
  | { status: "idle" }
  | { status: "sent" }
  | { status: "error"; message: string; errors: Record<string, string> };

/**
 * Sends the customer's payment screenshot (bank or wallet transfer) to the store.
 * Only the image and the optional transaction ID are passed on.
 */
export async function uploadPaymentProof(
  orderId: string,
  key: string,
  _prev: PaymentProofState,
  fd: FormData,
): Promise<PaymentProofState> {
  const fail = (message: string, errors: Record<string, string> = {}): PaymentProofState => ({
    status: "error",
    message,
    errors,
  });
  if (!UUID.test(orderId) || !key || key.length > 100)
    return fail("This order link isn't valid any more.");
  const file = fd.get("screenshot");
  if (!(file instanceof File) || file.size === 0 || !file.type.startsWith("image/"))
    return fail("Choose a screenshot of your payment.", {
      screenshot: "Choose a JPEG, PNG or WebP image.",
    });
  if (file.size > MAX_MB * 1024 * 1024)
    return fail(`Screenshots can be up to ${MAX_MB} MB.`, {
      screenshot: `Screenshots can be up to ${MAX_MB} MB.`,
    });
  const out = new FormData();
  out.set("screenshot", file);
  const ref = fd.get("reference");
  if (typeof ref === "string" && ref.trim()) out.set("reference", ref.trim().slice(0, 120));

  const { storeId } = await site();
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || h.get("x-real-ip") || "";
  let res: Response;
  try {
    res = await fetch(
      `${config.apiUrl}/api/v1/storefront/orders/${encodeURIComponent(orderId)}/payment-proof`,
      {
        method: "POST",
        headers: { "X-Store-Id": storeId, "X-Order-Key": key, "X-Shopper-IP": ip },
        body: out,
        cache: "no-store",
      },
    );
  } catch {
    return fail("We couldn't send your screenshot. Please try again.");
  }
  if (res.ok) return { status: "sent" };
  const json = (await res.json().catch(() => null)) as {
    error?: { message?: string; fields?: { path: string; message: string }[] };
  } | null;
  if (res.status === 429) return fail("Too many tries. Please wait a few minutes.");
  if (res.status === 413)
    return fail(`Screenshots can be up to ${MAX_MB} MB.`, {
      screenshot: `Screenshots can be up to ${MAX_MB} MB.`,
    });
  const errors: Record<string, string> = {};
  for (const f of json?.error?.fields ?? []) errors[f.path] ??= f.message;
  return fail(
    errors.screenshot ??
      json?.error?.message ??
      "We couldn't send your screenshot. Please try again.",
    errors,
  );
}
