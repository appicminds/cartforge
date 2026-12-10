import { NextResponse } from "next/server";
import { ACCESS_COOKIE } from "@/lib/site-headers";
import { forward, readJson } from "../proxy";

/** Coming-soon page: the password form. A right password gives a pass in a cookie. */
export async function POST(req: Request) {
  const { password } = await readJson(req);
  const r = await forward("/access", { password: typeof password === "string" ? password : "" });
  const pass = r.data as { token?: string; expires_at?: string } | null;
  if (r.status !== 200 || !pass?.token)
    return NextResponse.json(
      { message: r.message ?? "That password isn't right." },
      { status: r.status >= 400 ? r.status : 502 },
    );
  const res = NextResponse.json({ ok: true });
  const https = (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol).startsWith(
    "https",
  );
  res.cookies.set(ACCESS_COOKIE, pass.token, {
    httpOnly: true,
    sameSite: "lax",
    secure: https,
    path: "/",
    expires: pass.expires_at ? new Date(pass.expires_at) : undefined,
  });
  res.headers.set("Cache-Control", "no-store");
  return res;
}
