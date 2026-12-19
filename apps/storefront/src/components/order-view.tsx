import Link from "next/link";
import { Fragment } from "react";
import type { StorefrontStore } from "@cartforge/types";
import type { OrderConfirmation } from "@/lib/commerce-types";
import { formatMoney } from "@/lib/money";
import { PaymentProofForm } from "./payment-proof-form";

type Line = OrderConfirmation["lines"][number];

/** "5–7 days", "3 days", "Up to 4 days"; null when the method has no estimate. */
function estimateOf(e: { min_days: number | null; max_days: number | null } | null) {
  if (!e) return null;
  const { min_days: min, max_days: max } = e;
  if (min != null && max != null)
    return min === max
      ? `${min} calendar day${min === 1 ? "" : "s"}`
      : `${min}–${max} calendar days`;
  if (max != null) return `Up to ${max} day${max === 1 ? "" : "s"}`;
  if (min != null) return `${min}+ days`;
  return null;
}

/** "Size M · Length 56" · Sheila: Customized · Qty 1" */
function lineMeta(l: Line, money: (m: number) => string): string[] {
  const parts = l.options.length
    ? l.options.map((o) => `${o.option} ${o.value}`)
    : l.variant_title && l.variant_title !== "Default"
      ? [l.variant_title]
      : [];
  for (const p of l.properties ?? [])
    parts.push(`${p.name}: ${p.value}${p.price_minor ? ` (+${money(p.price_minor)})` : ""}`);
  parts.push(`Qty ${l.quantity}`);
  return parts;
}

/**
 * The order confirmation (thank-you) page: a big confirmation, the items and total, and the
 * delivery method with a Track button once shipped. Payment shows only when the shopper still
 * has to act (`payKey`, the private link key, enables it). `variant="account"` is the same
 * order seen later from the customer's account: a plain heading instead of the thank-you.
 */
export function OrderView({
  o,
  store,
  payKey,
  variant = "confirmation",
}: {
  o: OrderConfirmation;
  store: StorefrontStore;
  payKey: string | null;
  variant?: "confirmation" | "account";
}) {
  const key = payKey ?? "";
  const money = (m: number) => formatMoney(m, o.currency, store.locale);
  const t = o.totals;
  const canceled = !!o.canceled_at;
  const wa = store.whatsapp?.replace(/\D/g, "");
  const contactHref = wa
    ? `https://wa.me/${wa}?text=${encodeURIComponent(`Hi, I have a question about order ${o.name}.`)}`
    : store.contact_email
      ? `mailto:${store.contact_email}?subject=${encodeURIComponent(`Order ${o.name}`)}`
      : null;

  // Add-ons sit right under the item they were bought with.
  const lines = o.lines
    .filter((l) => !l.parent_item_id || !o.lines.some((x) => x.id === l.parent_item_id))
    .flatMap((l) => [l, ...o.lines.filter((c) => c.parent_item_id === l.id)]);
  const itemCount = lines.filter((l) => !l.parent_item_id).reduce((a, l) => a + l.quantity, 0);
  const initial = (store.name.trim()[0] ?? "•").toUpperCase();

  // Shipping before a free-shipping discount, which is listed with the discounts.
  const grossShipping =
    t.shipping_minor +
    o.discounts.filter((d) => d.kind === "shipping").reduce((a, d) => a + d.amount_minor, 0);
  const taxAdded = t.tax_minor > 0 && !t.prices_include_tax;
  // The breakdown only when it says more than the total does.
  const breakdown =
    o.discounts.length > 0 || grossShipping > 0 || taxAdded || t.subtotal_minor !== t.total_minor;

  const method = o.shipping_method;
  const deliveryLine = method
    ? [method.name, estimateOf(method.estimate), grossShipping ? money(grossShipping) : "Free"]
        .filter(Boolean)
        .join(" · ")
    : null;
  // The latest shipment with a tracking link.
  const trackUrl = o.fulfillments.findLast((f) => f.tracking_url)?.tracking_url ?? null;

  // Payment is left off this page, except what the shopper still has to do: retry an online
  // payment, or send a bank-transfer screenshot (with the store's transfer details).
  const payAction = !!payKey && !!o.payment && !canceled && o.payment_status === "pending";
  const canPay = payAction && o.payment!.can_pay;
  const canUpload = payAction && o.payment!.proof.can_upload;
  // Bank or wallet transfer: keep the transfer details up even after the last screenshot.
  const transfer = canUpload || (payAction && o.payment!.proof.submitted > 0);
  const paymentAction = (canPay || transfer) && (
    <section aria-label="Payment" className="sf-ty-card md:-mx-9">
      {transfer && o.payment!.instructions && (
        <p className="whitespace-pre-line text-sm" data-testid="payment-instructions">
          {o.payment!.instructions}
        </p>
      )}
      {canPay && (
        <>
          {o.payment!.failure_reason && (
            <p className="mb-3 text-sm" role="status">
              Last attempt: {o.payment!.failure_reason}
            </p>
          )}
          <Link
            href={`/checkout/pay/${o.id}?key=${encodeURIComponent(key)}`}
            className="sf-button rounded-full px-8"
          >
            Pay now
          </Link>
        </>
      )}
      {transfer && o.payment!.proof.submitted > 0 && (
        <p className="mt-3 text-sm" role="status" data-testid="payment-proof-received">
          {o.payment!.proof.submitted === 1
            ? "We've received your payment screenshot."
            : `We've received ${o.payment!.proof.submitted} payment screenshots.`}{" "}
          The store will confirm your order once the money arrives.
        </p>
      )}
      {canUpload && (
        <PaymentProofForm
          orderId={o.id}
          orderKey={payKey!}
          again={o.payment!.proof.submitted > 0}
        />
      )}
    </section>
  );

  const deliveryCard = method && !canceled && (
    <section
      aria-labelledby="delivery-h"
      className="sf-ty-card md:-mx-9"
      data-testid="order-status"
    >
      <div className="flex items-center justify-between gap-4">
        <h2 id="delivery-h" className="font-body text-lg font-semibold md:text-xl">
          Delivery
        </h2>
        {trackUrl && (
          <a
            href={trackUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="sf-ty-pill -my-1 shrink-0"
            aria-label="Track your package"
          >
            Track
          </a>
        )}
      </div>
      <p className="mt-3 text-sm text-muted md:text-base">{deliveryLine}</p>
    </section>
  );

  return (
    <div className="sf-container max-w-[52rem] pb-16 pt-12 md:pb-24 md:pt-20">
      <header className="text-center">
        {variant === "account" ? (
          <h1 className="sf-co-title">
            {canceled ? `Order ${o.name} canceled` : `Order ${o.name}`}
          </h1>
        ) : (
          <h1 className="sf-ty-title">{canceled ? "Order canceled." : "You’re all set."}</h1>
        )}
        <p className="mx-auto mt-5 max-w-xl text-base text-muted md:mt-7 md:text-lg">
          {canceled ? (
            "This order won’t be shipped."
          ) : o.email ? (
            <>
              We’ll send confirmation and delivery updates to{" "}
              <strong className="font-semibold">{o.email}</strong>.
            </>
          ) : (
            "Your order is confirmed."
          )}
        </p>
        <p className="sf-ty-highlight mt-4 text-sm font-semibold uppercase tracking-[0.04em] md:text-base">
          Order no. {o.number}
        </p>
      </header>

      {paymentAction && <div className="mt-10">{paymentAction}</div>}

      <section aria-labelledby="items-h" className="sf-co-rule mt-10 pt-8 md:mt-12 md:pt-10">
        <h2 id="items-h" className="sf-ty-eyebrow font-body text-muted">
          Your order · {itemCount} {itemCount === 1 ? "item" : "items"}
        </h2>
        <ul className="mt-4">
          {lines.map((l, i) => (
            <li
              key={l.id}
              className={`flex items-center gap-4 py-4 md:gap-5 ${
                i > 0 && !l.parent_item_id ? "sf-co-rule" : ""
              } ${l.parent_item_id ? "pl-[4.5rem] pt-0 md:pl-[4.75rem]" : ""}`}
            >
              {!l.parent_item_id && (
                <span className="sf-ty-thumb" aria-hidden>
                  {l.image ? <img src={l.image.url} alt="" loading="lazy" /> : initial}
                </span>
              )}
              <div className="min-w-0 flex-1">
                {l.parent_item_id && (
                  <p className="text-xs uppercase tracking-wide text-muted">Add-on</p>
                )}
                <p className="font-semibold leading-snug">{l.product_title}</p>
                <p className="mt-1 text-sm text-muted">
                  {lineMeta(l, money).map((part, j) => (
                    <Fragment key={j}>
                      {j > 0 && " · "}
                      <span className="whitespace-nowrap">{part}</span>
                    </Fragment>
                  ))}
                </p>
              </div>
              <p className="shrink-0 font-semibold tabular-nums">{money(l.line_total_minor)}</p>
            </li>
          ))}
        </ul>

        <dl className="mt-4 space-y-2 pb-8 text-sm md:pb-10">
          {breakdown && (
            <>
              <div className="flex justify-between">
                <dt className="text-muted">Subtotal</dt>
                <dd>{money(t.subtotal_minor)}</dd>
              </div>
              {o.discounts.map((d) => (
                <div key={d.id} className="flex justify-between">
                  <dt className="text-muted">
                    {d.kind === "shipping" ? "Free shipping" : "Discount"} · {d.code ?? d.title}
                  </dt>
                  <dd>−{money(d.amount_minor)}</dd>
                </div>
              ))}
              {method && (
                <div className="flex justify-between">
                  <dt className="text-muted">Shipping</dt>
                  <dd>{grossShipping ? money(grossShipping) : "Free"}</dd>
                </div>
              )}
              {taxAdded && (
                <div className="flex justify-between">
                  <dt className="text-muted">{t.tax_label}</dt>
                  <dd>{money(t.tax_minor)}</dd>
                </div>
              )}
            </>
          )}
          <div className={`flex items-start justify-between gap-4 ${breakdown ? "pt-3" : ""}`}>
            <dt>
              <span className="block text-xl font-semibold md:text-2xl">Total</span>
              {t.prices_include_tax && t.tax_minor > 0 && (
                <span
                  className="mt-1 block text-xs"
                  title={`Including ${money(t.tax_minor)} ${t.tax_label}`}
                >
                  {t.tax_label} inclusive
                </span>
              )}
            </dt>
            <dd className="text-xl font-semibold tabular-nums md:text-2xl">
              {money(t.total_minor)}
            </dd>
          </div>
        </dl>
      </section>

      {deliveryCard && <div className="sf-co-rule pt-10 md:pt-12">{deliveryCard}</div>}

      <div className="mt-10 flex flex-col items-center gap-6 md:mt-12 md:flex-row md:justify-center md:gap-9">
        <Link href="/products" className="sf-button min-h-14 rounded-full px-10 text-base">
          Continue shopping
        </Link>
        {contactHref && (
          <a
            href={contactHref}
            {...(wa && { target: "_blank", rel: "noopener noreferrer" })}
            className="text-base font-semibold hover:underline hover:underline-offset-4"
          >
            {wa ? "Contact us on WhatsApp" : "Contact us"}
          </a>
        )}
      </div>
    </div>
  );
}
