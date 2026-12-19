import Link from "next/link";
import { Icon } from "@/components/theme/icons";
import type { CheckoutView } from "@/lib/commerce-types";
import { formatMoney } from "@/lib/money";
import { DeliveryRow, LiveTotal } from "./delivery-total";
import { DiscountForm } from "./discount-form";
import { SummaryToggle } from "./summary-toggle";

export function OrderSummary({
  view,
  locale,
  trust,
  policyLink,
  step = "payment",
}: {
  view: CheckoutView;
  locale?: string;
  /** The theme's reassurance line, shown under the totals. */
  trust?: string;
  /** The theme's returns policy page, linked from the returns line. */
  policyLink?: string;
  /** At "information" the reassurance line is a list, and delivery follows the option picked. */
  step?: "information" | "payment";
}) {
  const money = (m: number) => formatMoney(m, view.cart.currency, locale);
  const t = view.totals;
  const method = view.shipping_options.find((o) => o.id === view.shipping_method_id);
  const rate = t.tax_rate_bps ? ` (${(t.tax_rate_bps / 100).toLocaleString(locale)}%)` : "";
  const count = view.cart.lines
    .filter((l) => !l.parent_line_id)
    .reduce((n, l) => n + l.quantity, 0);
  return (
    <SummaryToggle count={count} total={money(t.total_minor)}>
      <section aria-labelledby="summary-h" className="sf-co-card">
        <div className="flex items-center justify-between gap-3">
          <h2 id="summary-h" className="sf-co-h">
            Order summary
          </h2>
          <Link href="/cart" className="sf-pill px-3 py-1">
            Edit<span className="sr-only"> cart</span>
          </Link>
        </div>
        <ul className="sf-co-rule mt-4 max-h-[22rem] divide-y divide-line overflow-y-auto overscroll-contain">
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
                  className={`shrink-0 overflow-hidden rounded-[var(--sf-card-radius)] bg-surface ${l.parent_line_id ? "h-12 w-10" : "h-20 w-16"}`}
                >
                  {l.image && (
                    <img
                      src={l.image.url}
                      alt=""
                      className="h-full w-full rounded-[var(--sf-card-radius)] object-cover"
                    />
                  )}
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
                  <p className="mt-1.5 flex flex-wrap items-center gap-2">
                    <span className="sf-pill">Qty {l.quantity}</span>
                    {l.quantity > 1 && (
                      <span className="text-xs text-muted">
                        {l.quantity} × {money(l.unit_price_minor)}
                      </span>
                    )}
                  </p>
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
            <DeliveryRow
              label={method?.name ?? "Delivery"}
              currency={view.cart.currency}
              locale={locale}
              value={
                t.shipping_minor === null ? (
                  <span className="text-muted">Chosen with your address</span>
                ) : t.shipping_minor + t.shipping_discount_minor === 0 ? (
                  "Free"
                ) : (
                  // Before a free-shipping discount, which is listed above.
                  money(t.shipping_minor + t.shipping_discount_minor)
                )
              }
            />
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
            <dt>
              <span className="block text-lg font-semibold">Total</span>
              {t.prices_include_tax && t.tax_minor > 0 && (
                <span
                  className="block text-xs text-muted"
                  title={`Including ${money(t.tax_minor)} ${t.tax_label}${rate}`}
                >
                  ({t.tax_label} inclusive)
                </span>
              )}
            </dt>
            <dd className="text-xl font-semibold" data-testid="checkout-total">
              <LiveTotal
                totalMinor={t.total_minor}
                savedShippingMinor={t.shipping_minor}
                // Exact only when no tax is added on top and no free-shipping discount applies.
                live={
                  step === "information" &&
                  t.shipping_discount_minor === 0 &&
                  !view.discounts.some((d) => d.kind === "shipping") &&
                  (t.prices_include_tax || (t.tax_minor === 0 && t.tax_rate_bps === 0))
                }
                currency={view.cart.currency}
                locale={locale}
              />
            </dd>
          </div>
        </dl>
        <Reassurance
          parts={[
            ...(step === "information" && view.shipping_required
              ? ["Delivery options shown above"]
              : []),
            ...(trust ?? "")
              .split("·")
              .map((p) => p.trim())
              .filter(Boolean),
          ]}
          list={step === "information"}
          policyLink={policyLink}
        />
      </section>
    </SummaryToggle>
  );
}

const isReturns = (p: string) => /return|exchange|refund/i.test(p);

/** The theme's reassurance line: a list with icons, or one line. */
function Reassurance({
  parts,
  list,
  policyLink,
}: {
  parts: string[];
  list: boolean;
  policyLink?: string;
}) {
  if (!parts.length) return null;
  const policy = (p: string) =>
    policyLink && isReturns(p) ? (
      <>
        {" "}
        <Link href={policyLink} className="whitespace-nowrap font-semibold text-accent">
          View policy <span aria-hidden>→</span>
        </Link>
      </>
    ) : null;
  if (!list)
    return (
      <p className="sf-co-rule mt-5 flex items-center gap-2 pt-4 text-xs text-muted">
        <Icon name="shield" className="h-4 w-4 shrink-0" />
        <span>
          {parts.join(" · ")}
          {policy(parts.find(isReturns) ?? "")}
        </span>
      </p>
    );
  return (
    <ul className="sf-co-rule mt-5 space-y-2.5 pt-4 text-sm" data-testid="checkout-reassurance">
      {parts.map((p) => (
        <li key={p} className="flex items-center gap-2.5">
          <Icon
            name={isReturns(p) ? "return" : /deliver|ship/i.test(p) ? "truck" : "shield"}
            className="h-4 w-4 shrink-0 text-muted"
          />
          <span>
            {p}
            {policy(p)}
          </span>
        </li>
      ))}
    </ul>
  );
}
