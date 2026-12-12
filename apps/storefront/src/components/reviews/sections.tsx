import type { SectionInstance } from "@cartforge/theme-engine";
import Link from "next/link";
import { storefront } from "@/lib/api";
import {
  LG_COLS,
  MD_COLS,
  SectionHeading,
  Shell,
  num,
  str,
  type SectionCtx,
} from "../theme/shared";
import { ReviewsBrowser } from "./reviews-browser";
import { Stars } from "./stars";
import { WriteProductReview } from "./write-product-review";

type Props = { section: SectionInstance; ctx: SectionCtx };

/** Product page → Product reviews (Reviews app). Its id is the target of the star rating link. */
export async function ProductReviewsSection({ section, ctx }: Props) {
  const product = ctx.product;
  if (!product) return null;
  const s = section.settings;
  const pageSize = Math.min(20, Math.max(3, num(s, "page_size", 5)));
  const reviews = await storefront.productReviews(product.handle, { page_size: pageSize });
  if (!reviews) return null; // app not installed
  const empty = reviews.summary.count === 0;
  if (empty && s.show_empty === false) return null;
  const title = str(s, "heading") || "Customer reviews";
  return (
    <Shell section={section} as="section" label={title}>
      <div id="reviews" className="sf-reviews sf-section sf-container scroll-mt-24">
        <SectionHeading title={title} />
        {reviews.form !== "off" && (
          <WriteProductReview handle={product.handle} mode={reviews.form} />
        )}
        {empty ? (
          <p className="text-muted">No reviews yet.</p>
        ) : (
          <ReviewsBrowser
            handle={product.handle}
            initial={reviews}
            pageSize={pageSize}
            storeName={ctx.store.name}
            locale={ctx.store.locale}
            showBreakdown={s.show_breakdown !== false}
            showPhotos={s.show_photos !== false}
          />
        )}
      </div>
    </Shell>
  );
}

/** Any page → Reviews carousel (Reviews app): featured, then the newest 4★ and up. */
export async function ReviewsCarousel({ section }: Props) {
  const s = section.settings;
  const reviews = await storefront.featuredReviews(Math.min(12, Math.max(3, num(s, "limit", 8))));
  if (!reviews.length) return null;
  const cols = Math.min(4, Math.max(1, num(s, "columns", 3)));
  const title = str(s, "heading");
  return (
    <Shell section={section} as="section" label={title || "Customer reviews"}>
      <div className="sf-reviews sf-section sf-container">
        {title && <SectionHeading title={title} />}
        {/* Scrolls sideways on phones; a grid on wider screens. */}
        <ul
          className={`-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:overflow-visible md:px-0 ${MD_COLS[Math.min(cols, 2)] ?? ""} ${LG_COLS[cols]}`}
        >
          {reviews.map((r) => (
            <li
              key={r.id}
              className="flex w-[80%] shrink-0 snap-start flex-col gap-3 rounded-[var(--sf-card-radius)] border border-line bg-bg p-6 md:w-auto"
            >
              <Stars rating={r.rating} />
              {r.title && <p className="font-semibold">{r.title}</p>}
              {r.body && (
                <blockquote className="line-clamp-6 text-sm leading-relaxed">“{r.body}”</blockquote>
              )}
              <p className="text-sm">
                <span className="font-semibold">{r.author_name}</span>
                {r.verified && <span className="text-muted"> · Verified buyer</span>}
              </p>
              {s.show_product !== false && (
                <Link
                  href={`/products/${r.product.handle}`}
                  className="mt-auto flex items-center gap-3 border-t border-line pt-3 text-sm hover:underline"
                >
                  {r.product.image_url && (
                    <img
                      src={r.product.image_url}
                      alt=""
                      loading="lazy"
                      className="size-10 shrink-0 rounded object-cover"
                    />
                  )}
                  <span className="min-w-0 truncate">{r.product.title}</span>
                </Link>
              )}
            </li>
          ))}
        </ul>
      </div>
    </Shell>
  );
}
