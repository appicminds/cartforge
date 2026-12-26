import { NextResponse } from "next/server";
import { wishlistEmailEvent } from "@/lib/wishlist-email-events";

/** The button in Wishlist emails: records the click, then opens the product or the wishlist. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const path = await wishlistEmailEvent((await params).token, "click");
  const res = NextResponse.redirect(new URL(path ?? "/wishlist", req.url), 302);
  res.headers.set("Cache-Control", "private, no-store");
  res.headers.set("X-Robots-Tag", "noindex");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
