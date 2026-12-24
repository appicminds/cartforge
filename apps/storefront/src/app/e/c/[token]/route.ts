import { NextResponse } from "next/server";
import { emailEvent } from "@/lib/email-events";

/** The button in review request emails: records the click, then opens the review page. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const path = await emailEvent((await params).token, "click");
  const res = NextResponse.redirect(new URL(path ?? "/", req.url), 302);
  res.headers.set("Cache-Control", "private, no-store");
  res.headers.set("X-Robots-Tag", "noindex");
  res.headers.set("Referrer-Policy", "no-referrer");
  return res;
}
