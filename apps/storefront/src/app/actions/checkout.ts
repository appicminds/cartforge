"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cartToken, commerce } from "@/lib/commerce";
import { address, patch, rememberOrder, str, submitOrder } from "@/lib/place-order";
import type { CheckoutUpdateInput, FormState, ShippingOption } from "@/lib/commerce-types";
import { joinPhone } from "@/lib/dial-codes";
import { ADDRESS2_REQUIRED } from "@/lib/address-formats";

/**
 * Step 1: contact, shipping address and shipping method together (or the billing address for
 * orders that don't ship), then on to payment.
 */
export async function saveInformation(_prev: FormState, fd: FormData): Promise<FormState> {
  const ships = fd.get("ships") === "1";
  const body: CheckoutUpdateInput = { email: str(fd, "email") };
  if (fd.has("phone")) body.phone = joinPhone(str(fd, "phone_code"), str(fd, "phone")) || null;
  const prefix = ships ? "shipping_address" : "billing_address";
  const addr = address(fd, prefix);
  if (ships) {
    body.shipping_address = addr;
    const method = str(fd, "shipping_method_id");
    if (method) body.shipping_method_id = method;
  } else {
    body.billing_same_as_shipping = false;
    body.billing_address = addr;
  }
  // Checkout asks for more than an address book does: a first name, and in some countries
  // the apartment or villa.
  const missing: Record<string, string> = {};
  if (!addr.first_name) missing[`${prefix}.first_name`] = "Enter a first name";
  if (ADDRESS2_REQUIRED.has(addr.country) && !addr.address2)
    missing[`${prefix}.address2`] = "Enter an apartment, hotel room or villa";
  const err = await patch(body);
  if (err || Object.keys(missing).length) return { ...err, errors: { ...missing, ...err?.errors } };
  // No method picked (no JavaScript, so none were listed): choose one on its own page.
  redirect(
    ships && !body.shipping_method_id ? "/checkout?step=shipping" : "/checkout?step=payment",
  );
}

/** Shipping methods for the address being typed (nothing saved); null when unknown. */
export async function quoteShipping(addr: {
  country: string;
  region: string | null;
  city: string | null;
}): Promise<ShippingOption[] | null> {
  const token = await cartToken();
  if (!token || !/^[A-Z]{2}$/.test(addr.country)) return null;
  const r = await commerce.shippingQuotes(token, addr);
  return r.ok ? r.data : null;
}

/** Express checkout: delivery options for the wallet's address, each with its order total. */
export async function expressQuote(addr: {
  country: string;
  region: string | null;
  city: string | null;
}): Promise<
  (ShippingOption & { total_minor: number; amount: number; shipping_amount: number })[] | null
> {
  const token = await cartToken();
  if (!token || !/^[A-Z]{2}$/.test(addr.country)) return null;
  const r = await commerce.expressQuotes(token, addr);
  return r.ok ? r.data : null;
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
