import type { Metadata } from "next";
import Link from "next/link";
import { removeLine, startCheckout, updateLine } from "@/app/actions/cart";
import { CartNotices } from "@/components/cart-notices";
import { SubmitButton } from "@/components/submit-button";
import { mainSection, TemplateSections } from "@/components/theme/render";
import { storefront } from "@/lib/api";
import { currentCart } from "@/lib/commerce";
import { formatMoney } from "@/lib/money";
import { checkoutTrust, getTheme } from "@/lib/theme";
import { Icon } from "@/components/theme/icons";

export const metadata: Metadata = { title: "Your cart", robots: { index: false, follow: false } };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

export default async function CartPage(props: Props) {
  const main = await mainSection("cart");
  const heading =
    typeof main?.settings.heading === "string" && main.settings.heading
      ? main.settings.heading
      : "Your cart";
  return (
    <TemplateSections template="cart" main={() => <CartContent {...props} heading={heading} />} />
  );
}

async function CartContent({ searchParams, heading }: Props & { heading: string }) {
  const [found, store, sp, theme] = await Promise.all([
    currentCart(),
    storefront.store(),
    searchParams,
    getTheme(),
  ]);
  const trust = checkoutTrust(theme);
  const error = typeof sp.error === "string" ? sp.error.slice(0, 300) : null;
  const cart = found?.cart;
  const money = (m: number) => formatMoney(m, cart?.currency ?? store.currency, store.locale);

  if (!cart || cart.lines.length === 0) {
    return (
      <div className="sf-container flex flex-col items-center py-24 text-center">
        <h1 className="text-3xl md:text-5xl">Your cart is empty</h1>
        {cart && (
          <div className="mt-6 w-full max-w-xl text-left">
            <CartNotices notices={cart.notices} />
          </div>
        )}
        <p className="mt-4 text-muted">Find something you love — it’ll wait for you here.</p>
        <Link href="/products" className="sf-button mt-8">
          Continue shopping
        </Link>
      </div>
    );
  }

  return (
    <div className="sf-container py-10 md:py-14">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <h1 className="sf-co-title">{heading}</h1>
        <Link href="/products" className="sf-link text-sm">
          Continue shopping
        </Link>
      </div>
      <div className="mt-6 space-y-4">
        {error && (
          <p
            role="alert"
            className="rounded-[var(--sf-box-radius)] border border-error p-4 text-sm text-error"
          >
            {error}
          </p>
        )}
        <CartNotices notices={cart.notices} />
      </div>

      <div className="mt-8 grid gap-8 lg:grid-cols-[minmax(0,1fr)_23rem] lg:gap-10">
        <section aria-labelledby="items-heading">
          <h2 id="items-heading" className="sr-only">
            Items
          </h2>
          <ul className="divide-y divide-line border-y border-line">
            {cart.lines.map((l) => (
              <li
                key={l.id}
                className={`flex gap-4 ${l.parent_line_id ? "!border-t-0 pb-6 pl-8 pt-0 sm:pl-12" : "py-6"}`}
                data-testid={l.parent_line_id ? "addon-line" : undefined}
              >
                <div
                  className={`shrink-0 overflow-hidden rounded-[var(--sf-card-radius)] bg-surface ${l.parent_line_id ? "h-16 w-14" : "h-24 w-20 sm:h-32 sm:w-28"}`}
                >
                  {l.image && (
                    <img
                      src={l.image.url}
                      alt=""
                      className="h-full w-full object-cover"
                      loading="lazy"
                    />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      {l.parent_line_id && (
                        <p className="text-xs uppercase tracking-wide text-muted">Add-on</p>
                      )}
                      <h3 className="font-body text-base font-semibold">
                        <Link href={`/products/${l.product_handle}`} className="hover:underline">
                          {l.product_title}
                        </Link>
                      </h3>
                      {l.options.length > 0 && (
                        <p className="mt-0.5 text-sm text-muted">
                          {l.options.map((o) => `${o.option}: ${o.value}`).join(" · ")}
                        </p>
                      )}
                      {l.properties?.map((p) => (
                        <p key={p.name} className="text-sm text-muted">
                          {p.name}: {p.value}
                          {p.price_minor ? ` (+${money(p.price_minor)})` : ""}
                        </p>
                      ))}
                    </div>
                    <p className="shrink-0 text-right font-medium">{money(l.line_total_minor)}</p>
                  </div>
                  {!l.parent_line_id && <p className="mt-2 text-sm">{money(l.unit_price_minor)}</p>}
                  {!l.available && <p className="mt-1 text-sm font-medium text-sale">Sold out</p>}
                  {l.parent_line_id ? (
                    <p className="mt-1 text-sm text-muted">× {l.quantity}</p>
                  ) : (
                    <div className="mt-3 flex items-center gap-5">
                      <form
                        action={updateLine}
                        className="flex items-center rounded-full border border-line"
                      >
                        <input type="hidden" name="line_id" value={l.id} />
                        <button
                          type="submit"
                          name="quantity"
                          value={l.quantity - 1}
                          className="h-9 w-9 text-lg"
                          aria-label={`Decrease quantity of ${l.product_title}`}
                        >
                          −
                        </button>
                        <span
                          className="w-7 text-center text-sm"
                          aria-label={`Quantity of ${l.product_title}`}
                        >
                          {l.quantity}
                        </span>
                        <button
                          type="submit"
                          name="quantity"
                          value={l.quantity + 1}
                          disabled={l.max_quantity !== null && l.quantity >= l.max_quantity}
                          className="h-9 w-9 text-lg disabled:opacity-40"
                          aria-label={`Increase quantity of ${l.product_title}`}
                        >
                          +
                        </button>
                      </form>
                      <form action={removeLine}>
                        <input type="hidden" name="line_id" value={l.id} />
                        <button type="submit" className="sf-link text-sm text-muted hover:text-ink">
                          Remove<span className="sr-only"> {l.product_title}</span>
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>

        <aside aria-labelledby="summary-heading" className="sf-co-card h-fit lg:sticky lg:top-28">
          <h2 id="summary-heading" className="sf-co-h">
            Order summary
          </h2>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <dt>
                Subtotal ({cart.item_count} {cart.item_count === 1 ? "item" : "items"})
              </dt>
              <dd className="font-medium" data-testid="cart-subtotal">
                {money(cart.subtotal_minor)}
              </dd>
            </div>
          </dl>
          <p className="mt-4 text-xs text-muted">
            Delivery options and any taxes are shown at checkout.
          </p>
          <form action={startCheckout} className="mt-6">
            <SubmitButton
              className="sf-button w-full"
              disabled={!cart.ready}
              pendingLabel="Starting checkout…"
            >
              Continue to checkout
            </SubmitButton>
          </form>
          {trust && (
            <p className="mt-4 flex items-center justify-center gap-2 text-xs text-muted">
              <Icon name="shield" className="h-4 w-4 shrink-0" />
              {trust}
            </p>
          )}
          {!cart.ready && (
            <p className="mt-3 text-sm text-error">Remove sold-out items to check out.</p>
          )}
        </aside>
      </div>
    </div>
  );
}
