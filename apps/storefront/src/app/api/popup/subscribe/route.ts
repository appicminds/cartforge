import { NextResponse } from "next/server";
import { getTheme } from "@/lib/theme";
import { forward, readJson } from "../../coming-soon/proxy";

/**
 * The theme popup's email form. The shopper joins the store's marketing subscribers
 * (tag "popup"). For "Email signup, then show the code" the code is only sent back
 * here, after the signup, so it isn't in the page beforehand.
 */
export async function POST(req: Request) {
  const { email, section } = await readJson(req);
  const popup = (await getTheme()).data.groups.header.find(
    (s) => s.type === "popup" && s.id === section && !s.disabled,
  );
  if (!popup) return NextResponse.json({ message: "This offer has ended." }, { status: 404 });
  const r = await forward("/subscribe", {
    email: typeof email === "string" ? email : "",
    source: "popup",
  });
  if (r.status === 204 || r.status === 200) {
    const code =
      popup.settings.popup_type === "signup_code" && typeof popup.settings.code === "string"
        ? popup.settings.code
        : "";
    return NextResponse.json({ ok: true, code });
  }
  return NextResponse.json(
    {
      message:
        r.status === 422 || r.status === 400
          ? "Enter a valid email."
          : r.status === 429
            ? "Too many tries. Please wait a few minutes."
            : (r.message ?? "Something went wrong. Please try again."),
    },
    { status: r.status >= 400 ? r.status : 502 },
  );
}
