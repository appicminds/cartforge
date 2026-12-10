"use client";

import type { StorefrontVariant } from "@cartforge/types";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { addToCart } from "@/app/actions/cart";
import { discountPercent, formatMoney } from "@/lib/money";
import { findVariant, type Selection } from "@/lib/variants";

/** What the quick-add panel needs from a product (kept small: it's sent to the browser). */
export interface QuickAddProduct {
  handle: string;
  title: string;
  currency: string;
  image: string | null;
  options: { name: string; values: string[] }[];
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
          <QuickAddSheet product={product} locale={locale} onClose={() => setOpen(false)} />,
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

function QuickAddSheet({
  product,
  locale,
  onClose,
}: {
  product: QuickAddProduct;
  locale?: string;
  onClose: () => void;
}) {
  const id = useId();
  const router = useRouter();
  const [sel, setSel] = useState<Selection>(() =>
    // An option with a single value needs no choice.
    Object.fromEntries(
      product.options.filter((o) => o.values.length === 1).map((o) => [o.name, o.values[0]!]),
    ),
  );
  const [pending, start] = useTransition();
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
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
    if (!variant || !variant.available) return;
    setResult(null);
    start(async () => {
      const r = await addToCart(variant.id, 1);
      setResult({ ok: r.ok, message: r.ok ? "Added to your bag" : r.message });
      if (r.ok) router.refresh(); // header bag count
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
                  <span className="text-sm font-semibold text-sale">−{pct}%</span>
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
                  return (
                    <label
                      key={value}
                      className={`relative inline-flex min-h-11 min-w-12 cursor-pointer items-center justify-center rounded-[min(var(--sf-radius),999px)] border px-3 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${checked ? "border-ink bg-ink text-bg" : needs ? "border-sale" : "border-line hover:border-ink"} ${off && !checked ? "text-muted line-through decoration-1" : ""}`}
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
                      {value}
                      {off && <span className="sr-only"> (sold out)</span>}
                    </label>
                  );
                })}
              </div>
              {needs && (
                <p id={`${id}-${o.name}-err`} className="mt-2 text-sm text-sale" role="alert">
                  Please select a {o.name.toLowerCase()}.
                </p>
              )}
            </fieldset>
          );
        })}

        {variant && !variant.available && (
          <p className="mt-4 text-sm text-sale" role="status">
            This combination is sold out. Please choose another.
          </p>
        )}
        {result && (
          <p
            role="status"
            className={`mt-4 flex items-center justify-between gap-3 rounded-[var(--sf-box-radius)] p-3 text-sm ${result.ok ? "bg-surface" : "border border-sale text-sale"}`}
          >
            {result.message}
            {result.ok && (
              <Link href="/cart" className="sf-link font-medium">
                View bag
              </Link>
            )}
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
