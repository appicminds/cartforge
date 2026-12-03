"use client";

import type { StorefrontProduct, StorefrontProductExtras } from "@cartforge/types";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, useTransition, type ReactNode } from "react";
import { addToCart, buyNow } from "@/app/actions/cart";
import { formatMoney } from "@/lib/money";
import { choose, initialVariant, selectionOf, valueState } from "@/lib/variants";
import {
  BundleOffer,
  DeliveryEstimate,
  Highlights,
  Savings,
  SizeGuide,
  SocialProof,
  Tab,
  TrustBadges,
  WhatsAppHelp,
} from "./product/blocks";
import { Gallery } from "./product/gallery";
import { Icon } from "./theme/icons";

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

export interface SizeGuidePage {
  title: string;
  html: string;
}

export function ProductView({
  product,
  locale,
  canBuy = true,
  blocks = DEFAULT_BLOCKS,
  galleryRight = false,
  stickyInfo = true,
  imageBadges = false,
  extras = null,
  cartSubtotal = null,
  sizeGuide = null,
}: {
  product: StorefrontProduct;
  locale?: string;
  /** False for previews of products customers can't buy yet. */
  canBuy?: boolean;
  /** The theme's "Product information" blocks, in order. */
  blocks?: InfoBlock[];
  galleryRight?: boolean;
  stickyInfo?: boolean;
  /** Product badge and sale discount on the main image. */
  imageBadges?: boolean;
  /** Order count, delivery estimate and bundle offer (store currency). */
  extras?: StorefrontProductExtras | null;
  /** The shopper's cart subtotal (store currency), for the free-delivery bar. */
  cartSubtotal?: number | null;
  /** The variant picker's size guide page, when one is set and exists. */
  sizeGuide?: SizeGuidePage | null;
}) {
  const { variants, options, currency } = product;
  /** Markets: the merchant doesn't sell this product in the shopper's country. */
  const inMarket = product.market_available !== false;
  /** Extras are in the store currency: money parts only make sense in that currency. */
  const sameCurrency = !!extras && extras.currency === currency;
  const [variantId, setVariantId] = useState(() => initialVariant(variants)?.id);
  const [imageIndex, setImageIndex] = useState(() => initialVariant(variants)?.image_index ?? 0);
  const [qty, setQty] = useState(1);
  const qtyId = useId();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [buying, startBuying] = useTransition();
  const [added, setAdded] = useState<{ ok: boolean; message: string } | null>(null);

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

  const pick = (option: string, value: string) => {
    const next = choose(variants, selection, option, value);
    if (!next) return;
    setVariantId(next.id);
    if (next.image_index !== null) setImageIndex(next.image_index);
    const url = new URL(window.location.href);
    url.searchParams.set("variant", next.id);
    window.history.replaceState(null, "", url);
  };

  const price = variant?.price_minor ?? null;
  const compare = variant?.compare_at_minor ?? null;
  const onSale = price !== null && compare !== null && compare > price;
  const available = variant?.available ?? false;
  const canAdd = canBuy && inMarket && available && !!variant && price !== null;

  const text = (b: InfoBlock, k: string) =>
    typeof b.settings[k] === "string" ? (b.settings[k] as string) : "";
  const on = (b: InfoBlock | undefined, k: string) => b?.settings[k] === true;
  const pickerBlock = blocks.find((b) => b.type === "variant_picker");
  /** "Only N left" / sold-out sizes under the picker instead of "In stock" by the button. */
  const stockInPicker = hasOptions && on(pickerBlock, "show_stock");
  const sizeOption = options.find((o) => /size/i.test(o.name)) ?? options.at(-1);

  const stockLine = (detailed: boolean) => {
    if (!variant) return null;
    const low = variant.low_stock;
    // Other sold-out sizes only matter while the chosen one can be bought.
    const soldOut =
      detailed && available && sizeOption
        ? sizeOption.values.filter(
            (v) => valueState(variants, selection, sizeOption.name, v) === "sold_out",
          )
        : [];
    const which =
      sizeOption && hasOptions
        ? ` in ${sizeOption.name.toLowerCase()} ${selection[sizeOption.name]}`
        : "";
    return (
      <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]" aria-live="polite">
        {!available ? (
          <span className="flex items-center gap-2">
            <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full bg-muted" />
            Sold out
          </span>
        ) : detailed && low !== null ? (
          <span className="flex items-center gap-2 font-medium text-sale">
            <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full bg-sale" />
            Only {low} left{which}
          </span>
        ) : (
          <span className="flex items-center gap-2">
            <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-600" />
            In stock
          </span>
        )}
        {soldOut.length > 0 && <span className="text-muted">{soldOut.join(", ")} sold out</span>}
      </p>
    );
  };

  const priceBlock = (b: InfoBlock) => (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1" aria-live="polite">
      {price === null ? (
        <span className="text-xl text-muted">Price on request</span>
      ) : onSale && on(b, "show_savings") ? (
        <>
          <span className="sr-only">Sale price</span>
          <span className="text-[30px] font-semibold leading-tight">
            {formatMoney(price, currency, locale)}
          </span>
          <span className="sr-only">Regular price</span>
          <s className="text-[17px] text-muted">{formatMoney(compare!, currency, locale)}</s>
          <Savings price={price} compare={compare!} currency={currency} locale={locale} />
        </>
      ) : onSale ? (
        <>
          <span className="sr-only">Sale price</span>
          <span className="text-xl font-semibold text-sale">
            {formatMoney(price, currency, locale)}
          </span>
          <span className="sr-only">Regular price</span>
          <s className="text-base text-muted">{formatMoney(compare!, currency, locale)}</s>
          <span className="rounded-full bg-sale px-2.5 py-0.5 text-xs font-medium text-white">
            Sale
          </span>
        </>
      ) : (
        <span className="text-xl">{formatMoney(price, currency, locale)}</span>
      )}
    </div>
  );

  const picker = (b: InfoBlock) =>
    hasOptions &&
    options.map((opt) => {
      const isSize = opt === sizeOption && /size/i.test(opt.name);
      const swatches = b.settings.swatches !== false ? opt.swatches : undefined;
      if (b.settings.style === "dropdown")
        return (
          <div key={opt.name}>
            <div className="mb-2 flex items-center justify-between gap-3">
              <label htmlFor={`${qtyId}-${opt.name}`} className="block text-sm">
                {opt.name}
              </label>
              {isSize && sizeGuide && <SizeGuide title={sizeGuide.title} html={sizeGuide.html} />}
            </div>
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
            {isSize && product.fit_note && (
              <p className="mt-2 text-sm text-muted">{product.fit_note}</p>
            )}
          </div>
        );
      return (
        <fieldset key={opt.name}>
          <div className="mb-2.5 flex items-baseline justify-between gap-3">
            <legend className="text-sm">
              <span className="font-semibold">{opt.name}:</span> {selection[opt.name]}
              {isSize && product.fit_note && (
                <span className="text-muted"> · {product.fit_note}</span>
              )}
            </legend>
            {isSize && sizeGuide && <SizeGuide title={sizeGuide.title} html={sizeGuide.html} />}
          </div>
          <div className={`flex flex-wrap ${swatches ? "gap-3" : "gap-2"}`}>
            {opt.values.map((value) => {
              const state = valueState(variants, selection, opt.name, value);
              const checked = selection[opt.name] === value;
              const hex = swatches?.[value];
              const radio = (
                <input
                  type="radio"
                  name={`option-${opt.name}`}
                  value={value}
                  checked={checked}
                  onChange={() => pick(opt.name, value)}
                  className="sr-only"
                />
              );
              const sr = (
                <>
                  {state === "sold_out" && <span className="sr-only"> (sold out)</span>}
                  {state === "unavailable" && (
                    <span className="sr-only"> (unavailable with current selection)</span>
                  )}
                </>
              );
              if (swatches)
                return (
                  <label
                    key={value}
                    title={value}
                    className={`relative inline-flex size-11 cursor-pointer items-center justify-center rounded-full bg-bg p-[3px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${checked ? "border-2 border-ink" : "border border-line hover:border-ink"} ${state !== "available" && !checked ? "opacity-40" : ""}`}
                  >
                    {radio}
                    <span
                      aria-hidden
                      className="block size-full rounded-full border border-black/10"
                      style={{ background: hex ?? "transparent" }}
                    />
                    {!hex && <span className="absolute text-[10px]">{value.slice(0, 2)}</span>}
                    <span className="sr-only">{value}</span>
                    {sr}
                  </label>
                );
              return (
                <label
                  key={value}
                  className={`relative inline-flex h-11 min-w-14 cursor-pointer items-center justify-center rounded-[6px] border px-4 text-sm font-medium transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${checked ? "border-ink bg-ink text-bg" : state !== "available" ? "border-dashed border-line bg-surface text-muted" : "border-line hover:border-ink"}`}
                >
                  {radio}
                  {value}
                  {sr}
                </label>
              );
            })}
          </div>
        </fieldset>
      );
    });

  const addTo = () => {
    if (!variant) return;
    setAdded(null);
    startTransition(async () => {
      const r = await addToCart(variant.id, qty);
      setAdded({ ok: r.ok, message: r.message });
      if (r.ok) router.refresh(); // header count, delivery bar
    });
  };

  const buyNowButton = (b: InfoBlock) => {
    if (!on(b, "buy_now")) return null;
    const sale = b.settings.buy_now_color === "sale";
    const note = text(b, "buy_now_note");
    return (
      <button
        type="button"
        className={`flex min-h-14 w-full flex-col items-center justify-center rounded-[8px] px-4 py-2 font-semibold disabled:opacity-50 ${sale ? "bg-sale text-white" : "bg-accent text-on-accent"}`}
        disabled={!canAdd || buying || pending}
        aria-busy={buying}
        onClick={() => {
          if (!variant) return;
          setAdded(null);
          startBuying(async () => {
            const r = await buyNow(variant.id, qty, on(b, "buy_now_cod") ? "cod" : null);
            // Only returns when the item couldn't be added (success redirects to checkout).
            if (r && !r.ok) setAdded({ ok: false, message: r.message });
          });
        }}
      >
        <span className="text-base">
          {buying ? "Going to checkout…" : text(b, "buy_now_label") || "Buy it now"}
        </span>
        {price !== null && !buying && (
          <span className="text-xs font-normal opacity-85">
            {formatMoney(price * qty, currency, locale)}
            {note ? ` · ${note}` : ""}
          </span>
        )}
      </button>
    );
  };

  const tabTypes = new Set(["care", "collapsible"]);
  const isTab = (b: InfoBlock) =>
    tabTypes.has(b.type) || (b.type === "description" && on(b, "accordion"));

  const renderBlock = (b: InfoBlock, firstTab: boolean) => {
    switch (b.type) {
      case "vendor":
        return product.vendor ? (
          <p className="text-xs uppercase tracking-wider text-muted">{product.vendor}</p>
        ) : null;
      case "title":
        return <h1 className="text-3xl leading-tight md:text-[32px]">{product.title}</h1>;
      case "highlights":
        return <Highlights items={product.highlights ?? []} />;
      case "price":
        return priceBlock(b);
      case "social_proof":
        return (
          <SocialProof
            count={extras?.order_count ?? null}
            min={typeof b.settings.min_orders === "number" ? b.settings.min_orders : 25}
            noun={text(b, "noun")}
          />
        );
      case "variant_picker":
        return hasOptions ? (
          <div className="flex flex-col gap-5">
            {picker(b)}
            {stockInPicker && stockLine(true)}
          </div>
        ) : null;
      case "bundle_offer":
        return extras?.bundle && (sameCurrency || extras.bundle.value_type === "percent") ? (
          <BundleOffer
            bundle={extras.bundle}
            currency={extras.currency}
            locale={locale}
            button={text(b, "button")}
            note={text(b, "note")}
            onAdd={() => setQty((q) => Math.max(q, extras.bundle!.min_quantity))}
          />
        ) : null;
      case "delivery_estimate":
        return extras?.delivery && sameCurrency ? (
          <DeliveryEstimate
            delivery={extras.delivery}
            currency={extras.currency}
            locale={locale}
            where={text(b, "where")}
            cartSubtotal={cartSubtotal}
            adding={(price ?? 0) * qty}
          />
        ) : null;
      case "buy_buttons":
        return (
          <div className="flex flex-col gap-2.5">
            {!stockInPicker && stockLine(false)}
            {buyNowButton(b)}
            <div className="flex flex-wrap items-stretch gap-2.5">
              <div className="flex h-[50px] items-center rounded-[8px] border border-line">
                <button
                  type="button"
                  className="h-full w-11 text-lg disabled:opacity-40"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  disabled={qty <= 1}
                  aria-label="Decrease quantity"
                >
                  −
                </button>
                <label htmlFor={qtyId} className="sr-only">
                  Quantity
                </label>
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
                  className="h-full w-10 bg-transparent text-center text-[15px] font-medium [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none"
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
              <button
                type="button"
                className="sf-button min-w-48 flex-1"
                data-variant={on(b, "buy_now") ? "outline" : undefined}
                disabled={!canAdd || pending}
                aria-busy={pending}
                onClick={addTo}
              >
                {!inMarket
                  ? "Not available in your region"
                  : !available
                    ? "Sold out"
                    : pending
                      ? "Adding…"
                      : "Add to cart"}
              </button>
            </div>
            {!inMarket && (
              <p role="note" className="text-sm text-muted" data-testid="not-in-market">
                This product isn&apos;t sold in your country. Change your country at the bottom of
                the page if you&apos;re shopping for somewhere else.
              </p>
            )}
            <div aria-live="polite" className="text-sm">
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
      case "whatsapp":
        return (
          <WhatsAppHelp number={text(b, "number")} text={text(b, "text")} title={product.title} />
        );
      case "trust_badges":
        return <TrustBadges settings={b.settings} />;
      case "description":
        if (!product.description_html) return null;
        return on(b, "accordion") ? (
          <Tab
            heading={text(b, "heading") || "Product details"}
            open={b.settings.open !== false}
            first={firstTab}
          >
            <div dangerouslySetInnerHTML={{ __html: product.description_html }} />
          </Tab>
        ) : (
          <div
            className="sf-prose border-t border-line pt-6"
            // Sanitized by the API against an allow-list when saved.
            dangerouslySetInnerHTML={{ __html: product.description_html }}
          />
        );
      case "care": {
        const html = product.care_html || text(b, "content");
        return html ? (
          <Tab heading={text(b, "heading") || "Fabric & care"} first={firstTab}>
            <div dangerouslySetInnerHTML={{ __html: html }} />
          </Tab>
        ) : null;
      }
      case "text":
        return text(b, "text") ? (
          <div className="sf-prose" dangerouslySetInnerHTML={{ __html: text(b, "text") }} />
        ) : null;
      case "collapsible":
        return (
          <Tab heading={text(b, "heading")} icon={text(b, "icon")} first={firstTab}>
            <div dangerouslySetInnerHTML={{ __html: text(b, "content") }} />
          </Tab>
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

  // Consecutive tabs sit flush (shared rules); everything else is spaced out.
  const rendered = blocks
    .map((b) => ({ b, tab: isTab(b) }))
    .reduce<{ tab: boolean; items: { b: InfoBlock; el: ReactNode }[] }[]>((groups, { b, tab }) => {
      const last = groups.at(-1);
      const el = renderBlock(b, !(last?.tab && last.items.length > 0));
      if (!el) return groups;
      if (tab && last?.tab) last.items.push({ b, el });
      else groups.push({ tab, items: [{ b, el }] });
      return groups;
    }, []);

  const pct = onSale && compare ? Math.round(((compare - price!) / compare) * 100) : null;

  return (
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1.14fr)_minmax(0,1fr)] lg:gap-12">
      <div className={galleryRight ? "lg:order-2" : undefined}>
        <Gallery
          images={product.images}
          active={Math.min(imageIndex, Math.max(product.images.length - 1, 0))}
          onSelect={setImageIndex}
          title={product.title}
          badge={imageBadges ? product.badge : null}
          discount={imageBadges ? pct : null}
          caption={product.model_note}
        />
      </div>

      <div
        className={`flex flex-col gap-[18px] ${stickyInfo ? "lg:sticky lg:top-28 lg:self-start" : ""}`}
      >
        {rendered.map((g) => (
          <div key={g.items[0]!.b.id} className="flex flex-col">
            {g.items.map(({ b, el }) => (
              <div key={b.id} data-cf-block={b.id}>
                {el}
              </div>
            ))}
          </div>
        ))}
        {!blocks.some((b) => b.type === "title") && <h1 className="sr-only">{product.title}</h1>}
      </div>
    </div>
  );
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
