import type { CheckoutView } from "@/lib/commerce-types";
import { formatMoney } from "@/lib/money";
import { DiscountForm } from "./discount-form";
import { SummaryToggle } from "./summary-toggle";

export function OrderSummary({ view, locale }: { view: CheckoutView; locale?: string }) {
  const money = (m: number) => formatMoney(m, view.cart.currency, locale);
  const t = view.totals;
  const rate = t.tax_rate_bps ? ` (${(t.tax_rate_bps / 100).toLocaleString(locale)}%)` : "";
  const count = view.cart.lines
    .filter((l) => !l.parent_line_id)
    .reduce((n, l) => n + l.quantity, 0);
  return (
    <SummaryToggle count={count} total={money(t.total_minor)}>
      <section
        aria-labelledby="summary-h"
        className="rounded-[var(--sf-box-radius)] bg-surface p-4 sm:p-6"
      >
        <h2 id="summary-h" className="font-body text-lg font-semibold">
          Order summary
        </h2>
        <ul className="mt-4 divide-y divide-line">
          {view.cart.lines.map((l) => {
            const details = [
              ...l.options.map((o) => `${o.option}: ${o.value}`),
              ...(l.options.length || !l.variant_title ? [] : [l.variant_title]),
            ];
            const wasMinor =
              l.compare_at_minor !== null && l.compare_at_minor > l.unit_price_minor
                ? l.compare_at_minor * l.quantity
                : null;
            return (
              <li
                key={l.id}
                className={`flex gap-3 py-3 ${l.parent_line_id ? "!border-t-0 pl-6 pt-0" : ""}`}
                data-testid="summary-line"
              >
                <div
                  className={`relative shrink-0 rounded-[var(--sf-card-radius)] bg-bg ${l.parent_line_id ? "h-12 w-10" : "h-20 w-16"}`}
                >
                  {l.image && (
                    <img
                      src={l.image.url}
                      alt=""
                      className="h-full w-full rounded-[var(--sf-card-radius)] object-cover"
                    />
                  )}
                  <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-muted px-1 text-[11px] font-semibold text-white">
                    <span className="sr-only">Quantity </span>
                    {l.quantity}
                  </span>
                </div>
                <div className="min-w-0 flex-1 text-sm">
                  {l.parent_line_id && (
                    <p className="text-xs uppercase tracking-wide text-muted">Add-on</p>
                  )}
                  <p className="line-clamp-2 break-words font-medium leading-snug">
                    {l.product_title}
                  </p>
                  {details.length > 0 && <p className="mt-0.5 text-muted">{details.join(" · ")}</p>}
                  {l.properties?.map((p) => (
                    <p key={p.name} className="text-muted">
                      {p.name}: {p.value}
                      {p.price_minor ? ` (+${money(p.price_minor)})` : ""}
                    </p>
                  ))}
                  {l.quantity > 1 && (
                    <p className="text-xs text-muted">
                      {l.quantity} × {money(l.unit_price_minor)}
                    </p>
                  )}
                </div>
                <div className="shrink-0 text-right text-sm">
                  <p className={wasMinor ? "font-medium text-sale" : "font-medium"}>
                    {money(l.line_total_minor)}
                  </p>
                  {wasMinor && <s className="text-xs text-muted">{money(wasMinor)}</s>}
                </div>
              </li>
            );
          })}
        </ul>
        <DiscountForm code={view.discount_code} note={view.discount_note} />
        <dl className="mt-4 space-y-2 border-t border-line pt-4 text-sm">
          <div className="flex justify-between">
            <dt>Subtotal</dt>
            <dd>{money(t.subtotal_minor)}</dd>
          </div>
          {view.discounts.map((d) => (
            <div key={d.id} className="flex justify-between" data-testid="checkout-discount">
              <dt>
                {d.kind === "shipping" ? "Free shipping" : "Discount"}
                <span className="text-muted"> · {d.code ?? d.title}</span>
              </dt>
              <dd>−{money(d.amount_minor)}</dd>
            </div>
          ))}
          {view.shipping_required && (
            <div className="flex justify-between">
              <dt>Shipping</dt>
              <dd>
                {t.shipping_minor === null ? (
                  <span className="text-muted">Calculated at next step</span>
                ) : t.shipping_minor + t.shipping_discount_minor === 0 ? (
                  "Free"
                ) : (
                  // Before a free-shipping discount, which is listed above.
                  money(t.shipping_minor + t.shipping_discount_minor)
                )}
              </dd>
            </div>
          )}
          {(t.tax_minor > 0 || t.tax_rate_bps > 0) && !t.prices_include_tax && (
            <div className="flex justify-between">
              <dt>
                {t.tax_label}
                {rate}
              </dt>
              <dd>{money(t.tax_minor)}</dd>
            </div>
          )}
          <div className="flex items-baseline justify-between border-t border-line pt-3 text-base">
            <dt className="font-semibold">Total</dt>
            <dd className="text-xl font-semibold" data-testid="checkout-total">
              {/* The code clarifies "$"-style symbols; skip it when the price already shows it. */}
              {!money(t.total_minor).includes(view.cart.currency) && (
                <span className="mr-1 text-xs font-normal text-muted">{view.cart.currency}</span>
              )}
              {money(t.total_minor)}
            </dd>
          </div>
          {t.prices_include_tax && t.tax_minor > 0 && (
            <p className="text-muted">
              Including {money(t.tax_minor)} {t.tax_label.toLowerCase()}
              {rate}
            </p>
          )}
        </dl>
      </section>
    </SummaryToggle>
  );
}
