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
import { CardBrands, CardFields, useStripeInline, WALLETS } from "./stripe-methods";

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
  const latest = useRef(savedKey);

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
  useEffect(() => () => clearTimeout(timer.current), []);

  const options = quotes.options;
  const err = state.errors?.shipping_method_id;
  return (
    <form
      action={action}
      onSubmit={onSubmit}
      onChange={(e) => refresh(e.currentTarget)}
      onInput={(e) => refresh(e.currentTarget)}
      noValidate
      className="flex flex-col gap-8"
    >
      <input type="hidden" name="ships" value={ships ? "1" : "0"} />
      <FormMessage message={state.message} />
      <fieldset className="flex flex-col gap-4">
        <legend className="mb-3 text-xl font-semibold">Contact</legend>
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
      <fieldset>
        <legend className="mb-3 text-xl font-semibold">
          {ships ? "Shipping address" : "Billing address"}
        </legend>
        <AddressFields
          prefix={ships ? "shipping_address" : "billing_address"}
          value={ships ? view.shipping_address : view.billing_address}
          countries={ships ? view.shipping_countries : null}
          errors={state.errors}
          locale={locale}
        />
      </fieldset>
      {ships && (
        <fieldset aria-describedby={err ? "ship-err" : undefined} aria-busy={loading}>
          <legend className="mb-3 text-xl font-semibold">Shipping method</legend>
          {options === null ? (
            <p className="rounded-[var(--sf-box-radius)] border border-line p-4 text-sm text-muted">
              {loading
                ? "Finding shipping options…"
                : "Enter your address to see shipping options."}
            </p>
          ) : options.length === 0 ? (
            <p className="rounded-[var(--sf-box-radius)] border border-line p-4 text-sm text-muted">
              {loading
                ? "Finding shipping options…"
                : "We can’t ship to this address yet. Please use a different address."}
            </p>
          ) : (
            <div
              className={`divide-y divide-line rounded-[var(--sf-box-radius)] border border-line ${loading ? "opacity-60" : ""}`}
              data-testid="shipping-methods"
            >
              {options.map((o) => (
                <label
                  key={o.id}
                  className="flex cursor-pointer items-start gap-3 p-4 has-[:checked]:bg-surface"
                >
                  <input
                    type="radio"
                    name="shipping_method_id"
                    value={o.id}
                    checked={o.id === method}
                    onChange={() => setMethod(o.id)}
                    className="mt-1 accent-[var(--sf-accent)]"
                  />
                  <span className="flex-1">
                    <span className="block font-medium">{o.name}</span>
                    {o.description && (
                      <span className="block text-sm text-muted">{o.description}</span>
                    )}
                    {describeEstimate(o.estimate) && (
                      <span className="block text-sm text-muted">
                        {describeEstimate(o.estimate)}
                      </span>
                    )}
                  </span>
                  <span className="font-medium">
                    {o.price_minor === 0 ? "Free" : money(o.price_minor)}
                  </span>
                </label>
              ))}
            </div>
          )}
          <FieldError id="ship-err" message={err} />
        </fieldset>
      )}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link href="/cart" className="sf-link text-sm">
          Return to cart
        </Link>
        <SubmitButton
          className="sf-button"
          pending={pending}
          disabled={ships && (loading || options?.length === 0)}
          pendingLabel="Saving…"
        >
          Continue to payment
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
      <label className="flex cursor-pointer items-start gap-3 p-4 has-[:checked]:bg-surface">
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
          className="mt-1 accent-[var(--sf-accent)]"
        />
        <span className="flex-1">
          <span className="block font-medium">{label}</span>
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

      <fieldset aria-describedby={errors.payment_method ? "pay-err" : undefined}>
        <legend className="mb-1 text-xl font-semibold">Payment</legend>
        <p className="mb-3 text-sm text-muted">
          {view.stripe
            ? "All transactions are secure and encrypted."
            : "All transactions are secure. No card details are collected here."}
        </p>
        {view.payment_options.length === 0 ? (
          <p className="rounded-[var(--sf-box-radius)] border border-line p-4 text-sm text-muted">
            This store isn’t accepting orders right now.
          </p>
        ) : (
          <div className="divide-y divide-line rounded-[var(--sf-box-radius)] border border-line">
            {view.payment_options.flatMap((p) =>
              p.key === "stripe" && view.stripe
                ? [
                    row(
                      "stripe",
                      <span className="flex flex-wrap items-center justify-between gap-2">
                        Credit / debit card <CardBrands />
                      </span>,
                      undefined,
                      <div className={byCard ? "px-4 pb-4" : "hidden"}>
                        <CardFields s={stripe} defaultName={cardName} />
                      </div>,
                    ),
                    ...WALLETS.filter((w) => stripe.wallets[w.key]).map((w) =>
                      row(`stripe:${w.key}`, w.label, `Pay with ${w.label}.`),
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
          <legend className="mb-3 text-xl font-semibold">Billing address</legend>
          <div className="divide-y divide-line rounded-[var(--sf-box-radius)] border border-line">
            {[
              ["same", "Same as shipping address"],
              ["different", "Use a different billing address"],
            ].map(([v, label]) => (
              <label
                key={v}
                className="flex cursor-pointer items-center gap-3 p-4 has-[:checked]:bg-surface"
              >
                <input
                  type="radio"
                  name="billing"
                  value={v}
                  checked={billing === v}
                  onChange={() => setBilling(v!)}
                  className="accent-[var(--sf-accent)]"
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
          <legend className="mb-3 text-xl font-semibold">Additional details</legend>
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

      <div className="flex flex-wrap items-center justify-between gap-4">
        <Link href="/checkout?step=information" className="sf-link text-sm">
          Return to information
        </Link>
        {/* Apple Pay / Google Pay pay with their own button, in place of "Place order". */}
        {view.stripe && (
          <div className={wallet ? "w-full sm:w-auto sm:min-w-56" : "h-0 w-0 overflow-hidden"}>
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
            className="sf-button w-full sm:w-auto sm:min-w-56"
            pending={pending || stripe.busy}
            disabled={!view.payment_options.length}
            pendingLabel={stripe.busy ? "Paying…" : "Placing your order…"}
          >
            {byCard ? "Pay now" : "Place order"} · {money(view.totals.total_minor)}
          </SubmitButton>
        )}
      </div>
    </form>
  );
}
