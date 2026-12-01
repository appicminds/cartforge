"use client";

import type { StorefrontImage, StorefrontProduct } from "@cartforge/types";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, useTransition } from "react";
import { addToCart } from "@/app/actions/cart";
import { formatMoney } from "@/lib/money";
import { choose, initialVariant, selectionOf, valueState } from "@/lib/variants";
import { Icon } from "./theme/icons";

function Gallery({
  images,
  active,
  onSelect,
  title,
}: {
  images: StorefrontImage[];
  active: number;
  onSelect: (i: number) => void;
  title: string;
}) {
  const img = images[active];
  if (!img) {
    return (
      <div className="sf-card-media flex items-center justify-center rounded-[var(--sf-card-radius)] text-muted">
        <span>No image</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-[var(--sf-card-radius)] bg-surface">
        {img.video ? (
          // No type attribute: Chrome plays H.264 .mov files but skips a "video/quicktime" source.
          <video
            key={img.video.url}
            src={img.video.url}
            poster={img.large_url ?? img.url}
            controls
            playsInline
            muted
            loop
            // Started by the shopper choosing it, not on page load (saves their data).
            autoPlay={active !== 0}
            preload={active === 0 ? "metadata" : "auto"}
            width={img.width ?? undefined}
            height={img.height ?? undefined}
            aria-label={img.alt ?? `${title} video`}
            className="h-auto max-h-[80vh] w-full bg-black object-contain"
          />
        ) : (
          <img
            key={img.url}
            src={img.large_url ?? img.url}
            srcSet={
              [
                img.medium_url && `${img.medium_url} 600w`,
                img.large_url && `${img.large_url} 1200w`,
              ]
                .filter(Boolean)
                .join(", ") || undefined
            }
            sizes="(min-width: 1024px) 55vw, 100vw"
            alt={img.alt ?? title}
            width={img.width ?? undefined}
            height={img.height ?? undefined}
            fetchPriority="high"
            className="h-auto w-full object-contain"
          />
        )}
      </div>
      {images.length > 1 && (
        <ul className="grid grid-cols-5 gap-2" aria-label="Product images">
          {images.map((im, i) => (
            <li key={im.url}>
              <button
                type="button"
                onClick={() => onSelect(i)}
                aria-current={i === active ? "true" : undefined}
                className={`relative block w-full overflow-hidden rounded-[var(--sf-card-radius)] border-2 bg-surface ${i === active ? "border-ink" : "border-transparent hover:border-line"}`}
              >
                <img
                  src={im.thumb_url ?? im.url}
                  alt=""
                  loading="lazy"
                  className="aspect-square w-full object-cover"
                />
                {im.video && (
                  <span
                    aria-hidden
                    className="absolute inset-0 flex items-center justify-center bg-black/20"
                  >
                    <span className="flex size-7 items-center justify-center rounded-full bg-white/90 text-black">
                      <svg viewBox="0 0 24 24" className="ml-0.5 size-3.5 fill-current">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    </span>
                  </span>
                )}
                <span className="sr-only">
                  Show {im.video ? "video" : "image"} {i + 1} of {images.length}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export interface InfoBlock {
  id: string;
  type: string;
  settings: Record<string, unknown>;
}

const DEFAULT_BLOCKS: InfoBlock[] = [
  "vendor",
  "title",
  "price",
  "variant_picker",
  "buy_buttons",
  "description",
].map((type) => ({ id: type, type, settings: {} }));

export function ProductView({
  product,
  locale,
  canBuy = true,
  blocks = DEFAULT_BLOCKS,
  galleryRight = false,
  stickyInfo = true,
  related = {},
}: {
  product: StorefrontProduct;
  locale?: string;
  /** False for previews of products customers can't buy yet. */
  canBuy?: boolean;
  /** The theme's "Product information" blocks, in order. */
  blocks?: InfoBlock[];
  galleryRight?: boolean;
  stickyInfo?: boolean;
  /** Products chosen in "Complete the look" blocks, by block id (loaded on the server). */
  related?: Record<string, StorefrontProduct[]>;
}) {
  const { variants, options, currency } = product;
  /** Markets: the merchant doesn't sell this product in the shopper's country. */
  const inMarket = product.market_available !== false;
  const [variantId, setVariantId] = useState(() => initialVariant(variants)?.id);
  const [imageIndex, setImageIndex] = useState(() => initialVariant(variants)?.image_index ?? 0);
  const [qty, setQty] = useState(1);
  const qtyId = useId();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [added, setAdded] = useState<{ ok: boolean; message: string } | null>(null);
  /** "Choice" blocks: the option picked in each (block id → option title). */
  const [choices, setChoices] = useState<Record<string, string>>({});
  const choiceBlocks = blocks.filter((b) => b.type === "choice");
  /** Add-ons (Products → Add-ons): the option picked per group (group id → option id). */
  const addonGroups = useMemo(() => product.addons ?? [], [product.addons]);
  const [addonPicks, setAddonPicks] = useState<Record<string, string>>({});
  const pickedAddons = addonGroups.flatMap((g) => {
    const o =
      g.options.find((x) => x.id === addonPicks[g.id]) ??
      g.options.find((x) => x.is_default && x.available) ??
      g.options.find((x) => x.available) ??
      g.options[0];
    return o ? [{ group: g, option: o }] : [];
  });
  const addonIds = pickedAddons.map((p) => p.option.id);
  const addonExtra = pickedAddons.reduce((a, p) => a + p.option.price_minor, 0);
  const addonBlocked = pickedAddons.some((p) => !p.option.available);
  const properties = choiceBlocks.flatMap((b) => {
    const value = choices[b.id] ?? choiceOptions(b)[0]?.title;
    const name = typeof b.settings.name === "string" ? b.settings.name.trim() : "";
    return name && value ? [{ name, value }] : [];
  });

  const variant = useMemo(
    () => variants.find((v) => v.id === variantId) ?? variants[0],
    [variants, variantId],
  );
  const selection = useMemo(() => (variant ? selectionOf(variant) : {}), [variant]);
  const hasOptions = options.length > 0 && variants.length > 1;

  // Deep links: ?variant=<id> selects that variant after hydration.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("variant");
    const v = wanted ? variants.find((x) => x.id === wanted) : undefined;
    if (v) {
      setVariantId(v.id);
      if (v.image_index !== null) setImageIndex(v.image_index);
    }
  }, [variants]);

  // "Recently viewed" (product recommendations): remembered on this device only.
  useEffect(() => {
    rememberViewed(product, locale);
  }, [product, locale]);

  const pick = (option: string, value: string) => {
    const next = choose(variants, selection, option, value);
    if (!next) return;
    setVariantId(next.id);
    if (next.image_index !== null) setImageIndex(next.image_index);
    const url = new URL(window.location.href);
    url.searchParams.set("variant", next.id);
    window.history.replaceState(null, "", url);
  };

  // The shown price includes the chosen add-ons (the server prices them the same way).
  const price = variant?.price_minor == null ? null : variant.price_minor + addonExtra;
  const compare = variant?.compare_at_minor == null ? null : variant.compare_at_minor + addonExtra;
  const onSale = price !== null && compare !== null && compare > price;
  const available = variant?.available ?? false;

  const text = (b: InfoBlock, k: string) =>
    typeof b.settings[k] === "string" ? (b.settings[k] as string) : "";
  const dropdown = (b: InfoBlock) => b.settings.style === "dropdown";
  const priceBlock = (
    <div className="flex items-center gap-3 text-xl" aria-live="polite">
      {price === null ? (
        <span className="text-muted">Price on request</span>
      ) : onSale ? (
        <>
          <span className="sr-only">Sale price</span>
          <span className="font-semibold text-sale">{formatMoney(price, currency, locale)}</span>
          <span className="sr-only">Regular price</span>
          <s className="text-base text-muted">{formatMoney(compare!, currency, locale)}</s>
          <span className="rounded-full bg-sale px-2.5 py-0.5 text-xs font-medium text-white">
            Sale
          </span>
        </>
      ) : (
        <span>{formatMoney(price, currency, locale)}</span>
      )}
    </div>
  );
  const paidAddons = pickedAddons.filter((p) => p.option.price_minor > 0);
  const addonNote = paidAddons.length ? (
    <p className="-mt-1 text-xs text-muted" data-testid="addon-note">
      Includes{" "}
      {paidAddons
        .map((p) => `${p.option.label} (+${formatMoney(p.option.price_minor, currency, locale)})`)
        .join(", ")}
    </p>
  ) : null;
  const priceWithNote = (b: InfoBlock) => (
    <div className="flex flex-col gap-2">
      {text(b, "note") ? (
        <div className="flex flex-wrap items-center gap-3">
          {priceBlock}
          <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-bg px-3 py-1 text-xs">
            <span aria-hidden className="tracking-tight">
              ★★★★★
            </span>
            {text(b, "note")}
          </span>
        </div>
      ) : (
        priceBlock
      )}
      {addonNote}
    </div>
  );
  const addonPrice = (minor: number, kind: "fixed" | "product") =>
    minor === 0
      ? kind === "fixed"
        ? "Included"
        : "Free"
      : `+${formatMoney(minor, currency, locale)}`;
  const addonsBlock = (b: InfoBlock) => {
    if (!addonGroups.length) return null;
    const showPrices = b.settings.show_prices !== false;
    return (
      <div className="flex flex-col gap-6">
        {addonGroups.map((g) => {
          const picked = pickedAddons.find((p) => p.group.id === g.id)?.option.id;
          return (
            <fieldset key={g.id} data-testid="addon-group">
              <legend className="mb-3 text-sm font-medium">{g.heading || g.name}</legend>
              <div
                className={
                  g.style === "list" ? "flex flex-col gap-2" : "grid grid-cols-2 gap-3 pt-2"
                }
              >
                {g.options.map((o) => {
                  const checked = picked === o.id;
                  const input = (
                    <input
                      type="radio"
                      name={`addon-${g.id}`}
                      value={o.id}
                      checked={checked}
                      disabled={!o.available}
                      onChange={() => setAddonPicks((c) => ({ ...c, [g.id]: o.id }))}
                      className="sr-only"
                    />
                  );
                  const ring = `has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${checked ? "border-ink bg-bg ring-1 ring-ink" : "border-line bg-surface text-muted hover:border-ink"} ${o.available ? "cursor-pointer" : "cursor-not-allowed opacity-50"}`;
                  const priceText = !o.available
                    ? "Sold out"
                    : showPrices
                      ? addonPrice(o.price_minor, o.kind)
                      : "";
                  if (g.style === "list")
                    return (
                      <label
                        key={o.id}
                        className={`flex items-center gap-3 rounded-[var(--sf-box-radius)] border px-4 py-3 text-sm transition-colors ${ring}`}
                      >
                        {input}
                        <span
                          aria-hidden
                          className={`h-4 w-4 shrink-0 rounded-full border ${checked ? "border-[5px] border-ink" : "border-line"}`}
                        />
                        {o.image && (
                          <img
                            src={o.image.url}
                            alt=""
                            className="h-10 w-10 shrink-0 rounded object-cover"
                          />
                        )}
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className={checked ? "text-ink" : ""}>
                            {o.label}
                            {o.tag && (
                              <span className="ml-2 rounded-full bg-ink px-2 py-0.5 text-[0.7rem] text-bg">
                                {o.tag}
                              </span>
                            )}
                          </span>
                          {o.description && (
                            <span className="text-xs text-muted">{o.description}</span>
                          )}
                        </span>
                        {priceText && (
                          <span className="whitespace-nowrap text-sm text-ink">{priceText}</span>
                        )}
                      </label>
                    );
                  return (
                    <label
                      key={o.id}
                      className={`relative flex flex-col items-center justify-center gap-1 rounded-[var(--sf-box-radius)] border px-3 py-4 text-center text-sm transition-colors ${ring}`}
                    >
                      {input}
                      {o.tag && (
                        <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-2.5 py-0.5 text-[0.7rem] text-bg">
                          {o.tag}
                        </span>
                      )}
                      {o.image && (
                        <img
                          src={o.image.url}
                          alt=""
                          className="mb-1 h-12 w-12 rounded object-cover"
                        />
                      )}
                      <span className={checked ? "text-ink" : ""}>{o.label}</span>
                      {o.description && <span className="text-xs text-muted">{o.description}</span>}
                      {priceText && (
                        <span className="text-xs font-medium text-ink">{priceText}</span>
                      )}
                    </label>
                  );
                })}
              </div>
            </fieldset>
          );
        })}
      </div>
    );
  };
  const picker = (b: InfoBlock) =>
    hasOptions &&
    options.map((opt) =>
      dropdown(b) ? (
        <div key={opt.name}>
          <label htmlFor={`${qtyId}-${opt.name}`} className="mb-2 block text-sm">
            {opt.name}
          </label>
          <select
            id={`${qtyId}-${opt.name}`}
            className="sf-select w-full"
            value={selection[opt.name] ?? ""}
            onChange={(e) => pick(opt.name, e.target.value)}
          >
            {opt.values.map((value) => {
              const state = valueState(variants, selection, opt.name, value);
              return (
                <option key={value} value={value}>
                  {value}
                  {state === "sold_out"
                    ? " — sold out"
                    : state === "unavailable"
                      ? " — unavailable"
                      : ""}
                </option>
              );
            })}
          </select>
        </div>
      ) : (
        <fieldset key={opt.name}>
          <div className="mb-2 flex items-center justify-between gap-3">
            <legend className="text-sm">
              {opt.name}: <span className="font-semibold">{selection[opt.name]}</span>
            </legend>
            {opt === options[0] && text(b, "size_guide_label") && text(b, "size_guide_link") && (
              <Link
                href={text(b, "size_guide_link")}
                className="text-xs uppercase tracking-wider underline-offset-4 hover:underline"
              >
                {text(b, "size_guide_label")}
              </Link>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {opt.values.map((value) => {
              const state = valueState(variants, selection, opt.name, value);
              const checked = selection[opt.name] === value;
              return (
                <label
                  key={value}
                  className={`relative inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-[var(--sf-radius)] border px-4 text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${checked ? "border-ink bg-ink text-bg" : "border-line hover:border-ink"} ${state !== "available" && !checked ? "text-muted line-through decoration-1" : ""}`}
                >
                  <input
                    type="radio"
                    name={`option-${opt.name}`}
                    value={value}
                    checked={checked}
                    onChange={() => pick(opt.name, value)}
                    className="sr-only"
                  />
                  {value}
                  {state === "sold_out" && <span className="sr-only"> (sold out)</span>}
                  {state === "unavailable" && (
                    <span className="sr-only"> (unavailable with current selection)</span>
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>
      ),
    );

  const renderBlock = (b: InfoBlock) => {
    switch (b.type) {
      case "vendor":
        return product.vendor ? (
          <p className="text-xs uppercase tracking-wider text-muted">{product.vendor}</p>
        ) : null;
      case "badge":
        return text(b, "text") ? (
          <span
            className={`inline-block rounded-full px-3 py-1 text-xs ${b.settings.style === "solid" ? "bg-ink text-bg" : "bg-sale/10 text-sale"}`}
          >
            {text(b, "text")}
          </span>
        ) : null;
      case "title": {
        const [name, code] =
          b.settings.split_code === true ? splitCode(product.title) : [product.title, ""];
        return b.settings.style === "spaced" ? (
          <h1 className="font-body text-base font-medium uppercase tracking-[0.25em] md:text-lg">
            {name}
            {code && (
              <span className="ml-3 align-middle text-xs normal-case tracking-normal text-muted">
                {code}
              </span>
            )}
          </h1>
        ) : (
          <h1 className="text-3xl md:text-4xl">
            {name}
            {code && <span className="ml-3 align-middle text-base text-muted">{code}</span>}
          </h1>
        );
      }
      case "price":
        return priceWithNote(b);
      case "steps": {
        const steps = ["step_1", "step_2", "step_3", "step_4"]
          .map((k) => text(b, k))
          .filter(Boolean);
        return (
          <div className="rounded-[var(--sf-box-radius)] bg-surface p-4">
            {text(b, "heading") && <p className="mb-4 text-sm font-medium">{text(b, "heading")}</p>}
            <ol
              className="relative grid text-center text-xs text-muted"
              style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
            >
              <span
                aria-hidden
                className="absolute left-[12.5%] right-[12.5%] top-[5px] h-px bg-line"
              />
              {steps.map((st, i) => (
                <li key={i} className="relative flex flex-col items-center gap-2 px-1">
                  <span
                    aria-hidden
                    className={`h-[11px] w-[11px] rounded-full border border-sale ${i === 0 ? "bg-sale" : "bg-surface"}`}
                  />
                  <span className={i === 0 ? "text-ink" : ""}>{st}</span>
                </li>
              ))}
            </ol>
          </div>
        );
      }
      case "addons":
        return addonsBlock(b);
      case "choice": {
        const opts = choiceOptions(b);
        if (!opts.length) return null;
        const picked = choices[b.id] ?? opts[0]!.title;
        return (
          <fieldset>
            {text(b, "heading") && (
              <legend className="mb-3 text-sm font-medium">{text(b, "heading")}</legend>
            )}
            <div className="grid grid-cols-2 gap-3 pt-2">
              {opts.map((o) => {
                const checked = picked === o.title;
                return (
                  <label
                    key={o.title}
                    className={`relative flex cursor-pointer flex-col items-center justify-center gap-1 rounded-[var(--sf-box-radius)] border px-3 py-4 text-center text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${checked ? "border-ink bg-bg ring-1 ring-ink" : "border-line bg-surface text-muted hover:border-ink"}`}
                  >
                    <input
                      type="radio"
                      name={`choice-${b.id}`}
                      value={o.title}
                      checked={checked}
                      onChange={() => setChoices((c) => ({ ...c, [b.id]: o.title }))}
                      className="sr-only"
                    />
                    {o.tag && (
                      <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full bg-ink px-2.5 py-0.5 text-[0.7rem] text-bg">
                        {o.tag}
                      </span>
                    )}
                    <span className={checked ? "text-ink" : ""}>{o.title}</span>
                    {o.text && <span className="text-xs text-muted">{o.text}</span>}
                  </label>
                );
              })}
            </div>
          </fieldset>
        );
      }
      case "contact":
        return text(b, "label") && text(b, "link") ? (
          <p className="text-center text-sm">
            <Link
              href={text(b, "link")}
              className="inline-flex items-center gap-2 underline underline-offset-4"
            >
              <Icon name={text(b, "icon") || "chat"} className="h-4 w-4" />
              {text(b, "label")}
            </Link>
          </p>
        ) : null;
      case "complementary": {
        const list = related[b.id] ?? [];
        if (!list.length) return null;
        return (
          <div className="flex flex-col gap-3">
            {text(b, "heading") && <p className="text-sm font-medium">{text(b, "heading")}</p>}
            <ul className="flex snap-x gap-3 overflow-x-auto pb-1">
              {list.map((p) => (
                <CompleteLook key={p.id} product={p} locale={locale} canBuy={canBuy} />
              ))}
            </ul>
          </div>
        );
      }
      case "variant_picker":
        return hasOptions ? <div className="flex flex-col gap-5">{picker(b)}</div> : null;
      case "buy_buttons": {
        const showQty = b.settings.show_quantity !== false;
        const disabled =
          !canBuy ||
          !inMarket ||
          !available ||
          !variant ||
          price === null ||
          pending ||
          addonBlocked;
        return (
          <div className="flex flex-col gap-4">
            {b.settings.show_stock !== false && (
              <p className="flex items-center gap-2 text-sm" aria-live="polite">
                <span
                  aria-hidden
                  className={`inline-block h-2.5 w-2.5 rounded-full ${available ? "bg-emerald-600" : "bg-muted"}`}
                />
                {available ? "In stock" : "Sold out"}
              </p>
            )}

            <div className="flex flex-wrap items-end gap-3">
              {showQty && (
                <div>
                  <label htmlFor={qtyId} className="mb-2 block text-sm">
                    Quantity
                  </label>
                  <div className="flex h-12 items-center rounded-[var(--sf-radius)] border border-line">
                    <button
                      type="button"
                      className="h-full w-11 text-lg disabled:opacity-40"
                      onClick={() => setQty((q) => Math.max(1, q - 1))}
                      disabled={qty <= 1}
                      aria-label="Decrease quantity"
                    >
                      −
                    </button>
                    <input
                      id={qtyId}
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={99}
                      value={qty}
                      onChange={(e) =>
                        setQty(Math.min(99, Math.max(1, Number.parseInt(e.target.value, 10) || 1)))
                      }
                      className="h-full w-12 border-x border-line bg-transparent text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    <button
                      type="button"
                      className="h-full w-11 text-lg disabled:opacity-40"
                      onClick={() => setQty((q) => Math.min(99, q + 1))}
                      disabled={qty >= 99}
                      aria-label="Increase quantity"
                    >
                      +
                    </button>
                  </div>
                </div>
              )}
              <button
                type="button"
                className="sf-button min-w-56 flex-1"
                disabled={disabled}
                aria-busy={pending}
                onClick={() => {
                  if (!variant) return;
                  setAdded(null);
                  startTransition(async () => {
                    const r = await addToCart(variant.id, qty, properties, addonIds);
                    setAdded({ ok: r.ok, message: r.message });
                    if (r.ok) router.refresh(); // header count
                  });
                }}
              >
                {!inMarket
                  ? "Not available in your region"
                  : !available
                    ? "Sold out"
                    : pending
                      ? "Adding…"
                      : "Add to cart"}
              </button>
              {b.settings.show_buy_now === true && inMarket && available && (
                <button
                  type="button"
                  className="sf-button w-full"
                  data-variant="outline"
                  disabled={disabled}
                  onClick={() => {
                    if (!variant) return;
                    setAdded(null);
                    startTransition(async () => {
                      const r = await addToCart(variant.id, qty, properties, addonIds);
                      if (r.ok) router.push("/checkout");
                      else setAdded({ ok: false, message: r.message });
                    });
                  }}
                >
                  Buy it now
                </button>
              )}
            </div>
            {!inMarket && (
              <p role="note" className="-mt-2 text-sm text-muted" data-testid="not-in-market">
                This product isn&apos;t sold in your country. Change your country at the bottom of
                the page if you&apos;re shopping for somewhere else.
              </p>
            )}
            <div aria-live="polite" className="-mt-2 min-h-6 text-sm empty:-mt-4 empty:min-h-0">
              {added && (
                <p className={added.ok ? "flex flex-wrap items-center gap-x-3" : "text-sale"}>
                  <span>{added.message}</span>
                  {added.ok && (
                    <Link href="/cart" className="sf-link font-medium">
                      View cart and check out
                    </Link>
                  )}
                </p>
              )}
            </div>
          </div>
        );
      }
      case "description":
        if (product.description_html && b.settings.collapsible === true)
          return (
            <Collapsible
              heading={text(b, "heading") || "Description"}
              html={product.description_html}
            />
          );
        return product.description_html ? (
          <div
            className="sf-prose border-t border-line pt-6"
            // Sanitized by the API against an allow-list when saved.
            dangerouslySetInnerHTML={{ __html: product.description_html }}
          />
        ) : null;
      case "text":
        return text(b, "text") ? (
          <div className="sf-prose" dangerouslySetInnerHTML={{ __html: text(b, "text") }} />
        ) : null;
      case "collapsible":
        return (
          <Collapsible
            heading={text(b, "heading")}
            icon={text(b, "icon")}
            html={text(b, "content")}
          />
        );
      case "icon_text":
        return (
          <p className="flex items-center gap-2 text-sm">
            <Icon name={text(b, "icon")} className="h-5 w-5 text-accent" />
            {text(b, "text")}
          </p>
        );
      case "share":
        return <ShareLinks title={product.title} />;
      default:
        return null;
    }
  };

  // Add-ons show on every theme: a theme without the block gets them above its buy buttons.
  const shown =
    addonGroups.length && !blocks.some((b) => b.type === "addons")
      ? (() => {
          const auto: InfoBlock = { id: "addons-auto", type: "addons", settings: {} };
          const at = blocks.findIndex((b) => b.type === "buy_buttons");
          return at < 0 ? [...blocks, auto] : [...blocks.slice(0, at), auto, ...blocks.slice(at)];
        })()
      : blocks;

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-16">
      <div className={galleryRight ? "lg:order-2" : undefined}>
        <Gallery
          images={product.images}
          active={Math.min(imageIndex, Math.max(product.images.length - 1, 0))}
          onSelect={setImageIndex}
          title={product.title}
        />
      </div>

      <div
        className={`flex flex-col gap-6 ${stickyInfo ? "lg:sticky lg:top-28 lg:self-start" : ""}`}
      >
        {shown.map((b, i) => {
          const el = renderBlock(b);
          // Collapsible tabs next to each other form one list (no gap, shared rules).
          const prev = shown[i - 1];
          const joined = prev && isTab(prev) && isTab(b);
          return el ? (
            <div
              key={b.id}
              data-cf-block={b.id}
              className={joined ? "-mt-6 [&_details]:border-t-0" : undefined}
            >
              {el}
            </div>
          ) : null;
        })}
        {!blocks.some((b) => b.type === "title") && <h1 className="sr-only">{product.title}</h1>}
      </div>
    </div>
  );
}

/** A Choice block's options (empty titles are left out). */
function choiceOptions(b: InfoBlock) {
  const t = (k: string) =>
    typeof b.settings[k] === "string" ? (b.settings[k] as string).trim() : "";
  return [1, 2, 3].flatMap((n) =>
    t(`option_${n}`)
      ? [{ title: t(`option_${n}`), text: t(`option_${n}_text`), tag: t(`option_${n}_tag`) }]
      : [],
  );
}

const isTab = (b: InfoBlock) =>
  b.type === "collapsible" || (b.type === "description" && b.settings.collapsible === true);

/** "C 3007 Black Dantel Abaya" → ["Black Dantel Abaya", "C 3007"]. */
export function splitCode(title: string): [string, string] {
  const m = /^([A-Z]{1,4}(?: [A-Z]{2,4})? \d[\w/-]*)\s+(\S.*)$/.exec(title);
  return m ? [m[2]!, m[1]!] : [title, ""];
}

function Collapsible({ heading, icon, html }: { heading: string; icon?: string; html: string }) {
  return (
    <details className="group border-y border-line">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 py-4 font-medium [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          {icon && icon !== "none" && <Icon name={icon} className="h-5 w-5" />}
          {heading}
        </span>
        <span
          aria-hidden
          className="text-xl leading-none transition-transform group-open:rotate-45"
        >
          +
        </span>
      </summary>
      <div
        className="sf-prose pb-4 text-muted"
        // Sanitized by the API against an allow-list when saved.
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </details>
  );
}

/** A small card with "Quick add" (one variant) or a link to choose options. */
function CompleteLook({
  product,
  locale,
  canBuy,
}: {
  product: StorefrontProduct;
  locale?: string;
  canBuy: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState("");
  const img = product.images[0];
  const buyable = product.variants.filter((v) => v.available);
  const single = product.variants.length === 1 ? buyable[0] : undefined;
  const price = product.price_min_minor;
  return (
    <li className="flex w-[85%] shrink-0 snap-start items-center gap-3 rounded-[var(--sf-box-radius)] bg-surface p-3 only:w-full">
      <div className="h-20 w-16 shrink-0 overflow-hidden bg-bg">
        {img && (
          <img
            src={img.thumb_url ?? img.url}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover"
          />
        )}
      </div>
      <div className="min-w-0 flex-1 text-sm">
        <p className="line-clamp-2 font-medium leading-snug">
          <Link href={`/products/${product.handle}`} className="hover:underline">
            {product.title}
          </Link>
        </p>
        {price !== null && (
          <p className="mt-1 text-xs text-muted">{formatMoney(price, product.currency, locale)}</p>
        )}
        <div className="mt-2">
          {!product.available ? (
            <span className="text-xs text-muted">Sold out</span>
          ) : single ? (
            <button
              type="button"
              className="sf-button min-h-0 px-4 py-1.5 text-xs"
              data-variant="outline"
              disabled={!canBuy || pending}
              onClick={() =>
                start(async () => {
                  const r = await addToCart(single.id, 1);
                  setMsg(r.message);
                  if (r.ok) router.refresh();
                })
              }
            >
              {pending ? "Adding…" : "Quick add"}
            </button>
          ) : (
            <Link
              href={`/products/${product.handle}`}
              className="sf-button min-h-0 px-4 py-1.5 text-xs"
              data-variant="outline"
            >
              Choose options
            </Link>
          )}
          {msg && (
            <span className="ml-2 text-xs" aria-live="polite">
              {msg}
            </span>
          )}
        </div>
      </div>
    </li>
  );
}

export interface ViewedProduct {
  handle: string;
  title: string;
  image: string | null;
  price: string | null;
  available: boolean;
}
export const VIEWED_KEY = "sf-recently-viewed";

/** Keeps the last 12 products this shopper opened, newest first (this device only). */
function rememberViewed(p: StorefrontProduct, locale?: string) {
  try {
    const item: ViewedProduct = {
      handle: p.handle,
      title: p.title,
      image: p.images[0]?.medium_url ?? p.images[0]?.url ?? null,
      price: p.price_min_minor === null ? null : formatMoney(p.price_min_minor, p.currency, locale),
      available: p.available,
    };
    const list = JSON.parse(localStorage.getItem(VIEWED_KEY) ?? "[]") as ViewedProduct[];
    const next = [item, ...list.filter((x) => x.handle !== p.handle)].slice(0, 12);
    localStorage.setItem(VIEWED_KEY, JSON.stringify(next));
  } catch {
    // Private mode or storage blocked: nothing to remember.
  }
}

function ShareLinks({ title }: { title: string }) {
  const [url, setUrl] = useState("");
  useEffect(() => setUrl(window.location.href.split("?")[0]!), []);
  if (!url) return null;
  const u = encodeURIComponent(url);
  const t = encodeURIComponent(title);
  return (
    <p className="flex flex-wrap items-center gap-4 text-sm">
      <span className="text-muted">Share:</span>
      <a
        className="sf-link"
        href={`https://wa.me/?text=${t}%20${u}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        WhatsApp
      </a>
      <a
        className="sf-link"
        href={`https://www.facebook.com/sharer/sharer.php?u=${u}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        Facebook
      </a>
      <a
        className="sf-link"
        href={`https://x.com/intent/post?url=${u}&text=${t}`}
        target="_blank"
        rel="noopener noreferrer"
      >
        X
      </a>
    </p>
  );
}
