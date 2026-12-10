import { NextResponse } from "next/server";
import { forward, readJson } from "../proxy";

/** Coming-soon page: "Notify me". */
export async function POST(req: Request) {
  const { email } = await readJson(req);
  const r = await forward("/subscribe", { email: typeof email === "string" ? email : "" });
  if (r.status === 204 || r.status === 200) return NextResponse.json({ ok: true });
  return NextResponse.json(
    {
      message:
        r.status === 422 || r.status === 400
          ? "Enter a valid email."
          : (r.message ?? "Something went wrong. Please try again."),
    },
    { status: r.status >= 400 ? r.status : 502 },
  );
}
