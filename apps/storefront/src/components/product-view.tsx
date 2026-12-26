"use client";

import type {
  StorefrontProduct,
  StorefrontProductExtras,
  StorefrontReviewHighlight,
} from "@cartforge/types";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useMemo, useState, useTransition } from "react";
import { addToBag } from "@/lib/cart-client";
import { formatMoney } from "@/lib/money";
import {
  findVariant,
  fixedChoices,
  initialVariant,
  matching,
  pickValue,
  selectionOf,
  valueState,
  type Selection,
} from "@/lib/variants";
import {
  DeliveryBox,
  FeatureTiles,
  Highlights,
  OfferBox,
  StockNotice,
  WhatsAppLink,
  describeOffer,
  highlightTags,
  isColourOption,
  isSizeOption,
  swatchColour,
} from "./product-extras";
import { InfoDialog, SizeChart } from "./info-dialog";
import { Gallery, type GalleryOptions } from "./product-gallery";
import { Icon } from "./theme/icons";
import { Stars, formatRating, reviewCount } from "./reviews/stars";
import { ProductLabels } from "./product-labels";
import { WishlistHeart, useWishlist } from "./wishlist/wishlist";

export type { GalleryOptions };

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
  extras = null,
  cartSubtotal = 0,
  whatsapp = null,
  gallery,
  stickyBar = true,
  whatsappBanner = null,
  highlights = [],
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
  /** Delivery estimate and offers (loaded when the theme shows them). */
  extras?: StorefrontProductExtras | null;
  /** The shopper's cart subtotal, for "add Rs. 300 more for free delivery". */
  cartSubtotal?: number;
  /** Store WhatsApp number (digits) for the WhatsApp block. */
  whatsapp?: string | null;
  gallery?: GalleryOptions;
  /** A buy bar at the bottom of the screen once the buy buttons scroll out of view. */
  stickyBar?: boolean;
  /** Text of the WhatsApp help banner at the top (shown when the store has a number). */
  whatsappBanner?: string | null;
  /** Reviews app: quotes for the Review highlights block (loaded on the server). */
  highlights?: StorefrontReviewHighlight[];
}) {
  const { variants, options, currency } = product;
  /** Markets: the merchant doesn't sell this product in the shopper's country. */
  const inMarket = product.market_available !== false;
  const hasOptions = options.length > 0 && variants.length > 1;
  /**
   * The shopper's choices so far. Nothing is chosen at first (only options with one value):
   * the shopper picks each one, and "Add to cart" asks for any still missing.
   */
  const [selection, setSelection] = useState<Selection>(() =>
    hasOptions ? fixedChoices(options) : {},
  );
  const [imageIndex, setImageIndex] = useState(() => initialVariant(variants)?.image_index ?? 0);
  /** Set when "Add to cart" was pressed before every option was chosen. */
  const [missing, setMissing] = useState(false);
  const [qty, setQty] = useState(1);
  const qtyId = useId();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [added, setAdded] = useState<{ ok: boolean; message: string } | null>(null);
  const [subtotal, setSubtotal] = useState(cartSubtotal);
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

  /** The variant the shopper has chosen (every option picked); products without options: their one. */
  const picked = useMemo(
    () => (hasOptions ? findVariant(variants, selection) : variants[0]),
    [hasOptions, variants, selection],
  );
  /** Shown until then (price, stock): the first that can still be bought with the choices so far. */
  const variant = useMemo(() => {
    if (picked) return picked;
    const fits = matching(variants, selection);
    return initialVariant(fits.length ? fits : variants);
  }, [picked, variants, selection]);
  const unchosen = hasOptions ? options.filter((o) => !selection[o.name]) : [];
  /** "Please choose a size and colour first." */
  const chooseFirst = `Please choose a ${new Intl.ListFormat("en", { type: "conjunction" }).format(
    unchosen.map((o) => o.name.toLowerCase()),
  )} first.`;

  // Deep links: ?variant=<id> selects that variant after hydration.
  useEffect(() => {
    const wanted = new URLSearchParams(window.location.search).get("variant");
    const v = wanted ? variants.find((x) => x.id === wanted) : undefined;
    if (v) {
      setSelection(selectionOf(v));
      if (v.image_index !== null) setImageIndex(v.image_index);
    }
  }, [variants]);

  // "Recently viewed" (product recommendations): remembered on this device only.
  useEffect(() => {
    rememberViewed(product, locale);
  }, [product, locale]);

  const pick = (option: string, value: string) => {
    const next = pickValue(variants, selection, option, value);
    setSelection(next);
    setAdded(null);
    // The photo of the choice (a colour's), once a variant with these choices has one.
    const withImage = matching(variants, next).find((v) => v.image_index !== null);
    if (withImage) setImageIndex(withImage.image_index!);
    const full = findVariant(variants, next);
    const url = new URL(window.location.href);
    if (full) url.searchParams.set("variant", full.id);
    else url.searchParams.delete("variant");
    window.history.replaceState(null, "", url);
  };

  // The shown price includes the chosen add-ons (the server prices them the same way).
  const price = variant?.price_minor == null ? null : variant.price_minor + addonExtra;
  const compare = variant?.compare_at_minor == null ? null : variant.compare_at_minor + addonExtra;
  const onSale = price !== null && compare !== null && compare > price;
  const available = variant?.available ?? false;

  const cannotBuy =
    !canBuy || !inMarket || !available || !variant || price === null || addonBlocked;

  // Sticky buy bar: shown once the theme's buy buttons have scrolled up out of view.
  // A callback ref (state), so the check follows the element even if React replaces it.
  const [buyEl, setBuyEl] = useState<HTMLDivElement | null>(null);
  const [barOpen, setBarOpen] = useState(false);
  const hasBuyBlock = blocks.some((b) => b.type === "buy_buttons");
  // Wishlist app: themes without a stock block still get Notify me under the buy button.
  const wishlist = useWishlist();
  const lastOption = options[options.length - 1];
  const notifyFallback =
    wishlist &&
    canBuy &&
    inMarket &&
    variant &&
    !available &&
    !blocks.some((b) => b.type === "stock") ? (
      <StockNotice
        lowLeft={null}
        lowLabel=""
        soldOut={[
          {
            id: variant.id,
            label: (lastOption && selection[lastOption.name]) || product.title,
          },
        ]}
        notify
        productId={product.id}
      />
    ) : null;
  useEffect(() => {
    if (!stickyBar || !buyEl) return;
    // A scroll check rather than an IntersectionObserver: a fast fling or a jump can pass
    // the buttons without them ever being on screen, which an observer doesn't report.
    let frame = 0;
    const check = () => {
      frame = 0;
      setBarOpen(buyEl.getBoundingClientRect().bottom < 0);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(check);
    };
    check();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [stickyBar, buyEl]);

  const text = (b: InfoBlock, k: string) =>
    typeof b.settings[k] === "string" ? (b.settings[k] as string) : "";
  const dropdown = (b: InfoBlock) => b.settings.style === "dropdown";
  const percentOff = onSale ? Math.round(((compare! - price!) / compare!) * 100) : null;
  const savingsPrice = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2" aria-live="polite">
      {price === null ? (
        <span className="text-xl text-muted">Price on request</span>
      ) : (
        <>
          {onSale && <span className="sr-only">Sale price</span>}
          <span className="text-3xl font-semibold leading-tight">
            {formatMoney(price, currency, locale)}
          </span>
          {onSale && (
            <>
              <span className="sr-only">Regular price</span>
              <s className="text-[17px] text-muted">{formatMoney(compare!, currency, locale)}</s>
              <span className="rounded bg-emerald-50 px-2.5 py-0.5 text-[13px] font-semibold text-emerald-800">
                You save {formatMoney(compare! - price, currency, locale)} ({percentOff}%)
              </span>
            </>
          )}
        </>
      )}
    </div>
  );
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
          <span className="sf-sale-badge rounded-[min(var(--sf-radius),4px)] px-2 py-0.5 text-xs font-semibold uppercase tracking-[0.08em]">
            {percentOff ? `${percentOff}% off` : "Sale"}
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
      {b.settings.show_savings === true ? (
        savingsPrice
      ) : text(b, "note") ? (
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
      {b.settings.price_match === true && text(b, "price_match_label") && (
        <PriceMatch label={text(b, "price_match_label")} body={text(b, "price_match_text")} />
      )}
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
  /** The newer look (swatches, size note beside the name, dashed sold-out sizes). */
  const modernPicker = (b: InfoBlock) => b.settings.swatches === true;
  /** The size guide sits beside the Size option (else the first option). */
  const guideOption = options.find((o) => isSizeOption(o.name))?.name ?? options[0]?.name;
  /**
   * Colour options show swatches on every theme whenever the store knows their colours (picked
   * in the admin, or a standard colour name); the theme setting adds them for other names too.
   */
  const swatchesFor = (b: InfoBlock, opt: { name: string; swatches?: Record<string, string> }) =>
    Object.keys(opt.swatches ?? {}).length > 0 ||
    (isColourOption(opt.name) && b.settings.swatches === true);
  /** The colour picked in the admin, else one from the name, else a variant's photo. */
  const swatchFor = (option: string, value: string) => {
    const colour = options.find((o) => o.name === option)?.swatches?.[value] ?? swatchColour(value);
    if (colour) return { colour, image: null };
    const v = variants.find(
      (x) =>
        x.image_index !== null && x.options.some((o) => o.option === option && o.value === value),
    );
    const im = v ? product.images[v.image_index!] : undefined;
    return im ? { colour: "", image: im.thumb_url ?? im.url } : null;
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
            aria-invalid={missing && !selection[opt.name] ? true : undefined}
          >
            {!selection[opt.name] && (
              <option value="" disabled>
                Choose {opt.name.toLowerCase()}
              </option>
            )}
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
        <fieldset
          key={opt.name}
          id={`${qtyId}-pick-${opt.name}`}
          aria-invalid={missing && !selection[opt.name] ? true : undefined}
          className="scroll-mt-24"
        >
          <div className="mb-2.5 flex items-center justify-between gap-3">
            <legend className="text-sm">
              {modernPicker(b) ? (
                <>
                  <span className="font-semibold">{opt.name}:</span> {selection[opt.name]}
                  {isSizeOption(opt.name) && text(b, "size_note") && (
                    <span className="text-muted"> · {text(b, "size_note")}</span>
                  )}
                </>
              ) : (
                <>
                  {opt.name}: <span className="font-semibold">{selection[opt.name]}</span>
                </>
              )}
            </legend>
            {opt.name === guideOption &&
              text(b, "size_guide_label") &&
              b.settings.size_guide_popup === true &&
              (text(b, "size_guide_chart") || text(b, "size_guide_text")) && (
                <SizeGuide
                  label={text(b, "size_guide_label")}
                  heading={text(b, "size_guide_heading") || text(b, "size_guide_label")}
                  chart={text(b, "size_guide_chart")}
                  html={text(b, "size_guide_text")}
                />
              )}
            {opt.name === guideOption &&
              text(b, "size_guide_label") &&
              text(b, "size_guide_link") &&
              !(
                b.settings.size_guide_popup === true &&
                (text(b, "size_guide_chart") || text(b, "size_guide_text"))
              ) && (
                <Link
                  href={text(b, "size_guide_link")}
                  className={
                    modernPicker(b)
                      ? "shrink-0 text-sm font-medium underline underline-offset-4"
                      : "text-xs uppercase tracking-wider underline-offset-4 hover:underline"
                  }
                >
                  {text(b, "size_guide_label")}
                </Link>
              )}
          </div>
          <div className={`flex flex-wrap ${swatchesFor(b, opt) ? "gap-3" : "gap-2"}`}>
            {opt.values.map((value) => {
              const state = valueState(variants, selection, opt.name, value);
              const checked = selection[opt.name] === value;
              const input = (
                <input
                  type="radio"
                  name={`option-${opt.name}`}
                  value={value}
                  checked={checked}
                  onChange={() => pick(opt.name, value)}
                  className="sr-only"
                />
              );
              const srState = (
                <>
                  {state === "sold_out" && <span className="sr-only"> (sold out)</span>}
                  {state === "unavailable" && (
                    <span className="sr-only"> (unavailable with current selection)</span>
                  )}
                </>
              );
              const swatch = swatchesFor(b, opt) ? swatchFor(opt.name, value) : null;
              if (swatch)
                return (
                  <label
                    key={value}
                    title={value}
                    className={`relative inline-flex size-11 cursor-pointer items-center justify-center rounded-full bg-bg p-[3px] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${checked ? "border-2 border-ink" : "border border-line hover:border-ink"} ${state !== "available" ? "opacity-50" : ""}`}
                  >
                    {input}
                    <span
                      aria-hidden
                      className="block size-full rounded-full bg-cover bg-center ring-1 ring-inset ring-black/10"
                      style={
                        swatch.image
                          ? { backgroundImage: `url(${swatch.image})` }
                          : { background: swatch.colour }
                      }
                    />
                    <span className="sr-only">{value}</span>
                    {srState}
                  </label>
                );
              const modern = modernPicker(b);
              return (
                <label
                  key={value}
                  className={`relative inline-flex min-h-11 cursor-pointer items-center justify-center border text-sm transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent ${modern ? "min-w-14 rounded-[min(var(--sf-radius),6px)] px-3 font-medium" : "min-w-11 rounded-[var(--sf-radius)] px-4"} ${checked ? "border-ink bg-ink text-bg" : "border-line hover:border-ink"} ${state !== "available" && !checked ? (modern ? "border-dashed bg-surface text-muted" : "text-muted line-through decoration-1") : ""}`}
                >
                  {input}
                  {value}
                  {srState}
                </label>
              );
            })}
          </div>
          {missing && !selection[opt.name] && (
            <p className="mt-2 text-sm text-error">Please choose a {opt.name.toLowerCase()}.</p>
          )}
        </fieldset>
      ),
    );

  /** Adds the chosen item (with add-ons and choices); "Buy it now" then goes to checkout. */
  const add = (checkout: boolean, quantity = qty) => {
    if (!picked) {
      // Not every option chosen yet: say which, and bring the first one into view.
      setMissing(true);
      setAdded({ ok: false, message: chooseFirst });
      document
        .getElementById(`${qtyId}-pick-${unchosen[0]?.name ?? ""}`)
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setAdded(null);
    startTransition(async () => {
      const r = await addToBag(picked.id, quantity, properties, addonIds);
      if (r.ok && checkout) return router.push("/checkout");
      setAdded({ ok: r.ok, message: r.message });
      // The header badge updates itself (no page refresh: that re-rendered everything).
      if (r.ok && typeof r.subtotal_minor === "number")
        setSubtotal(r.subtotal_minor - (price ?? 0) * qty);
    });
  };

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
        const labels =
          b.settings.show_labels !== false ? (
            <ProductLabels labels={product.labels} size="md" className="mb-3" />
          ) : null;
        const heading =
          b.settings.style === "spaced" ? (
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
        return (
          <>
            {labels}
            <div className="flex items-start justify-between gap-3">
              {heading}
              <WishlistHeart
                productId={product.id}
                variantId={variant?.id}
                title={product.title}
                place="product"
              />
            </div>
          </>
        );
      }
      case "price":
        return priceWithNote(b);
      case "review_highlights": {
        // Reviews app: sentences the store picked from reviews.
        const n = Math.min(5, Math.max(1, Number(b.settings.count) || 2));
        const shown = highlights.slice(0, n);
        if (!shown.length) return null;
        return (
          <ul className="flex flex-col gap-3" aria-label="From our reviews">
            {shown.map((h) => (
              <li key={h.id} className="border-l-2 border-line pl-3">
                <figure>
                  <blockquote className="text-sm">“{h.text}”</blockquote>
                  <figcaption className="mt-1 flex items-center gap-2 text-xs text-muted">
                    <Stars rating={h.rating} label={`${h.rating} out of 5 stars`} />
                    {b.settings.show_name !== false && <span>{h.author_name}</span>}
                  </figcaption>
                </figure>
              </li>
            ))}
          </ul>
        );
      }
      case "rating": {
        // Reviews app (the block is only passed while it's installed).
        const r = product.rating;
        if (!r)
          return b.settings.show_empty === true ? (
            <p className="text-sm text-muted">No reviews yet</p>
          ) : null;
        return (
          <a href="#reviews" className="inline-flex items-center gap-2 text-sm hover:underline">
            <Stars rating={r.average} label="" />
            <span>
              <span className="sr-only">Rated </span>
              {formatRating(Math.round(r.average * 10) / 10)}
              <span className="sr-only"> out of 5</span>
              {b.settings.show_count !== false && (
                <span className="text-muted"> ({reviewCount(r.count)})</span>
              )}
            </span>
          </a>
        );
      }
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
        const buyNowFirst =
          b.settings.layout === "buy_now_first" && b.settings.show_buy_now === true;
        const buyNowLabel = text(b, "buy_now_label") || "Buy it now";
        const stepper = showQty && (
          <div>
            <label htmlFor={qtyId} className={buyNowFirst ? "sr-only" : "mb-2 block text-sm"}>
              Quantity
            </label>
            <div
              className={`flex items-center rounded-[var(--sf-radius)] border border-line ${buyNowFirst ? "h-[50px]" : "h-12"}`}
            >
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
                className={`h-full w-12 bg-transparent text-center [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none ${buyNowFirst ? "font-medium" : "border-x border-line"}`}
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
        );
        const addLabel = !inMarket
          ? "Not available in your region"
          : !available
            ? "Sold out"
            : pending
              ? "Adding…"
              : "Add to cart";
        const feedback = (
          <>
            {!inMarket && (
              <p role="note" className="-mt-2 text-sm text-muted" data-testid="not-in-market">
                This product isn&apos;t sold in your country. Change your country at the bottom of
                the page if you&apos;re shopping for somewhere else.
              </p>
            )}
            <div aria-live="polite" className="-mt-2 min-h-6 text-sm empty:-mt-4 empty:min-h-0">
              {added && (
                <p className={added.ok ? "flex flex-wrap items-center gap-x-3" : "text-error"}>
                  <span>{added.message}</span>
                  {added.ok && (
                    <Link href="/cart" className="sf-link font-medium">
                      View cart and check out
                    </Link>
                  )}
                </p>
              )}
            </div>
          </>
        );
        if (buyNowFirst)
          return (
            <div className="flex flex-col gap-2.5">
              {inMarket && available ? (
                <button
                  type="button"
                  className="sf-button w-full flex-col !gap-0.5 !py-2"
                  style={{ minHeight: "58px" }}
                  disabled={disabled}
                  onClick={() => add(true)}
                >
                  <span className="text-base">{pending ? "One moment…" : buyNowLabel}</span>
                  {price !== null && (
                    <span className="text-xs font-normal opacity-90">
                      {formatMoney(price * qty, currency, locale)}
                      {text(b, "buy_now_note") ? ` · ${text(b, "buy_now_note")}` : ""}
                    </span>
                  )}
                </button>
              ) : null}
              <div className="flex items-stretch gap-2.5">
                {stepper}
                <button
                  type="button"
                  className="sf-button flex-1 border-[1.5px] !border-ink !bg-transparent !text-ink"
                  disabled={disabled}
                  aria-busy={pending}
                  onClick={() => add(false)}
                >
                  {addLabel}
                </button>
              </div>
              <div className="mt-2 flex flex-col gap-4">
                {feedback}
                {notifyFallback}
              </div>
            </div>
          );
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
              {stepper}
              <button
                type="button"
                className="sf-button min-w-56 flex-1"
                disabled={disabled}
                aria-busy={pending}
                onClick={() => add(false)}
              >
                {addLabel}
              </button>
              {b.settings.show_buy_now === true && inMarket && available && (
                <button
                  type="button"
                  className="sf-button w-full"
                  data-variant="outline"
                  disabled={disabled}
                  onClick={() => add(true)}
                >
                  {buyNowLabel}
                </button>
              )}
            </div>
            {feedback}
            {notifyFallback}
          </div>
        );
      }
      case "highlights":
        return (
          <Highlights
            items={highlightTags(
              product.tags,
              typeof b.settings.prefix === "string" ? b.settings.prefix : "spec:",
            )}
          />
        );
      case "stock": {
        const threshold = typeof b.settings.low_stock === "number" ? b.settings.low_stock : 10;
        const left = variant?.stock_left ?? null;
        // The last option (usually size) names the item: "in size S".
        const last = options[options.length - 1];
        const lowLabel =
          hasOptions && last && selection[last.name]
            ? `in ${last.name.toLowerCase()} ${selection[last.name]}`
            : "";
        // Sold-out choices of the last option, keeping the other choices as they are.
        const soldOut =
          hasOptions && last
            ? last.values.flatMap((value) => {
                const v = variants.find((x) =>
                  options.every((o) =>
                    x.options.some(
                      (xo) =>
                        xo.option === o.name &&
                        xo.value === (o.name === last.name ? value : selection[o.name]),
                    ),
                  ),
                );
                return v && !v.available ? [{ id: v.id, label: value }] : [];
              })
            : variant && !variant.available
              ? [{ id: variant.id, label: product.title }]
              : [];
        return (
          <StockNotice
            lowLeft={left !== null && threshold > 0 && left <= threshold && available ? left : null}
            lowLabel={lowLabel}
            soldOut={soldOut}
            notify={b.settings.notify !== false && canBuy}
            productId={product.id}
          />
        );
      }
      case "offer": {
        const offer = extras?.offers[0];
        if (!offer) return null;
        return (
          <OfferBox
            offer={offer}
            heading={text(b, "heading") || describeOffer(offer, currency, locale)}
            text={text(b, "text")}
            buttonLabel={text(b, "button_label")}
            buttonLink={text(b, "button_link")}
            onAdd={canBuy && inMarket && available && variant ? () => add(false, 1) : null}
            adding={pending}
          />
        );
      }
      case "delivery": {
        const d = extras?.delivery;
        if (!d) return null;
        return (
          <DeliveryBox
            delivery={d}
            days={typeof b.settings.days === "number" ? b.settings.days : 4}
            skipSundays={b.settings.skip_sundays !== false}
            freeBar={b.settings.free_bar !== false}
            inCart={subtotal + (price ?? 0) * qty}
            currency={currency}
            locale={locale}
          />
        );
      }
      case "whatsapp":
        return whatsapp ? (
          <WhatsAppLink
            number={whatsapp}
            label={text(b, "label") || "Chat with us on WhatsApp"}
            message={text(b, "message")}
          />
        ) : null;
      case "feature":
        return (
          <FeatureTiles
            items={[{ icon: text(b, "icon"), title: text(b, "title"), text: text(b, "text") }]}
          />
        );
      case "description":
        if (product.description_html && b.settings.collapsible === true)
          return (
            <Collapsible
              heading={text(b, "heading") || "Description"}
              html={product.description_html}
              open={b.settings.open === true}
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
            open={b.settings.open === true}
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

  // Photo badge: the first of the chosen tags the product has; caption from a "caption:" tag.
  const wantedTags = (gallery?.badgeTags ?? "")
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const galleryBadge = wantedTags.find((t) =>
    product.tags.some((pt) => pt.toLowerCase() === t.toLowerCase()),
  );
  const galleryCaption = gallery?.caption
    ? product.tags
        .find((t) => t.toLowerCase().startsWith("caption:"))
        ?.slice("caption:".length)
        .trim()
    : undefined;

  // Add-ons show on every theme: a theme without the block gets them above its buy buttons.
  const shown =
    addonGroups.length && !blocks.some((b) => b.type === "addons")
      ? (() => {
          const auto: InfoBlock = { id: "addons-auto", type: "addons", settings: {} };
          const at = blocks.findIndex((b) => b.type === "buy_buttons");
          return at < 0 ? [...blocks, auto] : [...blocks.slice(0, at), auto, ...blocks.slice(at)];
        })()
      : blocks;

  const buyBlock = blocks.find((b) => b.type === "buy_buttons");
  const buyNowText =
    (buyBlock && typeof buyBlock.settings.buy_now_label === "string"
      ? buyBlock.settings.buy_now_label
      : "") || "Buy it now";
  const [buyNowShort, ...restParts] = buyNowText.split(" · ");
  const buyNowRest = restParts.join(" · ");
  const chosen = hasOptions
    ? options
        .map((o) => selection[o.name])
        .filter(Boolean)
        .join(" · ")
    : "";

  return (
    <>
      {whatsapp && whatsappBanner && (
        <a
          href={`https://wa.me/${whatsapp}?text=${encodeURIComponent(`Hi, I have a question about ${product.title}`)}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mb-5 flex items-center gap-3 rounded-[var(--sf-box-radius)] border border-[#1f7a43]/25 bg-[#e9f6ee] px-4 py-2.5 text-sm text-[#14532d] hover:bg-[#dcf0e3]"
          data-testid="whatsapp-banner"
        >
          <Icon name="whatsapp" className="h-5 w-5 shrink-0 text-[#1f7a43]" />
          <span className="min-w-0 flex-1">{whatsappBanner}</span>
          <span aria-hidden className="shrink-0 font-medium">
            Chat ›
          </span>
          <span className="sr-only">(opens WhatsApp)</span>
        </a>
      )}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-10 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] lg:gap-16">
        <div className={galleryRight ? "lg:order-2" : undefined}>
          <Gallery
            images={product.images}
            active={Math.min(imageIndex, Math.max(product.images.length - 1, 0))}
            onSelect={setImageIndex}
            title={product.title}
            options={gallery}
            badge={galleryBadge}
            discount={gallery?.saleBadge ? percentOff : null}
            caption={galleryCaption}
          />
        </div>

        <div
          className={`flex flex-col gap-6 ${stickyInfo ? "lg:sticky lg:top-28 lg:self-start" : ""}`}
        >
          {shown.map((b, i) => {
            // Feature tiles next to each other share one grid.
            if (b.type === "feature") {
              if (shown[i - 1]?.type === "feature") return null;
              const run: InfoBlock[] = [];
              for (let k = i; shown[k]?.type === "feature"; k++) run.push(shown[k]!);
              return (
                <div key={b.id} data-cf-block={b.id}>
                  <FeatureTiles
                    items={run.map((f) => ({
                      icon: text(f, "icon"),
                      title: text(f, "title"),
                      text: text(f, "text"),
                    }))}
                  />
                </div>
              );
            }
            const el = renderBlock(b);
            // Collapsible tabs next to each other form one list (no gap, shared rules).
            const prev = shown[i - 1];
            const joined = prev && isTab(prev) && isTab(b);
            return el ? (
              <div
                key={b.id}
                ref={b.type === "buy_buttons" ? setBuyEl : undefined}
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
      {stickyBar && hasBuyBlock && canBuy && (
        <div
          data-sticky-buy
          data-open={barOpen}
          aria-hidden={!barOpen}
          inert={!barOpen}
          className={`fixed inset-x-0 bottom-0 z-40 border-t border-line bg-bg/95 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] backdrop-blur transition-transform duration-300 ${barOpen ? "translate-y-0" : "pointer-events-none translate-y-full"}`}
        >
          {/* Only while open: hidden copies of the price would confuse screen readers. */}
          {barOpen && (
            <div className="sf-container flex flex-col gap-2 md:flex-row md:items-center md:gap-6">
              <div className="flex min-w-0 items-baseline justify-between gap-3 text-sm md:flex-1 md:flex-col md:items-start md:gap-0.5">
                {added?.ok ? (
                  <span role="status" className="flex items-center gap-3">
                    {added.message}
                    <Link href="/cart" className="sf-link font-medium">
                      View bag
                    </Link>
                  </span>
                ) : (
                  <>
                    <span className="hidden truncate font-medium md:block">{product.title}</span>
                    <span className="truncate text-muted">{chosen}</span>
                    {price !== null && (
                      <span className="shrink-0 font-semibold">
                        {formatMoney(price * qty, currency, locale)}
                      </span>
                    )}
                  </>
                )}
              </div>
              {available && inMarket ? (
                <div className="grid grid-cols-2 gap-2 md:flex md:w-auto md:min-w-[26rem] md:justify-end">
                  <button
                    type="button"
                    className="sf-button w-full whitespace-nowrap !px-3 md:w-auto md:min-w-[12.75rem] md:!px-6"
                    data-variant="outline"
                    disabled={cannotBuy || pending}
                    onClick={() => add(false)}
                    data-testid="sticky-add"
                  >
                    {pending ? "Adding…" : "Add to cart"}
                  </button>
                  <button
                    type="button"
                    className="sf-button w-full whitespace-nowrap !px-3 md:w-auto md:min-w-[12.75rem] md:!px-6"
                    disabled={cannotBuy || pending}
                    onClick={() => add(true)}
                    data-testid="sticky-buy-now"
                  >
                    {/* The bar is short: on phones only the part before "·" ("Buy it now"). */}
                    <span>
                      {buyNowShort}
                      {buyNowRest && <span className="hidden md:inline"> · {buyNowRest}</span>}
                    </span>
                  </button>
                </div>
              ) : (
                <button type="button" className="sf-button w-full md:w-[26rem]" disabled>
                  {!inMarket ? "Not available in your region" : "Sold out"}
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </>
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

function Collapsible({
  heading,
  icon,
  html,
  open = false,
}: {
  heading: string;
  icon?: string;
  html: string;
  open?: boolean;
}) {
  return (
    <details className="group border-y border-line" open={open || undefined}>
      <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 py-3 font-medium [&::-webkit-details-marker]:hidden">
        <span className="flex items-center gap-2">
          {icon && icon !== "none" && <Icon name={icon} className="h-5 w-5" />}
          {heading}
        </span>
        <span aria-hidden className="text-xl leading-none">
          <span className="group-open:hidden">+</span>
          <span className="hidden group-open:inline">−</span>
        </span>
      </summary>
      <div
        className="sf-prose pb-4 text-sm text-muted"
        // Sanitized by the API against an allow-list when saved.
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </details>
  );
}

function RulerIcon() {
  return (
    <svg
      aria-hidden
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
    >
      <rect x="2.5" y="8" width="19" height="8" rx="1" />
      <path d="M6.5 8v3M10 8v4M13.5 8v3M17 8v4" strokeLinecap="round" />
    </svg>
  );
}

/**
 * "Size guide" beside the size: the chart (in inches) and how to measure, in a panel. The
 * panel is the whole guide, so it links to no page (the link is used when there's no panel).
 */
function SizeGuide({
  label,
  heading,
  chart,
  html,
}: {
  label: string;
  heading: string;
  chart: string;
  html: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex shrink-0 items-center gap-1.5 text-sm font-medium underline underline-offset-4"
        data-testid="size-guide"
      >
        <RulerIcon />
        {label}
      </button>
      {open && (
        <InfoDialog title={heading} onClose={() => setOpen(false)} wide testId="size-guide-panel">
          {chart && <SizeChart text={chart} />}
          {html && (
            <div
              className="sf-prose mt-5 text-sm text-muted"
              // Sanitized by the API against an allow-list when saved.
              dangerouslySetInnerHTML={{ __html: html }}
            />
          )}
        </InfoDialog>
      )}
    </>
  );
}

/** "We offer price match" under the price, with the policy in a panel. */
function PriceMatch({ label, body }: { label: string; body: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex w-fit items-center gap-2 text-sm"
        data-testid="price-match"
      >
        <svg
          aria-hidden
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
        >
          <path d="M3 12V4.5A1.5 1.5 0 0 1 4.5 3H12l9 9-9 9-9-9Z" strokeLinejoin="round" />
          <circle cx="7.5" cy="7.5" r="1.25" />
        </svg>
        <span className="underline decoration-line underline-offset-4">{label}</span>
        <svg
          aria-hidden
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          className="text-muted"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" strokeLinecap="round" />
        </svg>
      </button>
      {open && (
        <InfoDialog title={label} onClose={() => setOpen(false)} testId="price-match-panel">
          {body ? (
            <div
              className="sf-prose text-sm text-muted"
              // Sanitized by the API against an allow-list when saved.
              dangerouslySetInnerHTML={{ __html: body }}
            />
          ) : (
            <p className="text-sm text-muted">
              Found it for less at another store? Contact us and we&apos;ll match the price.
            </p>
          )}
        </InfoDialog>
      )}
    </>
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
                  const r = await addToBag(single.id, 1);
                  setMsg(r.message);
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
