"use client";

import { describeEstimate } from "@cartforge/checkout-engine/shipping";
import Link from "next/link";
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import { placeOrder, quoteShipping, saveInformation, saveShipping } from "@/app/actions/checkout";
import type { CheckoutView, FormState, ShippingOption } from "@/lib/commerce-types";
import { formatMoney } from "@/lib/money";
import { SubmitButton } from "../submit-button";
import { AddressFields, Field, FieldError, FormMessage } from "./fields";
import { CardFields, useStripeInline, WALLETS } from "./stripe-methods";

/**
 * React resets a form after a form action runs, which would wipe the shopper's
 * entries whenever the server reports a validation error. With JavaScript we
 * submit through the action ourselves (no reset); without it the form's
 * `action` still posts natively.
 */
function useKeepValues(action: (fd: FormData) => void) {
  return (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => action(fd));
  };
}

/** What shipping prices depend on, read from the address fields as the shopper types. */
function quoteAddress(form: HTMLFormElement) {
  const v = (f: string) => {
    const el = form.elements.namedItem(`shipping_address.${f}`);
    return el && "value" in el ? String(el.value).trim() : "";
  };
  return { country: v("country"), region: v("region") || null, city: v("city") || null };
}

export function InformationStep({ view, locale }: { view: CheckoutView; locale?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveInformation, {});
  const onSubmit = useKeepValues(action);
  const ships = view.shipping_required;
  const money = (m: number) => formatMoney(m, view.cart.currency, locale);
  const saved = view.shipping_address;
  const savedKey = saved
    ? JSON.stringify([saved.country, saved.region ?? null, saved.city ?? null])
    : "";
  // Shipping methods for the address on screen: the saved one's to start with.
  const [quotes, setQuotes] = useState<{ key: string; options: ShippingOption[] | null }>({
    key: savedKey,
    options: saved ? view.shipping_options : null,
  });
  const [loading, setLoading] = useState(false);
  const [method, setMethod] = useState(view.shipping_method_id ?? view.shipping_options[0]?.id);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  // Empty at first so the address on screen is quoted once on load: it may be prefilled
  // from the shopper's account rather than saved on the checkout.
  const latest = useRef("");
  const formRef = useRef<HTMLFormElement>(null);

  const refresh = (form: HTMLFormElement) => {
    if (!ships) return;
    const a = quoteAddress(form);
    const key = JSON.stringify([a.country, a.region, a.city]);
    if (key === latest.current) return;
    latest.current = key;
    clearTimeout(timer.current);
    if (!a.country || !a.city) {
      setQuotes({ key, options: null });
      return;
    }
    setLoading(true);
    timer.current = setTimeout(async () => {
      const options = await quoteShipping(a);
      if (latest.current !== key) return; // the address changed again meanwhile
      setQuotes({ key, options });
      setLoading(false);
      setMethod((m) => (options?.some((o) => o.id === m) ? m : options?.[0]?.id));
    }, 400);
  };
  useEffect(() => {
    if (formRef.current) refresh(formRef.current);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on load
  }, []);

  const options = quotes.options;
  const err = state.errors?.shipping_method_id;
  return (
    <form
      ref={formRef}
      action={action}
      onSubmit={onSubmit}
      onChange={(e) => refresh(e.currentTarget)}
      onInput={(e) => refresh(e.currentTarget)}
      noValidate
      className="flex flex-col gap-6"
    >
      <input type="hidden" name="ships" value={ships ? "1" : "0"} />
      <div className="sf-co-card flex flex-col gap-7">
        <FormMessage message={state.message} />
        <fieldset>
          <legend className="sf-co-h mb-4">
            {ships ? "Where would you like us to deliver?" : "Billing address"}
          </legend>
          <AddressFields
            prefix={ships ? "shipping_address" : "billing_address"}
            value={ships ? view.shipping_address : view.billing_address}
            countries={ships ? view.shipping_countries : null}
            errors={state.errors}
            locale={locale}
          />
        </fieldset>
        <hr className="border-line" />
        <fieldset className="flex flex-col gap-4">
          <legend className="sf-co-h mb-4">How can we reach you?</legend>
          <Field
            name="email"
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            defaultValue={view.email}
            errors={state.errors}
            required
          />
          {view.phone_mode !== "hidden" && (
            <Field
              name="phone"
              label="Phone"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              defaultValue={view.phone}
              errors={state.errors}
              required={view.phone_mode === "required"}
            />
          )}
        </fieldset>
        {ships && <hr className="border-line" />}
        {ships && (
          <fieldset aria-describedby={err ? "ship-err" : undefined} aria-busy={loading}>
            <legend className="sf-co-h mb-2">Delivery options</legend>
            {options === null ? (
              <p className="py-3 text-sm text-muted">
                {loading
                  ? "Finding delivery options…"
                  : "Enter your address to see delivery options."}
              </p>
            ) : options.length === 0 ? (
              <p className="py-3 text-sm text-muted">
                {loading
                  ? "Finding delivery options…"
                  : "We can’t deliver to this address yet. Please use a different address."}
              </p>
            ) : (
              <div
                className={`sf-choices ${loading ? "opacity-60" : ""}`}
                data-testid="shipping-methods"
              >
                {options.map((o) => (
                  <label key={o.id} className="flex cursor-pointer items-start gap-3 py-4">
                    <input
                      type="radio"
                      name="shipping_method_id"
                      value={o.id}
                      checked={o.id === method}
                      onChange={() => setMethod(o.id)}
                      className="mt-1 size-4 accent-[var(--sf-accent)]"
                    />
                    <span className="flex-1">
                      <span className="block font-semibold">{o.name}</span>
                      {o.description && (
                        <span className="block text-sm text-muted">{o.description}</span>
                      )}
                      {describeEstimate(o.estimate) && (
                        <span className="block text-sm text-muted">
                          {describeEstimate(o.estimate)}
                        </span>
                      )}
                    </span>
                    <span className="font-semibold">
                      {o.price_minor === 0 ? "Free" : money(o.price_minor)}
                    </span>
                  </label>
                ))}
              </div>
            )}
            <FieldError id="ship-err" message={err} />
          </fieldset>
        )}
      </div>
      <div className="flex flex-col-reverse items-stretch gap-4 sm:flex-row sm:items-center sm:justify-between">
        <Link
          href="/cart"
          className="inline-flex items-center gap-2 self-center text-sm sm:self-auto"
        >
          <span aria-hidden>←</span> Return to cart
        </Link>
        <SubmitButton
          className="sf-button w-full sm:w-auto sm:min-w-72"
          pending={pending}
          disabled={ships && (loading || options?.length === 0)}
          pendingLabel="Saving…"
        >
          Continue to payment <span aria-hidden>→</span>
        </SubmitButton>
      </div>
    </form>
  );
}

/** Only without JavaScript: the address step can't list shipping methods live. */
export function ShippingStep({ view, locale }: { view: CheckoutView; locale?: string }) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveShipping, {});
  const onSubmit = useKeepValues(action);
  const money = (m: number) => formatMoney(m, view.cart.currency, locale);
  const selected = view.shipping_method_id ?? view.shipping_options[0]?.id;
  const err = state.errors?.shipping_method_id;
  return (
    <form action={action} onSubmit={onSubmit} className="flex flex-col gap-8">
      <FormMessage message={state.message} />
      <fieldset aria-describedby={err ? "ship-err" : undefined}>
        <legend className="mb-3 text-xl font-semibold">Shipping method</legend>
        {view.shipping_options.length === 0 ? (
          <p className="rounded-[var(--sf-box-radius)] border border-line p-4 text-sm text-muted">
            We can’t ship to this address yet. Please use a different address.
          </p>
        ) : (
          <div className="divide-y divide-line rounded-[var(--sf-box-radius)] border border-line">
            {view.shipping_options.map((o) => (
              <label
                key={o.id}
                className="flex cursor-pointer items-start gap-3 p-4 has-[:checked]:bg-surface"
              >
                <input
                  type="radio"
                  name="shipping_method_id"
                  value={o.id}
                  defaultChecked={o.id === selected}
                  className="mt-1 accent-[var(--sf-accent)]"
                />
                <span className="flex-1">
                  <span className="block font-medium">{o.name}</span>
                  {o.description && (
                    <span className="block text-sm text-muted">{o.description}</span>
                  )}
                  {describeEstimate(o.estimate) && (
                    <span className="block text-sm text-muted">{describeEstimate(o.estimate)}</span>
                  )}
                </span>
                <span className="font-medium">
                  {o.price_minor === 0 ? (o.free ? "Free" : "Free") : money(o.price_minor)}
                </span>
              </label>
            ))}
          </div>
        )}
        <FieldError id="ship-err" message={err} />
      </fieldset>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link href="/checkout?step=information" className="sf-link text-sm">
          Return to information
        </Link>
        <SubmitButton
          className="sf-button"
          pending={pending}
          disabled={!view.shipping_options.length}
          pendingLabel="Saving…"
        >
          Continue to payment
        </SubmitButton>
      </div>
    </form>
  );
}

export function PaymentStep({
  view,
  locale,
  idempotencyKey,
}: {
  view: CheckoutView;
  locale?: string;
  idempotencyKey: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(placeOrder, {});
  const keepValues = useKeepValues(action);
  const form = useRef<HTMLFormElement>(null);
  // Messages from paying on this page (card / wallet), which doesn't go through the action.
  const [inline, setInline] = useState<FormState | null>(null);
  const stripe = useStripeInline({
    config: view.stripe,
    email: view.email,
    phone: view.phone,
    // Billing address as it stands; a different one typed on this step isn't saved yet.
    address: view.billing_same_as_shipping ? view.shipping_address : view.billing_address,
    form,
    onState: setInline,
  });
  const [billing, setBilling] = useState(view.billing_same_as_shipping ? "same" : "different");
  const money = (m: number) => formatMoney(m, view.cart.currency, locale);
  const shown = inline ?? state;
  const errors = shown.errors ?? {};
  const checkboxes = view.custom_fields.filter((f) => f.type === "checkbox").map((f) => f.key);
  const [method, setMethod] = useState(view.payment_method ?? view.payment_options[0]?.key);
  const wallet = view.stripe ? WALLETS.find((w) => method === `stripe:${w.key}`) : undefined;
  const byCard = !!view.stripe && method === "stripe";
  const named = view.billing_address ?? view.shipping_address;
  const cardName = [named?.first_name, named?.last_name].filter(Boolean).join(" ");

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    if (!byCard) {
      setInline(null);
      return keepValues(e);
    }
    e.preventDefault();
    const name = new FormData(e.currentTarget).get("card_name");
    void stripe.payByCard(typeof name === "string" ? name.trim() : "");
  };

  const row = (
    value: string,
    label: React.ReactNode,
    description?: string,
    extra?: React.ReactNode,
  ) => (
    <div key={value}>
      <label className="flex cursor-pointer items-center gap-3 py-4">
        <input
          type="radio"
          name="payment_method"
          value={value}
          checked={method === value}
          onChange={() => {
            setMethod(value);
            setInline(null);
          }}
          // Once a card payment has placed the order, it's paid by Stripe (or later).
          disabled={!!stripe.placed && !value.startsWith("stripe")}
          className="size-4 shrink-0 accent-[var(--sf-accent)]"
        />
        <MethodIcon method={value} currency={view.cart.currency} />
        <span className="flex-1">
          <span className="block">{label}</span>
          {description && <span className="block text-sm text-muted">{description}</span>}
        </span>
      </label>
      {extra}
    </div>
  );

  return (
    <form ref={form} action={action} onSubmit={onSubmit} noValidate className="flex flex-col gap-8">
      <input type="hidden" name="idempotency_key" value={idempotencyKey} />
      <input type="hidden" name="expected_total" value={view.totals.total_minor} />
      <input type="hidden" name="ships" value={view.shipping_required ? "1" : "0"} />
      <input type="hidden" name="custom_checkboxes" value={checkboxes.join(",")} />
      <FormMessage message={shown.message} />

      <div className="sf-co-card flex flex-col gap-7">
        <fieldset aria-describedby={errors.payment_method ? "pay-err" : undefined}>
          <legend className="sf-co-h mb-1">Select payment method</legend>
          <p className="mb-2 text-sm text-muted">
            {view.stripe
              ? "All transactions are secure and encrypted."
              : "All transactions are secure. No card details are collected here."}
          </p>
          {view.payment_options.length === 0 ? (
            <p className="py-3 text-sm text-muted">This store isn’t accepting orders right now.</p>
          ) : (
            <div className="sf-choices sf-co-rule border-b border-line">
              {view.payment_options.flatMap((p) =>
                p.key === "stripe" && view.stripe
                  ? [
                      row(
                        "stripe",
                        "Credit or debit card",
                        undefined,
                        <div className={byCard ? "pb-5 sm:pl-[4.75rem]" : "hidden"}>
                          <CardFields s={stripe} defaultName={cardName} />
                        </div>,
                      ),
                      ...WALLETS.filter((w) => stripe.wallets[w.key]).map((w) =>
                        row(`stripe:${w.key}`, w.label),
                      ),
                    ]
                  : [row(p.key, p.label, p.description)],
              )}
            </div>
          )}
          <FieldError id="pay-err" message={errors.payment_method} />
        </fieldset>

        {view.shipping_required && (
          <fieldset>
            <legend className="sf-co-h mb-2">Billing address</legend>
            <div className="sf-choices">
              {[
                ["same", "Same as shipping address"],
                ["different", "Use a different billing address"],
              ].map(([v, label]) => (
                <label key={v} className="flex cursor-pointer items-center gap-3 py-3.5">
                  <input
                    type="radio"
                    name="billing"
                    value={v}
                    checked={billing === v}
                    onChange={() => setBilling(v!)}
                    className="size-4 accent-[var(--sf-accent)]"
                  />
                  {label}
                </label>
              ))}
            </div>
            {billing === "different" && (
              <div className="mt-4">
                <AddressFields
                  prefix="billing_address"
                  value={view.billing_address}
                  countries={null}
                  errors={errors}
                  locale={locale}
                />
              </div>
            )}
          </fieldset>
        )}

        {view.custom_fields.length > 0 && (
          <fieldset className="flex flex-col gap-4">
            <legend className="sf-co-h mb-4">Additional details</legend>
            {view.custom_fields.map((f) => {
              const name = `custom.${f.key}`;
              const err = errors[`custom_fields.${f.key}`];
              const id = `cf-${f.key}`;
              const value = view.custom_field_values[f.key];
              const described =
                [f.help && `${id}-help`, err && `${id}-err`].filter(Boolean).join(" ") || undefined;
              return (
                <div key={f.key}>
                  {f.type === "checkbox" ? (
                    <label className="flex items-start gap-3">
                      <input
                        id={id}
                        type="checkbox"
                        name={name}
                        defaultChecked={value === true}
                        aria-describedby={described}
                        aria-invalid={err ? true : undefined}
                        className="mt-1 accent-[var(--sf-accent)]"
                      />
                      <span>
                        {f.label}
                        {!f.required && <span className="text-muted"> (optional)</span>}
                      </span>
                    </label>
                  ) : (
                    <>
                      <label htmlFor={id} className="mb-1 block text-sm">
                        {f.label}
                        {!f.required && <span className="text-muted"> (optional)</span>}
                      </label>
                      {f.type === "select" ? (
                        <select
                          id={id}
                          name={name}
                          defaultValue={typeof value === "string" ? value : ""}
                          aria-describedby={described}
                          aria-invalid={err ? true : undefined}
                          className="sf-field sf-select w-full"
                        >
                          <option value="">Choose…</option>
                          {f.options.map((o) => (
                            <option key={o} value={o}>
                              {o}
                            </option>
                          ))}
                        </select>
                      ) : f.type === "textarea" ? (
                        <textarea
                          id={id}
                          name={name}
                          rows={3}
                          defaultValue={typeof value === "string" ? value : ""}
                          aria-describedby={described}
                          aria-invalid={err ? true : undefined}
                          className="sf-field w-full"
                        />
                      ) : (
                        <input
                          id={id}
                          name={name}
                          defaultValue={typeof value === "string" ? value : ""}
                          aria-describedby={described}
                          aria-invalid={err ? true : undefined}
                          className="sf-field w-full"
                        />
                      )}
                    </>
                  )}
                  {f.help && (
                    <p id={`${id}-help`} className="mt-1 text-sm text-muted">
                      {f.help}
                    </p>
                  )}
                  <FieldError id={`${id}-err`} message={err} />
                </div>
              );
            })}
          </fieldset>
        )}

        {view.terms && (
          <div>
            <label className="flex items-start gap-3">
              <input
                type="checkbox"
                name="terms"
                defaultChecked={view.terms_accepted}
                aria-describedby={errors.terms ? "terms-err" : undefined}
                aria-invalid={errors.terms ? true : undefined}
                className="mt-1 accent-[var(--sf-accent)]"
              />
              <span>
                {view.terms.label}
                {view.terms.url && (
                  <>
                    {" "}
                    (
                    <a
                      href={view.terms.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sf-link"
                    >
                      read the terms
                    </a>
                    )
                  </>
                )}
              </span>
            </label>
            <FieldError id="terms-err" message={errors.terms} />
          </div>
        )}

        <div className="sf-co-rule flex flex-col-reverse items-stretch gap-4 pt-6 sm:flex-row sm:items-center sm:justify-between">
          <Link
            href="/checkout?step=information"
            className="inline-flex items-center gap-2 self-center text-sm sm:self-auto"
          >
            <span aria-hidden>←</span> Return to information
          </Link>
          {/* Apple Pay / Google Pay pay with their own button, in place of "Place order". */}
          {view.stripe && (
            <div className={wallet ? "w-full sm:w-auto sm:min-w-72" : "h-0 w-0 overflow-hidden"}>
              {WALLETS.map((w) => (
                <div
                  key={w.key}
                  ref={stripe.mount(w.key)}
                  className={wallet?.key === w.key ? "" : "h-0 overflow-hidden"}
                  data-testid={`wallet-${w.key}`}
                />
              ))}
            </div>
          )}
          {!wallet && (
            <SubmitButton
              className="sf-button w-full sm:w-auto sm:min-w-72"
              pending={pending || stripe.busy}
              disabled={!view.payment_options.length}
              pendingLabel={stripe.busy ? "Paying…" : "Placing your order…"}
            >
              {byCard ? "Pay now" : "Place order"} · {money(view.totals.total_minor)}
            </SubmitButton>
          )}
        </div>
      </div>
    </form>
  );
}

/** The small box in front of a payment method: card, wallet or the currency for cash. */
function MethodIcon({ method, currency }: { method: string; currency: string }) {
  const k = method.toLowerCase();
  const content =
    k === "stripe" ? (
      <svg
        aria-hidden
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      >
        <path d="M3 6h18v12H3zM3 10h18M7 15h4" />
      </svg>
    ) : k === "stripe:apple_pay" ? (
      <svg aria-hidden width="14" height="16" viewBox="0 0 17 20" fill="currentColor">
        <path d="M14.1 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9C3.6 4.8 2 5.8 1.1 7.3c-1.9 3.2-.5 8 1.3 10.6.9 1.3 1.9 2.7 3.3 2.6 1.3-.1 1.8-.9 3.4-.9s2 .9 3.4.8c1.4 0 2.3-1.3 3.2-2.6 1-1.5 1.4-2.9 1.4-3-.1 0-2.9-1.1-3-4.2zM11.5 3c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.3 2-1.1 3.1 1.1.1 2.3-.6 3-1.5z" />
      </svg>
    ) : k === "stripe:google_pay" ? (
      <span className="text-sm font-bold">
        <span className="text-[#4285f4]">G</span>
      </span>
    ) : /cod|cash/.test(k) ? (
      <span className="text-[10px]">{currency}</span>
    ) : (
      <svg
        aria-hidden
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
      >
        <path d="M3 10 12 4l9 6M5 10v8M19 10v8M9 10v8M15 10v8M3 20h18" />
      </svg>
    );
  return (
    <span className="sf-choice-icon" aria-hidden>
      {content}
    </span>
  );
}
