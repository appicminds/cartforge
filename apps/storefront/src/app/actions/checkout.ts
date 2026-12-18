"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { address, patch, rememberOrder, str, submitOrder } from "@/lib/place-order";
import type { CheckoutUpdateInput, FormState } from "@/lib/commerce-types";

/** Step 1: contact + shipping address (or billing address for orders that don't ship). */
export async function saveInformation(_prev: FormState, fd: FormData): Promise<FormState> {
  const ships = fd.get("ships") === "1";
  const body: CheckoutUpdateInput = { email: str(fd, "email") };
  if (fd.has("phone")) body.phone = str(fd, "phone") || null;
  if (ships) body.shipping_address = address(fd, "shipping_address");
  else {
    body.billing_same_as_shipping = false;
    body.billing_address = address(fd, "billing_address");
  }
  const err = await patch(body);
  if (err) return err;
  redirect(ships ? "/checkout?step=shipping" : "/checkout?step=payment");
}

/** Step 2: shipping method. */
export async function saveShipping(_prev: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, "shipping_method_id");
  if (!id)
    return {
      message: "Choose a shipping method.",
      errors: { shipping_method_id: "Choose a shipping method." },
    };
  const err = await patch({ shipping_method_id: id });
  if (err) return err;
  redirect("/checkout?step=payment");
}

/** Discount code in the order summary: apply it, or remove it with an empty code. */
export async function applyDiscount(_prev: FormState, fd: FormData): Promise<FormState> {
  const code = str(fd, "discount_code").toUpperCase();
  if (fd.get("remove") !== "1" && !code)
    return { errors: { discount_code: "Enter a discount code." } };
  const err = await patch({ discount_code: fd.get("remove") === "1" ? null : code });
  if (err)
    return { errors: err.errors, message: err.errors?.discount_code ? undefined : err.message };
  revalidatePath("/checkout");
  return { done: true };
}

/** Step 3: payment, billing, custom fields, terms — then place the order. */
export async function placeOrder(_prev: FormState, fd: FormData): Promise<FormState> {
  const r = await submitOrder(fd);
  if (!r.ok) return r.state;
  await rememberOrder(r.order);
  const target = `${r.order.order_id}?key=${encodeURIComponent(r.order.access_key)}`;
  redirect(r.order.pay_online ? `/checkout/pay/${target}` : `/orders/${target}`);
}
