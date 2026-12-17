import { revalidatePath } from "next/cache";
import { NextResponse, type NextRequest } from "next/server";
import { addLine } from "@/lib/cart-add";

const str = (v: unknown) => (typeof v === "string" ? v.slice(0, 200) : "");

/**
 * Add to bag from the browser (quick add, product page). A route handler, not a
 * server action: an action that sets cookies makes Next re-render the whole
 * current page in its response, which on the home page means every section.
 * Here only the cart is touched; the header badge updates in the browser.
 */
export async function POST(req: NextRequest) {
  // JSON only: a cross-site form can't send it without a CORS preflight.
  if (!req.headers.get("content-type")?.includes("application/json")) {
    return NextResponse.json({ ok: false, message: "Unsupported request." }, { status: 415 });
  }
  const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  const variantId = str(body?.variant_id);
  if (!variantId) {
    return NextResponse.json({ ok: false, message: "Choose an item first." }, { status: 400 });
  }
  const properties = (Array.isArray(body?.properties) ? body.properties : [])
    .slice(0, 20)
    .map((p) => ({
      name: str((p as { name?: unknown }).name),
      value: str((p as { value?: unknown }).value),
    }))
    .filter((p) => p.name && p.value);
  const addons = (Array.isArray(body?.addons) ? body.addons : [])
    .slice(0, 20)
    .map(str)
    .filter(Boolean);
  const result = await addLine(variantId, Number(body?.quantity ?? 1), properties, addons);
  if (result.ok) revalidatePath("/cart");
  return NextResponse.json(result, {
    status: result.ok ? 200 : 422,
    headers: { "Cache-Control": "no-store" },
  });
}
