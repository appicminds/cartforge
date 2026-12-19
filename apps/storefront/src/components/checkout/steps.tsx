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
import { announceDeliveryPick } from "./delivery-total";
import { ExpressCheckout } from "./express-checkout";
import { AddressFields, Field, FieldError, FormMessage, NameFields, PhoneField } from "./fields";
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

export function InformationStep({
  view,
  locale,
  signIn = false,
  startCountry,
}: {
  view: CheckoutView;
  locale?: string;
  /** Offer signing in, for a saved address. */
  signIn?: boolean;
  /** The address form's country when none is saved; its phone code is the default too. */
  startCountry?: string;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(saveInformation, {});
  const onSubmit = useKeepValues(action);
  const ships = view.shipping_required;
  // A field's error goes once the shopper changes it; the next submit checks again.
  const [edited, setEdited] = useState<{ for: FormState; names: Set<string> }>({
    for: state,
    names: new Set(),
  });
  const editedNames = edited.for === state ? edited.names : new Set<string>();
  const errors = Object.fromEntries(
    Object.entries(state.errors ?? {}).filter(([k]) => !editedNames.has(k)),
  );
  // After a submit with errors, take the shopper to the first field that needs fixing.
  useEffect(() => {
    if (!state.errors || !Object.keys(state.errors).length) return;
    formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus();
  }, [state]);
  const markEdited = (e: FormEvent<HTMLFormElement>) => {
    const name = (e.target as HTMLInputElement).name;
    if (name && state.errors?.[name] && !editedNames.has(name))
      setEdited({ for: state, names: new Set([...editedNames, name]) });
  };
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

  // The last lookup threw (no connection, or the page is older than the site's deploy).
  const [failed, setFailed] = useState(false);

  /** `again`: look the same address up once more, after a failed lookup. */
  const refresh = (form: HTMLFormElement, again = false) => {
    const c = form.elements.namedItem(`${ships ? "shipping" : "billing"}_address.country`);
    if (c && "value" in c && c.value) setCountry(String(c.value));
    if (!ships) return;
    const a = quoteAddress(form);
    const key = JSON.stringify([a.country, a.region, a.city]);
    if (key === latest.current && !again) return;
    latest.current = key;
    clearTimeout(timer.current);
    setFailed(false);
    if (!a.country || !a.city) {
      setQuotes({ key, options: null });
      setLoading(false); // a lookup for the earlier address may have been waiting
      return;
    }
    setLoading(true);
    timer.current = setTimeout(
      async () => {
        let options: ShippingOption[] | null;
        try {
          options = await quoteShipping(a);
        } catch {
          if (latest.current !== key) return;
          setLoading(false);
          setFailed(true);
          return;
        }
        if (latest.current !== key) return; // the address changed again meanwhile
        setQuotes({ key, options });
        setLoading(false);
        setMethod((m) => (options?.some((o) => o.id === m) ? m : options?.[0]?.id));
      },
      again ? 0 : 400,
    );
  };
  useEffect(() => {
    if (formRef.current) refresh(formRef.current);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on load
  }, []);

  const options = quotes.options;
  const err = errors.shipping_method_id;
  const prefix = ships ? "shipping_address" : "billing_address";
  const address = ships ? view.shipping_address : view.billing_address;
  // Wallet buttons up here pay in one step, so only when nothing else must be asked first
  // (terms are accepted by the line under the buttons; a wallet can't fill custom fields).
  const express = !!view.stripe?.express && ships && !view.custom_fields.some((f) => f.required);
  const [expressMsg, setExpressMsg] = useState<string | null>(null);
  const countries = ships ? view.shipping_countries : null;
  // The address's country, for the phone number's default code.
  const [country, setCountry] = useState(
    address?.country ?? (countries?.length === 1 ? countries[0]! : startCountry) ?? null,
  );
  // The order summary shows the delivery price of the option picked here.
  const picked = options?.find((o) => o.id === method);
  const pickedName = picked?.name;
  const pickedPrice = picked?.price_minor;
  useEffect(() => {
    announceDeliveryPick(
      pickedName !== undefined && pickedPrice !== undefined
        ? { name: pickedName, price_minor: pickedPrice }
        : null,
    );
  }, [pickedName, pickedPrice]);
  // Leaving the step: the summary goes back to what's saved.
  useEffect(() => () => announceDeliveryPick(undefined), []);
  return (
    <form
      ref={formRef}
      action={action}
      onSubmit={onSubmit}
      onChange={(e) => {
        refresh(e.currentTarget);
        markEdited(e);
      }}
      onInput={(e) => {
        refresh(e.currentTarget);
        markEdited(e);
      }}
      noValidate
      className="flex flex-col gap-6"
    >
      <input type="hidden" name="ships" value={ships ? "1" : "0"} />
      <div className="sf-co-card flex flex-col gap-7">
        {express && (
          <ExpressCheckout view={view} startCountry={startCountry} onMessage={setExpressMsg} />
        )}
        <FormMessage message={expressMsg ?? undefined} />
        {/* Field errors speak for themselves; a message only for anything else. */}
        <FormMessage message={Object.keys(state.errors ?? {}).length ? undefined : state.message} />
        <fieldset className="flex min-w-0 flex-col gap-4">
          {/* The legend names the group; the heading beside "Sign in" is what's seen. */}
          <legend className="sr-only">How can we reach you?</legend>
          <div className="flex items-baseline justify-between gap-4">
            <p className="sf-co-h" aria-hidden>
              How can we reach you?
            </p>
            {signIn && (
              <Link
                href="/account/login?next=/checkout"
                className="sf-link shrink-0 text-sm font-medium"
              >
                Sign in
              </Link>
            )}
          </div>
          <NameFields prefix={prefix} value={address} errors={errors} />
          <Field
            name="email"
            label="Email"
            type="email"
            inputMode="email"
            autoComplete="email"
            placeholder="e.g. mail@example.com"
            defaultValue={view.email}
            errors={errors}
            required
          />
          {view.phone_mode !== "hidden" && (
            <PhoneField
              name="phone"
              label="Phone number"
              value={view.phone}
              country={country}
              errors={errors}
              required={view.phone_mode === "required"}
            />
          )}
        </fieldset>
        <hr className="border-line" />
        <fieldset className="min-w-0">
          <legend className="sf-co-h mb-4">
            {ships ? "Where would you like us to deliver?" : "Billing address"}
          </legend>
          <AddressFields
            prefix={prefix}
            value={address}
            countries={ships ? view.shipping_countries : null}
            errors={errors}
            locale={locale}
            names={false}
            checkout
            startCountry={startCountry}
          />
        </fieldset>
        {ships && <hr className="border-line" />}
        {ships && (
          <fieldset aria-describedby={err ? "ship-err" : undefined} aria-busy={loading}>
            <legend className="sf-co-h mb-2">Delivery options</legend>
            {failed && !loading ? (
              <p className="py-3 text-sm text-muted" role="alert">
                We couldn’t load delivery options.{" "}
                <button
                  type="button"
                  className="underline"
                  onClick={(e) => refresh(e.currentTarget.form!, true)}
                >
                  Try again
                </button>
              </p>
            ) : options === null ? (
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
          disabled={ships && (loading || failed || options?.length === 0)}
          pendingLabel="Saving…"
        >
          Continue <span aria-hidden>→</span>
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
  // Card and wallets first, then the store's other ways to pay, in their order.
  const sortedOptions = [...view.payment_options].sort(
    (a, b) => Number(b.key === "stripe") - Number(a.key === "stripe"),
  );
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

  // The card's billing address: the delivery address unless the shopper says otherwise.
  const billingChoice = (
    <div className="mt-5">
      <label className="flex cursor-pointer items-center gap-3 text-sm">
        <input
          type="checkbox"
          checked={billing === "same"}
          onChange={(e) => setBilling(e.target.checked ? "same" : "different")}
          className="size-4 accent-[var(--sf-accent)]"
        />
        Billing address is the same as the delivery address
      </label>
      {billing === "different" && (
        <fieldset className="mt-4">
          <legend className="mb-3 text-sm font-semibold">Billing address</legend>
          <AddressFields
            prefix="billing_address"
            value={view.billing_address}
            countries={null}
            errors={errors}
            locale={locale}
            checkout
          />
        </fieldset>
      )}
    </div>
  );

  return (
    <form ref={form} action={action} onSubmit={onSubmit} noValidate className="flex flex-col gap-8">
      <input type="hidden" name="billing" value={byCard ? billing : "same"} />
      <input type="hidden" name="idempotency_key" value={idempotencyKey} />
      <input type="hidden" name="expected_total" value={view.totals.total_minor} />
      <input type="hidden" name="ships" value={view.shipping_required ? "1" : "0"} />
      <input type="hidden" name="custom_checkboxes" value={checkboxes.join(",")} />
      <FormMessage message={Object.keys(errors).length ? undefined : shown.message} />

      <div className="sf-co-card flex flex-col gap-7">
        <fieldset aria-describedby={errors.payment_method ? "pay-err" : undefined}>
          <legend className="sf-co-h mb-4">Select payment method</legend>
          {view.payment_options.length === 0 ? (
            <p className="py-3 text-sm text-muted">This store isn’t accepting orders right now.</p>
          ) : (
            <div className="sf-choices sf-co-rule">
              {sortedOptions.flatMap((p) =>
                p.key === "stripe" && view.stripe
                  ? [
                      row(
                        "stripe",
                        "Credit or debit card",
                        undefined,
                        <div className={byCard ? "pb-5 sm:pl-7" : "hidden"}>
                          <CardFields s={stripe} defaultName={cardName} />
                          {view.shipping_required && billingChoice}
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

        {view.custom_fields.length > 0 && (
          <fieldset className="flex min-w-0 flex-col gap-4">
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

        {view.terms?.required && (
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
          {view.terms && !view.terms.required && view.terms.url ? (
            <p className="text-sm text-muted">
              By placing your order, you agree to our{" "}
              <a
                href={view.terms.url}
                target="_blank"
                rel="noopener noreferrer"
                className="sf-link text-ink"
              >
                Terms and conditions
              </a>
              .
            </p>
          ) : (
            <Link
              href="/checkout?step=information"
              className="inline-flex items-center gap-2 self-center text-sm sm:self-auto"
            >
              <span aria-hidden>←</span> Return to information
            </Link>
          )}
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
              Place order · {money(view.totals.total_minor)}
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
      <ApplePayMark />
    ) : k === "stripe:google_pay" ? (
      <GooglePayMark />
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
  const mark = k === "stripe:apple_pay" || k === "stripe:google_pay";
  return (
    <span className={`sf-choice-icon ${mark ? "sf-wallet-mark" : ""}`} aria-hidden>
      {content}
    </span>
  );
}

/** The Apple Pay mark: the Apple logo and "Pay", black on white. */
function ApplePayMark() {
  return (
    <span className="flex items-center gap-[2px] text-[13px] font-semibold leading-none text-black">
      <svg width="11" height="13" viewBox="0 0 17 20" fill="currentColor">
        <path d="M14.1 10.6c0-2.6 2.1-3.8 2.2-3.9-1.2-1.8-3.1-2-3.7-2-1.6-.2-3.1.9-3.9.9-.8 0-2-.9-3.4-.9C3.6 4.8 2 5.8 1.1 7.3c-1.9 3.2-.5 8 1.3 10.6.9 1.3 1.9 2.7 3.3 2.6 1.3-.1 1.8-.9 3.4-.9s2 .9 3.4.8c1.4 0 2.3-1.3 3.2-2.6 1-1.5 1.4-2.9 1.4-3-.1 0-2.9-1.1-3-4.2zM11.5 3c.7-.9 1.2-2 1.1-3.2-1 0-2.3.7-3 1.6-.7.8-1.3 2-1.1 3.1 1.1.1 2.3-.6 3-1.5z" />
      </svg>
      Pay
    </span>
  );
}

/** The Google Pay mark: Google's four-colour "G" and "Pay". */
function GooglePayMark() {
  return (
    <span className="flex items-center gap-[3px] text-[13px] font-medium leading-none text-[#3c4043]">
      <svg width="13" height="13" viewBox="0 0 48 48">
        <path
          fill="#4285F4"
          d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8c-.5 2.7-2.1 5-4.4 6.6v5.5h7.1c4.2-3.8 6.6-9.5 6.6-16.1z"
        />
        <path
          fill="#34A853"
          d="M24 46c5.9 0 10.9-2 14.5-5.4l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.5-3.8-12.3-9H4.4v5.7C8 41.1 15.4 46 24 46z"
        />
        <path
          fill="#FBBC05"
          d="M11.7 28.2c-.4-1.3-.7-2.7-.7-4.2s.3-2.9.7-4.2v-5.7H4.4C2.9 17.1 2 20.4 2 24s.9 6.9 2.4 9.9l7.3-5.7z"
        />
        <path
          fill="#EA4335"
          d="M24 10.8c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.2 29.9 2 24 2 15.4 2 8 6.9 4.4 14.1l7.3 5.7c1.8-5.2 6.6-9 12.3-9z"
        />
      </svg>
      Pay
    </span>
  );
}
