"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addLine, clampQty, type AddResult } from "@/lib/cart-add";
import { cartToken, commerce, forgetCart, setCount, type ApiFailure } from "@/lib/commerce";

export type { AddResult };

const qty = clampQty;

/** "Notify me when it's back": saves the shopper's email for a sold-out variant. */
export async function notifyWhenBack(
  variantId: string,
  email: string,
): Promise<{ ok: boolean; message: string }> {
  const r = await commerce.stockAlert(variantId, email.trim());
  if (r.ok) return { ok: true, message: "Thanks — we'll email you when it's back." };
  return { ok: false, message: (r as ApiFailure).message };
}

/** Adds a variant (forms without JavaScript; the browser uses /api/cart). */
export async function addToCart(
  variantId: string,
  quantity: number,
  properties: { name: string; value: string }[] = [],
  addons: string[] = [],
): Promise<AddResult> {
  const r = await addLine(variantId, quantity, properties, addons);
  if (r.ok) revalidatePath("/cart");
  return r;
}

export async function updateLine(formData: FormData): Promise<void> {
  const token = await cartToken();
  const id = String(formData.get("line_id") ?? "");
  if (!token || !id) redirect("/cart");
  const r = await commerce.updateLine(token, id, qty(formData.get("quantity"), 1));
  if (r.ok) await setCount(r.data.item_count);
  else if (r.code === "CART_NOT_FOUND") await forgetCart();
  revalidatePath("/cart");
}

export async function removeLine(formData: FormData): Promise<void> {
  const token = await cartToken();
  const id = String(formData.get("line_id") ?? "");
  if (!token || !id) redirect("/cart");
  const r = await commerce.removeLine(token, id);
  if (r.ok) await setCount(r.data.item_count);
  else if (r.code === "CART_NOT_FOUND") await forgetCart();
  revalidatePath("/cart");
}

/** "Check out" from the cart page. */
export async function startCheckout(): Promise<void> {
  const token = await cartToken();
  if (!token) redirect("/cart");
  const r = await commerce.openCheckout(token);
  if (!r.ok) redirect(`/cart?error=${encodeURIComponent(r.message)}`);
  redirect("/checkout");
}
