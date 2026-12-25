import "server-only";
import { headers } from "next/headers";
import { NextResponse } from "next/server";
import { customerToken } from "@/lib/commerce";
import { config, site } from "@/lib/config";

/** Headers the API needs for a shopper's video upload: the store, the IP (rate limit), the sign-in. */
async function forwardHeaders(): Promise<Record<string, string>> {
  const { storeId } = await site();
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0]!.trim() || h.get("x-real-ip") || "";
  const token = await customerToken();
  return {
    "X-Store-Id": storeId,
    "X-Shopper-IP": ip,
    Accept: "application/json",
    ...(token ? { "X-Customer-Token": token } : {}),
  };
}

/** Passes a request body on to the storefront API and returns its answer unchanged. */
export async function forwardVideo(
  path: "/review-videos/uploads" | "/review-videos",
  body: BodyInit,
  contentType: string,
  stream = false,
): Promise<NextResponse> {
  try {
    const res = await fetch(`${config.apiUrl}/api/v1/storefront${path}`, {
      method: "POST",
      headers: { ...(await forwardHeaders()), "Content-Type": contentType },
      body,
      cache: "no-store",
      ...(stream ? { duplex: "half" } : {}),
    } as RequestInit);
    const json = (await res.json().catch(() => null)) as unknown;
    return NextResponse.json(json ?? {}, {
      status: res.status,
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json(
      { error: { message: "We couldn't upload your video. Please try again." } },
      { status: 502 },
    );
  }
}
