import type { StorefrontProduct } from "@cartforge/types";
import Link from "next/link";
import { getTheme } from "@/lib/theme";
import { LG_COLS } from "./theme/shared";
import { discountPercent } from "@/lib/money";
import { Price } from "./price";
import { ProductLabels } from "./product-labels";
import { QuickAdd } from "./quick-add";
import { Stars, reviewCount } from "./reviews/stars";
import { WishlistHeart } from "./wishlist/wishlist";

export interface CardOptions {
  show_vendor: boolean;
  show_sale_badge: boolean;
  /** "percent": −20%; "text": Sale. */
  sale_badge_style: "percent" | "text";
  /** "image": a badge on the photo; "price": "50% off" under the prices; "inline": in the price line. */
  sale_badge_position?: "image" | "price" | "inline";
  /** Product labels (Products → Labels) and where they sit on the photo. */
  labels?: boolean;
  label_position?: "top_left" | "bottom";
  quick_add: boolean;
  second_image: boolean;
  center: boolean;
  /** Stars under the title (Reviews app; products without reviews show none). */
  show_rating?: boolean;
}

/** The theme's product card settings. */
export async function cardOptions(): Promise<CardOptions> {
  const s = (await getTheme()).data.settings;
  return {
    show_vendor: s.card_show_vendor === true,
    show_sale_badge: s.card_sale_badge !== false,
    sale_badge_style: s.card_sale_badge_style === "text" ? "text" : "percent",
    sale_badge_position:
      s.card_sale_badge_position === "price" || s.card_sale_badge_position === "inline"
        ? s.card_sale_badge_position
        : "image",
    labels: s.card_labels !== false,
    label_position: s.card_label_position === "bottom" ? "bottom" : "top_left",
    quick_add: s.card_quick_add !== false,
    second_image: s.card_second_image === true,
    center: s.card_text_align === "center",
    show_rating: s.card_show_rating !== false,
  };
}

export function ProductCard({
  product,
  locale,
  priority = false,
  card,
}: {
  product: StorefrontProduct;
  locale?: string;
  priority?: boolean;
  card: CardOptions;
}) {
  const img = product.images[0];
  const hover = card.second_image ? product.images[1] : undefined;
  const onSale =
    product.compare_at_min_minor !== null &&
    product.price_min_minor !== null &&
    product.compare_at_min_minor > product.price_min_minor;
  const pct = discountPercent(product);
  const badgeOnImage = !card.sale_badge_position || card.sale_badge_position === "image";
  const inlineDiscount =
    product.available && onSale && card.show_sale_badge && card.sale_badge_position === "inline"
      ? pct
      : null;
  const labels = card.labels !== false ? product.labels : undefined;
  const labelsBottom = card.label_position === "bottom";
  const quick = card.quick_add && product.available && product.market_available !== false;
  return (
    <li className="group relative flex flex-col">
      <div className="sf-card-media relative rounded-[var(--sf-card-radius)]">
        {img ? (
          // Plain <img>: sizes come from the API's derivatives, no optimizer needed.
          <img
            src={img.medium_url ?? img.url}
            srcSet={
              [
                img.thumb_url && `${img.thumb_url} 200w`,
                img.medium_url && `${img.medium_url} 600w`,
                img.large_url && `${img.large_url} 1200w`,
              ]
                .filter(Boolean)
                .join(", ") || undefined
            }
            sizes="(min-width: 1024px) 25vw, (min-width: 640px) 33vw, 50vw"
            alt={img.alt || product.title}
            width={img.width ?? undefined}
            height={img.height ?? undefined}
            loading={priority ? "eager" : "lazy"}
            decoding="async"
            className={hover ? "transition-opacity duration-300 group-hover:opacity-0" : undefined}
          />
        ) : (
          <div aria-hidden className="flex h-full items-center justify-center text-muted">
            <svg
              width="40"
              height="40"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.2"
            >
              <rect x="3" y="4" width="18" height="16" rx="2" />
              <circle cx="9" cy="10" r="2" />
              <path d="M21 17l-5-5-9 8" />
            </svg>
          </div>
        )}
        {img && hover && (
          <img
            src={hover.medium_url ?? hover.url}
            alt=""
            aria-hidden
            loading="lazy"
            decoding="async"
            className="absolute inset-0 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
          />
        )}
        <div className="absolute left-2 top-2 flex flex-wrap items-start gap-1">
          {!product.available && (
            <span className="rounded-full bg-ink px-2.5 py-1 text-xs font-medium text-bg">
              Sold out
            </span>
          )}
          {product.available && onSale && card.show_sale_badge && badgeOnImage && (
            <span
              className="sf-sale-badge rounded-full px-2.5 py-1 text-xs font-semibold"
              data-testid="sale-badge"
            >
              {card.sale_badge_style === "percent" && pct ? (
                <>
                  <span aria-hidden>−{pct}%</span>
                  <span className="sr-only">{pct}% off</span>
                </>
              ) : (
                "Sale"
              )}
            </span>
          )}
          {!labelsBottom && <ProductLabels labels={labels} />}
        </div>
        {labelsBottom && (
          <ProductLabels
            labels={labels}
            className={`pointer-events-none absolute bottom-3 justify-center ${quick ? "inset-x-12" : "inset-x-2"}`}
          />
        )}
        <WishlistHeart productId={product.id} title={product.title} place="card" />
        {quick && (
          <QuickAdd
            locale={locale}
            product={{
              handle: product.handle,
              title: product.title,
              currency: product.currency,
              image: img ? (img.thumb_url ?? img.medium_url ?? img.url) : null,
              labels,
              options: product.options,
              variants: product.variants.map((v) => ({
                id: v.id,
                options: v.options,
                price_minor: v.price_minor,
                compare_at_minor: v.compare_at_minor,
                available: v.available,
              })),
            }}
          />
        )}
      </div>
      <div className={`mt-3 flex flex-col gap-1 ${card.center ? "items-center text-center" : ""}`}>
        {card.show_vendor && product.vendor && (
          <p className="text-xs uppercase tracking-wider text-muted">{product.vendor}</p>
        )}
        <h3 className="font-body text-base font-medium leading-snug">
          <Link
            href={`/products/${product.handle}`}
            className="after:absolute after:inset-0 hover:underline hover:underline-offset-4"
          >
            {product.title}
          </Link>
        </h3>
        {card.show_rating !== false && product.rating && (
          <p className="flex items-center gap-1.5 text-xs text-muted">
            <Stars rating={product.rating.average} size={13} />
            <span aria-hidden>({product.rating.count})</span>
            <span className="sr-only">{reviewCount(product.rating.count)}</span>
          </p>
        )}
        <Price
          product={product}
          currency={product.currency}
          locale={locale}
          discount={inlineDiscount}
        />
        {product.available &&
          onSale &&
          card.show_sale_badge &&
          card.sale_badge_position === "price" && (
            <p data-testid="sale-badge">
              <span className="sf-sale-badge inline-block rounded-[min(var(--sf-radius),4px)] px-2 py-0.5 text-[0.7rem] font-semibold uppercase tracking-[0.08em]">
                {card.sale_badge_style === "percent" && pct ? `${pct}% off` : "Sale"}
              </span>
            </p>
          )}
      </div>
    </li>
  );
}

/** The product grid's columns (2 on phones, 3 on tablets, `columns` on desktop). */
export const productGridClass = (columns = 4) =>
  `grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 lg:gap-x-6 ${LG_COLS[Math.min(5, Math.max(2, columns))] ?? LG_COLS[4]}`;

/** Just the cards (list items), e.g. the next page of a grid that loads more. */
export async function ProductCards({
  products,
  locale,
  eager = 0,
}: {
  products: StorefrontProduct[];
  locale?: string;
  eager?: number;
}) {
  const card = await cardOptions();
  return products.map((p, i) => (
    <ProductCard key={p.id} product={p} locale={locale} priority={i < eager} card={card} />
  ));
}

export async function ProductGrid({
  products,
  locale,
  eager = 0,
  columns = 4,
}: {
  products: StorefrontProduct[];
  locale?: string;
  eager?: number;
  columns?: number;
}) {
  return (
    <ul className={productGridClass(columns)}>
      <ProductCards products={products} locale={locale} eager={eager} />
    </ul>
  );
}
