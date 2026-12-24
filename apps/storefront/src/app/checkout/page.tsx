import { describeEstimate } from "@cartforge/checkout-engine/shipping";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { randomUUID } from "node:crypto";
import { CartNotices } from "@/components/cart-notices";
import { StepTop } from "@/components/checkout/step-top";
import { InformationStep, PaymentStep, ShippingStep } from "@/components/checkout/steps";
import { OrderSummary } from "@/components/checkout/summary";
import { currentMarket, storefront } from "@/lib/api";
import { headers } from "next/headers";
import { ADDRESS_FORMATS } from "@/lib/address-formats";
import { checkoutPolicyLink, checkoutTrust, getTheme } from "@/lib/theme";
import { cartToken, commerce, currentCustomer } from "@/lib/commerce";
import type { CheckoutView, StorefrontCustomer } from "@/lib/commerce-types";

export const metadata: Metadata = { title: "Checkout", robots: { index: false, follow: false } };

type Step = "information" | "shipping" | "payment";
type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

/** The furthest step the shopper may be on, given what's filled in. */
function allowedStep(view: CheckoutView, wanted: Step): Step {
  const infoDone =
    !!view.email && (view.shipping_required ? !!view.shipping_address : !!view.billing_address);
  if (!infoDone) return "information";
  if (wanted === "information") return "information";
  if (!view.shipping_required) return "payment";
  // Shipping is chosen with the address; its own page is only the no-JavaScript fallback.
  if (!view.shipping_method_id) return wanted === "shipping" ? "shipping" : "information";
  return wanted === "shipping" ? "shipping" : "payment";
}

/** Fills an empty contact/address from the signed-in customer's profile. */
/**
 * The country the address form starts on when none is saved: the shopper's market, else
 * where they're browsing from, else the store's own country (from its locale or currency).
 */
async function startCountry(
  allowed: string[] | null,
  store: { locale: string; currency: string },
): Promise<string> {
  const ok = (c: string | null | undefined): c is string =>
    !!c && /^[A-Z]{2}$/.test(c) && (!allowed || allowed.includes(c));
  if (allowed?.length === 1) return allowed[0]!;
  const market = await currentMarket();
  const h = await headers();
  const fromLocale = (() => {
    try {
      return new Intl.Locale(store.locale).maximize().region;
    } catch {
      return undefined;
    }
  })();
  const candidates = [
    ...market.countries,
    h.get("x-vercel-ip-country") ?? h.get("cf-ipcountry"),
    // Most currency codes start with their country's code: AED → AE, PKR → PK.
    store.currency.slice(0, 2),
    fromLocale,
    "US",
  ];
  return candidates.find(ok) ?? allowed?.[0] ?? "";
}

function prefill(view: CheckoutView, c: StorefrontCustomer | null): CheckoutView {
  if (!c) return view;
  const saved = c.addresses.find((a) => a.is_default)?.address ?? null;
  const key = view.shipping_required ? "shipping_address" : "billing_address";
  const allowed =
    !view.shipping_required ||
    !saved ||
    !view.shipping_countries ||
    view.shipping_countries.includes(saved.country);
  return {
    ...view,
    email: view.email ?? c.email,
    phone: view.phone ?? c.phone ?? saved?.phone ?? null,
    [key]: view[key] ?? (allowed ? saved : null),
  };
}

const country = (code: string, locale?: string) =>
  new Intl.DisplayNames([locale ?? "en"], { type: "region" }).of(code) ?? code;

/** On the payment step: who and where the order goes, with a way back to change it. */
function DeliveryDetails({ view, locale }: { view: CheckoutView; locale?: string }) {
  const a = view.shipping_required ? view.shipping_address : view.billing_address;
  const method = view.shipping_options.find((o) => o.id === view.shipping_method_id);
  const name = [a?.first_name, a?.last_name].filter(Boolean).join(" ");
  // Area and emirate first where addresses go that way (the UAE), then the building.
  const areaFirst = !!(a?.country && ADDRESS_FORMATS[a.country]);
  const street = [a?.address1, a?.address2].filter(Boolean).join(areaFirst ? " · " : ", ");
  const place = [a?.city, a?.region, a?.postal_code].filter(Boolean).join(", ");
  const lines = [
    ...(areaFirst ? [place, street] : [street, place]),
    // The country only when the store delivers to more than one.
    a?.country && view.shipping_countries?.length !== 1 ? country(a.country, locale) : "",
  ].filter(Boolean);
  const estimate = method && describeEstimate(method.estimate);
  return (
    <section
      aria-labelledby="delivery-h"
      className="sf-co-card text-sm"
      data-testid="checkout-review"
    >
      <div className="flex items-center justify-between gap-3">
        <h2 id="delivery-h" className="sf-co-h">
          {view.shipping_required ? "Delivery details" : "Your details"}
        </h2>
        <Link href="/checkout?step=information" className="sf-pill px-3 py-1">
          Edit<span className="sr-only"> details</span>
        </Link>
      </div>
      <div className="mt-4 space-y-1">
        {name && <p className="font-semibold">{name}</p>}
        {view.email && <p className="break-words text-muted">{view.email}</p>}
        {(view.phone ?? a?.phone) && <p className="text-muted">{view.phone ?? a?.phone}</p>}
        {lines.map((l) => (
          <p key={l} className="text-muted">
            {l}
          </p>
        ))}
      </div>
      {view.shipping_required && method && (
        <p className="sf-pill mt-4 px-3 py-1.5">
          {method.name}
          {estimate ? ` · ${estimate}` : ""}
        </p>
      )}
    </section>
  );
}

/** "01 Cart — 02 Information — 03 Payment": done steps link back and show a check. */
function StepPills({
  steps,
  current,
}: {
  steps: { href: string; label: string }[];
  current: number;
}) {
  return (
    <nav aria-label="Checkout steps" className="text-sm">
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-2">
        {steps.map((s, i) => {
          const state = i < current ? "done" : i === current ? "current" : "next";
          const inner = (
            <>
              <span className="sf-step-num" aria-hidden>
                {state === "done" ? (
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="3"
                  >
                    <path d="m5 12 5 5 9-10" />
                  </svg>
                ) : (
                  String(i + 1).padStart(2, "0")
                )}
              </span>
              <span className={state === "current" ? "" : "sr-only sm:not-sr-only"}>{s.label}</span>
            </>
          );
          return (
            <li key={s.label} className="flex items-center gap-2">
              {i > 0 && <span aria-hidden className="h-px w-4 bg-line" />}
              {state === "done" ? (
                <Link
                  href={s.href}
                  data-state={state}
                  className="inline-flex items-center gap-2 text-muted hover:text-ink"
                >
                  {inner}
                </Link>
              ) : (
                <span
                  data-state={state}
                  aria-current={state === "current" ? "step" : undefined}
                  className={`inline-flex items-center gap-2 ${state === "current" ? "rounded-full bg-[color-mix(in_srgb,var(--sf-text)_7%,transparent)] py-1 pl-1 pr-3 font-semibold" : "text-muted"}`}
                >
                  {inner}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export default async function CheckoutPage({ searchParams }: Props) {
  const token = await cartToken();
  if (!token) redirect("/cart");
  // Opening (re)holds the stock for the store's reservation window.
  const [r, store, sp, customer, theme] = await Promise.all([
    commerce.openCheckout(token),
    storefront.store(),
    searchParams,
    currentCustomer(),
    getTheme(),
  ]);
  if (!r.ok)
    redirect(
      r.code === "CART_EMPTY" || r.code === "CART_NOT_FOUND" || r.code === "CHECKOUT_COMPLETED"
        ? "/cart"
        : `/cart?error=${encodeURIComponent(r.message)}`,
    );
  const view = r.data;
  const trust = checkoutTrust(theme);
  if (!view.cart.lines.length) redirect("/cart");

  const raw = typeof sp.step === "string" ? sp.step : "information";
  const step = allowedStep(
    view,
    (["information", "shipping", "payment"] as const).includes(raw as Step)
      ? (raw as Step)
      : "information",
  );
  const steps = [
    { href: "/cart", label: "Cart" },
    { href: "/checkout?step=information", label: "Information" },
    { href: "/checkout?step=payment", label: "Payment" },
  ];
  const current = step === "payment" ? 2 : 1;
  // The store hasn't finished setting up: say so instead of a form that can't be completed.
  const closed =
    view.shipping_required && view.shipping_countries?.length === 0
      ? "This store isn’t shipping orders yet."
      : view.payment_options.length === 0
        ? "This store isn’t taking payments yet."
        : null;

  return (
    <div className="sf-container mx-auto max-w-[62rem] py-6 md:py-10">
      <div className="mb-6 flex flex-col gap-4 md:mb-8 md:flex-row md:items-end md:gap-8">
        <StepTop step={step} />
        <h1 className="sf-co-title">{step === "payment" ? "Payment" : "Checkout"}</h1>
        <div className="md:pb-2">
          <StepPills steps={steps} current={current} />
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1fr)_21rem] lg:gap-7">
        <div className="flex min-w-0 flex-col gap-6">
          <CartNotices notices={view.cart.notices} />
          {!view.cart.ready && (
            <p
              role="alert"
              className="rounded-[var(--sf-box-radius)] border border-error p-4 text-sm text-error"
            >
              Some items can’t be bought right now.{" "}
              <Link href="/cart" className="sf-link">
                Review your cart
              </Link>
              .
            </p>
          )}
          {closed && (
            <div
              role="alert"
              className="rounded-[var(--sf-box-radius)] border border-line p-4 text-sm"
              data-testid="checkout-closed"
            >
              <p className="font-semibold">{closed}</p>
              <p className="mt-1 text-muted">
                Your cart is saved. Please check back soon
                {store.contact_email ? (
                  <>
                    {" "}
                    or{" "}
                    <a href={`mailto:${store.contact_email}`} className="sf-link">
                      contact {store.name}
                    </a>
                  </>
                ) : null}
                .
              </p>
            </div>
          )}
          {!closed && step === "information" && (
            <InformationStep
              view={prefill(view, customer)}
              locale={store.locale}
              signIn={!customer}
              startCountry={await startCountry(view.shipping_countries, store)}
            />
          )}
          {!closed && step === "shipping" && <ShippingStep view={view} locale={store.locale} />}
          {!closed && step === "payment" && (
            <PaymentStep view={view} locale={store.locale} idempotencyKey={randomUUID()} />
          )}
          {/* Phones: where it's going comes after paying, not before. */}
          {!closed && step === "payment" && (
            <div className="lg:hidden">
              <DeliveryDetails view={view} locale={store.locale} />
            </div>
          )}
        </div>
        <aside className="order-first flex min-w-0 flex-col gap-3 lg:order-none lg:sticky lg:top-6 lg:self-start">
          <OrderSummary
            view={view}
            locale={store.locale}
            trust={trust}
            policyLink={checkoutPolicyLink(theme)}
            step={step === "payment" ? "payment" : "information"}
          />
          {!closed && step === "payment" && (
            <div className="hidden lg:block">
              <DeliveryDetails view={view} locale={store.locale} />
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
