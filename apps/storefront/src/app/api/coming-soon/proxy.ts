import "server-only";
import { headers } from "next/headers";
import { config, site } from "@/lib/config";

/** Forwards a coming-soon form to the API with this store and the shopper's IP (rate limits). */
export async function forward(
  path: "/access" | "/subscribe",
  body: unknown,
): Promise<{ status: number; data: unknown; message: string | null }> {
  const { storeId } = await site();
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || h.get("x-real-ip") || "";
  try {
    const res = await fetch(`${config.apiUrl}/api/v1/storefront${path}`, {
      method: "POST",
      headers: {
        "X-Store-Id": storeId,
        "X-Shopper-IP": ip,
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const json = (await res.json().catch(() => null)) as {
      data?: unknown;
      error?: { message?: string; fields?: { message?: string }[] };
    } | null;
    return {
      status: res.status,
      data: json?.data ?? null,
      message: json?.error?.fields?.[0]?.message ?? json?.error?.message ?? null,
    };
  } catch {
    return { status: 502, data: null, message: null };
  }
}

export async function readJson(req: Request): Promise<Record<string, unknown>> {
  const body = (await req.json().catch(() => null)) as unknown;
  return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
}
