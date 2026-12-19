"use client";

import type { StorefrontLabel, StorefrontVariant } from "@cartforge/types";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { addToBag } from "@/lib/cart-client";
import { discountPercent, formatMoney } from "@/lib/money";
import { findVariant, type Selection } from "@/lib/variants";
import { isColourOption, swatchColour } from "./product-extras";
import { ProductLabels } from "./product-labels";

/** What the quick-add panel needs from a product (kept small: it's sent to the browser). */
export interface QuickAddProduct {
  handle: string;
  title: string;
  currency: string;
  image: string | null;
  labels?: StorefrontLabel[];
  options: { name: string; values: string[]; swatches?: Record<string, string> }[];
  variants: Pick<
    StorefrontVariant,
    "id" | "options" | "price_minor" | "compare_at_minor" | "available"
  >[];
}

function BagPlusIcon() {
  return (
    <svg
      aria-hidden
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="M5 8h14l-1.2 11.1a2 2 0 0 1-2 1.9H8.2a2 2 0 0 1-2-1.9L5 8Z" strokeLinejoin="round" />
      <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
      <path d="M12 11.5v5M9.5 14h5" strokeLinecap="round" />
    </svg>
  );
}

/**
 * The bag button on a product card. Tapping it opens a bottom sheet where the
 * shopper must pick a size (and every other option) before adding to the bag.
 */
export function QuickAdd({ product, locale }: { product: QuickAddProduct; locale?: string }) {
  const [open, setOpen] = useState(false);
  /** After a successful add the sheet closes and a short note confirms it. */
  const [added, setAdded] = useState<string | null>(null);
  useEffect(() => {
    if (!added) return;
    const t = setTimeout(() => setAdded(null), 4000);
    return () => clearTimeout(t);
  }, [added]);
  const soldOut = !product.variants.some((v) => v.available);
  if (soldOut || !product.variants.length) return null;
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className="absolute bottom-2 right-2 z-10 flex h-10 w-10 items-center justify-center rounded-full bg-bg/95 text-ink shadow-md transition hover:scale-105 hover:bg-bg"
        data-testid="quick-add"
      >
        <BagPlusIcon />
        <span className="sr-only">Add {product.title} to bag</span>
      </button>
      {open &&
        createPortal(
          <QuickAddSheet
            product={product}
            locale={locale}
            onClose={() => setOpen(false)}
            onAdded={(message) => {
              setOpen(false);
              setAdded(message);
            }}
          />,
          document.body,
        )}
      {added &&
        createPortal(
          <AddedToast
            title={product.title}
            image={product.image}
            message={added}
            onClose={() => setAdded(null)}
          />,
          document.body,
        )}
    </>
  );
}

/**
 * Whether `value` can still be bought given only the options chosen so far
 * (nothing is pre-selected here, unlike the product page).
 */
function partialState(
  variants: QuickAddProduct["variants"],
  sel: Selection,
  option: string,
  value: string,
): "available" | "sold_out" | "unavailable" {
  const wanted = { ...sel, [option]: value };
  const matching = variants.filter((v) =>
    Object.entries(wanted).every(([name, val]) =>
      v.options.some((o) => o.option === name && o.value === val),
    ),
  );
  if (!matching.length) return "unavailable";
  return matching.some((v) => v.available) ? "available" : "sold_out";
}

/** "Added to your bag": a small note at the bottom of the screen that goes away by itself. */
function AddedToast({
  title,
  image,
  message,
  onClose,
}: {
  title: string;
  image: string | null;
  message: string;
  onClose: () => void;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-[70] mx-auto flex max-w-md items-center gap-3 rounded-[var(--sf-box-radius)] border border-line bg-bg p-3 text-sm text-ink shadow-lg md:bottom-6"
      data-testid="quick-add-toast"
    >
      {image && (
        <img
          src={image}
          alt=""
          className="h-12 w-9 shrink-0 rounded-[var(--sf-card-radius)] bg-surface object-cover"
        />
      )}
      <span className="min-w-0 flex-1">
        <span className="block font-medium">
          {message === "Added to your cart." ? "Added to your bag" : message}
        </span>
        <span className="block truncate text-muted">{title}</span>
      </span>
      <Link href="/cart" className="sf-link shrink-0 font-medium">
        View bag
      </Link>
      <button
        type="button"
        onClick={onClose}
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full hover:bg-surface"
      >
        <svg
          aria-hidden
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
        <span className="sr-only">Dismiss</span>
      </button>
    </div>
  );
}

function QuickAddSheet({
  product,
  locale,
  onClose,
  onAdded,
}: {
  product: QuickAddProduct;
  locale?: string;
  onClose: () => void;
  onAdded: (message: string) => void;
}) {
  const id = useId();
  const [sel, setSel] = useState<Selection>(() =>
    // An option with a single value needs no choice.
    Object.fromEntries(
      product.options.filter((o) => o.values.length === 1).map((o) => [o.name, o.values[0]!]),
    ),
  );
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ message: string } | null>(null);
  const [tried, setTried] = useState(false);
  const panel = useRef<HTMLDivElement>(null);

  // Lock page scroll, close on Escape, focus the panel.
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    panel.current?.focus();
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [onClose]);

  const variants = product.variants as StorefrontVariant[];
  const missing = product.options.filter((o) => !sel[o.name]).map((o) => o.name);
  const variant = missing.length
    ? undefined
    : (findVariant(variants, sel) ?? (product.options.length ? undefined : variants[0]));
  const price = variant?.price_minor ?? null;
  const shown = variant ?? variants.find((v) => v.available) ?? variants[0]!;
  const money = (m: number) => formatMoney(m, product.currency, locale);
  const pct = discountPercent({
    price_min_minor: shown.price_minor,
    compare_at_min_minor: shown.compare_at_minor,
  });

  const add = () => {
    setTried(true);
    if (!variant || !variant.available || pending) return;
    setResult(null);
    setPending(true);
    void addToBag(variant.id, 1).then((r) => {
      setPending(false);
      // Done: close the sheet; the toast confirms and the header badge already updated.
      if (r.ok) onAdded(r.message);
      else setResult({ message: r.message });
    });
  };

  const label = (name: string) => `Select ${name.toLowerCase()}`;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center md:items-center"
      data-testid="quick-add-sheet"
    >
      <button
        type="button"
        aria-label="Close"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/40"
      />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        className="relative max-h-[85vh] w-full overflow-y-auto rounded-t-2xl bg-bg p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-left text-ink shadow-xl outline-none md:max-w-md md:rounded-2xl"
      >
        <div aria-hidden className="mx-auto mb-4 h-1 w-10 rounded-full bg-line md:hidden" />
        <div className="flex gap-4">
          {product.image && (
            <img
              src={product.image}
              alt=""
              className="h-24 w-[4.5rem] shrink-0 rounded-[var(--sf-card-radius)] bg-surface object-cover"
            />
          )}
          <div className="min-w-0 flex-1">
            <ProductLabels labels={product.labels} className="mb-1.5" />
            <p id={`${id}-title`} className="text-base font-medium leading-snug">
              {product.title}
            </p>
            <p className="mt-1 flex flex-wrap items-baseline gap-x-2">
              {shown.price_minor !== null && (
                <span className={pct ? "font-semibold text-sale" : "font-medium"}>
                  {money(shown.price_minor)}
                </span>
              )}
              {pct && shown.compare_at_minor !== null && (
                <>
                  <s className="text-sm text-muted">{money(shown.compare_at_minor)}</s>
                  <span className="whitespace-nowrap text-xs uppercase tracking-[0.08em] text-muted">
                    {pct}% off
                  </span>
                </>
              )}
            </p>
            <Link
              href={`/products/${product.handle}`}
              className="sf-link mt-1 inline-block text-sm text-muted"
            >
              View full details
            </Link>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="-mr-2 -mt-2 flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-surface"
          >
            <svg
              aria-hidden
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
            <span className="sr-only">Close</span>
          </button>
        </div>

        {product.options.map((o) => {
          const needs = tried && !sel[o.name];
          return (
            <fieldset
              key={o.name}
              className="mt-5"
              aria-describedby={needs ? `${id}-${o.name}-err` : undefined}
            >
              <legend className="mb-2 text-sm font-medium">
                {o.name}
                {sel[o.name] && <span className="ml-2 font-normal text-muted">{sel[o.name]}</span>}
              </legend>
              <div className="flex flex-wrap gap-2">
                {o.values.map((value) => {
                  const state = partialState(product.variants, sel, o.name, value);
                  const checked = sel[o.name] === value;
                  const off = state !== "available";
                  const colour = isColourOption(o.name)
                    ? (o.swatches?.[value] ?? swatchColour(value))
                    : null;
                  return (
                    <label
                      key={value}
                      className={`relative inline-flex min-h-11 min-w-12 cursor-pointer items-center justify-center gap-2 rounded-[min(var(--sf-radius),999px)] border px-3 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${checked ? "border-ink bg-ink text-bg" : needs ? "border-sale" : "border-line hover:border-ink"} ${off && !checked ? "text-muted line-through decoration-1" : ""}`}
                    >
                      <input
                        type="radio"
                        name={`${id}-${o.name}`}
                        value={value}
                        checked={checked}
                        onChange={() => {
                          setSel((cur) => ({ ...cur, [o.name]: value }));
                          setResult(null);
                        }}
                        className="sr-only"
                      />
                      {colour && (
                        <span
                          aria-hidden
                          className="size-4 shrink-0 rounded-full ring-1 ring-inset ring-black/15"
                          style={{ background: colour }}
                        />
                      )}
                      {value}
                      {off && <span className="sr-only"> (sold out)</span>}
                    </label>
                  );
                })}
              </div>
              {needs && (
                <p id={`${id}-${o.name}-err`} className="mt-2 text-sm text-error" role="alert">
                  Please select a {o.name.toLowerCase()}.
                </p>
              )}
            </fieldset>
          );
        })}

        {variant && !variant.available && (
          <p className="mt-4 text-sm text-error" role="status">
            This combination is sold out. Please choose another.
          </p>
        )}
        {result && (
          <p
            role="alert"
            className="mt-4 rounded-[var(--sf-box-radius)] border border-error p-3 text-sm text-error"
          >
            {result.message}
          </p>
        )}
        <button
          type="button"
          onClick={add}
          disabled={pending || (!!variant && !variant.available)}
          className={`sf-button mt-5 w-full justify-center ${!variant ? "opacity-60" : ""}`}
          data-testid="quick-add-submit"
        >
          {pending
            ? "Adding…"
            : missing.length
              ? label(missing[0]!)
              : price !== null
                ? `Add to bag · ${money(price)}`
                : "Add to bag"}
        </button>
      </div>
    </div>
  );
}
