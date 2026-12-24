import type { SectionInstance } from "@cartforge/theme-engine";
import {
  STOREFRONT_REVIEW_SORTS,
  ratingWord,
  type StorefrontFeaturedReview,
  type StorefrontRatingSummary,
  type StorefrontReviewSort,
} from "@cartforge/types";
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
import { PhotoWall } from "./photo-wall";
import { ProductQuestions } from "./product-questions";
import { ReviewPopup } from "./review-popup";
import { ReviewSlider } from "./review-slider";
import { ReviewsBrowser, type ReviewListOptions } from "./reviews-browser";
import { ReviewsTabs } from "./reviews-tabs";
import { Stars, formatRating, reviewCount } from "./stars";
import { WriteProductReview } from "./write-product-review";

type Props = { section: SectionInstance; ctx: SectionCtx };

const sortOf = (s: Record<string, unknown>): StorefrontReviewSort =>
  STOREFRONT_REVIEW_SORTS.includes(s.sort as StorefrontReviewSort)
    ? (s.sort as StorefrontReviewSort)
    : "newest";

const listOptions = (s: Record<string, unknown>): ReviewListOptions => ({
  showHelpful: s.show_helpful !== false,
  showVerified: s.show_verified !== false,
  showDates: s.show_dates !== false,
  showAnswers: s.show_answers !== false,
});

/** Product page → Product reviews (Reviews app). Its id is the target of the star rating link. */
export async function ProductReviewsSection({ section, ctx }: Props) {
  const product = ctx.product;
  if (!product) return null;
  const s = section.settings;
  const pageSize = Math.min(20, Math.max(3, num(s, "page_size", 5)));
  const sort = sortOf(s);
  const showQuestions = s.show_questions !== false;
  const [reviews, questions] = await Promise.all([
    storefront.productReviews(product.handle, { page_size: pageSize, sort }),
    showQuestions ? storefront.productQuestions(product.handle, 1, 5) : null,
  ]);
  if (!reviews) return null; // app not installed
  const empty = reviews.summary.count === 0;
  // The Questions tab shows when there are answers, or shoppers may ask.
  const withQuestions = questions && (questions.meta.total > 0 || questions.form !== "off");
  if (empty && !withQuestions && s.show_empty === false) return null;
  const title = str(s, "heading") || "Customer reviews";
  const reviewsPanel = (
    <>
      {reviews.form !== "off" && (
        <WriteProductReview
          handle={product.handle}
          mode={reviews.form}
          questions={reviews.questions}
          nameFormat={ctx.store.review_style?.name_format}
        />
      )}
      {empty ? (
        <p className="text-muted">No reviews yet.</p>
      ) : (
        <ReviewsBrowser
          handle={product.handle}
          initial={reviews}
          summary={reviews.summary}
          initialSort={sort}
          options={listOptions(s)}
          pageSize={pageSize}
          storeName={ctx.store.name}
          locale={ctx.store.locale}
          dateFormat={ctx.store.review_style?.date_format}
          showBreakdown={s.show_breakdown !== false}
          showPhotos={s.show_photos !== false}
        />
      )}
    </>
  );
  return (
    <Shell section={section} as="section" label={title}>
      <div id="reviews" className="sf-reviews sf-section sf-container scroll-mt-24">
        <SectionHeading title={title} />
        {withQuestions ? (
          <ReviewsTabs
            reviewsLabel={`Reviews (${reviews.summary.count})`}
            questionsLabel={`Questions (${questions.meta.total})`}
            reviews={reviewsPanel}
            questions={
              <ProductQuestions
                handle={product.handle}
                initial={questions}
                form={questions.form}
                pageSize={5}
                storeName={ctx.store.name}
                locale={ctx.store.locale}
                dateFormat={ctx.store.review_style?.date_format}
              />
            }
          />
        ) : (
          reviewsPanel
        )}
      </div>
    </Shell>
  );
}

/** The store's average in a line: "4.8 Excellent · 120 reviews". */
function StoreRating({
  summary,
  className = "",
}: {
  summary: StorefrontRatingSummary;
  className?: string;
}) {
  const avg = Math.round(summary.average * 10) / 10;
  return (
    <p className={`flex flex-wrap items-center gap-x-2 gap-y-1 text-sm ${className}`}>
      <Stars rating={summary.average} size={18} label="" />
      <span>
        <span className="font-semibold">{formatRating(avg)}</span>
        <span className="sr-only"> out of 5 stars</span>
        {ratingWord(summary.average, summary.count) && (
          <span className="font-semibold"> {ratingWord(summary.average, summary.count)}</span>
        )}
        <span className="text-muted"> · {reviewCount(summary.count)}</span>
      </span>
    </p>
  );
}

function ProductLink({ r }: { r: StorefrontFeaturedReview }) {
  return (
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
  );
}

const CAROUSEL_STYLES = ["cards", "product", "photos", "videos", "spotlight"] as const;
type CarouselStyle = (typeof CAROUSEL_STYLES)[number];

/**
 * Any page → Reviews carousel (Reviews app). One block, five styles: review cards, cards
 * led by the product's picture, reviews with photos, reviews with videos, or one large
 * review at a time. Featured reviews first, then the newest with 4 stars and up.
 */
export async function ReviewsCarousel({ section }: Props) {
  const s = section.settings;
  const limit = Math.min(12, Math.max(3, num(s, "limit", 8)));
  const style: CarouselStyle = CAROUSEL_STYLES.includes(s.style as CarouselStyle)
    ? (s.style as CarouselStyle)
    : "cards";
  const media = style === "photos" ? "photo" : style === "videos" ? "video" : null;
  const [reviews, store] = await Promise.all([
    media
      ? storefront
          .storeReviews({ media, min_rating: 4, page_size: limit, sort: "newest" })
          .then((r) => r?.data ?? [])
      : storefront.featuredReviews(limit),
    s.show_summary !== false ? storefront.storeReviews({ page_size: 1 }) : null,
  ]);
  if (!reviews.length) return null;
  const cols = Math.min(4, Math.max(1, num(s, "columns", 3)));
  const title = str(s, "heading");
  const showProduct = s.show_product !== false;
  const summary = store && store.summary.count > 0 ? store.summary : null;
  return (
    <Shell section={section} as="section" label={title || "Customer reviews"}>
      <div className="sf-reviews sf-section sf-container">
        {title && <SectionHeading title={title} />}
        {summary && <StoreRating summary={summary} className="-mt-2 mb-6" />}
        {style === "spotlight" ? (
          <ReviewSlider
            reviews={reviews}
            showProduct={showProduct}
            autoplay={s.autoplay === true}
          />
        ) : (
          /* Scrolls sideways on phones; a grid on wider screens. */
          <ul
            className={`-mx-4 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 pb-2 md:mx-0 md:grid md:overflow-visible md:px-0 ${MD_COLS[Math.min(cols, 2)] ?? ""} ${LG_COLS[cols]}`}
          >
            {reviews.map((r) => {
              const shot = media
                ? r.media.find((m) => (media === "video" ? m.video_url : !m.video_url))
                : null;
              return (
                <li
                  key={r.id}
                  className="flex w-[80%] shrink-0 snap-start flex-col overflow-hidden rounded-[var(--sf-card-radius)] border border-line bg-bg md:w-auto"
                >
                  {style === "product" && r.product.image_url && (
                    <Link href={`/products/${r.product.handle}`} tabIndex={-1} aria-hidden>
                      <img
                        src={r.product.image_url}
                        alt=""
                        loading="lazy"
                        className="aspect-square w-full object-cover"
                      />
                    </Link>
                  )}
                  {shot && <PhotoWall items={[{ media: shot, review: r }]} variant="cover" />}
                  <div className="flex flex-1 flex-col gap-3 p-6">
                    <Stars rating={r.rating} />
                    {r.title && <p className="font-semibold">{r.title}</p>}
                    {r.body && (
                      <blockquote className="line-clamp-6 text-sm leading-relaxed">
                        “{r.body}”
                      </blockquote>
                    )}
                    <p className="text-sm">
                      <span className="font-semibold">{r.author_name}</span>
                      {r.verified && <span className="text-muted"> · Verified buyer</span>}
                    </p>
                    {showProduct && style !== "product" && <ProductLink r={r} />}
                    {style === "product" && (
                      <Link
                        href={`/products/${r.product.handle}`}
                        className="mt-auto text-sm font-semibold hover:underline"
                      >
                        {r.product.title}
                      </Link>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </Shell>
  );
}

/** Any page → Customer photos: photos (and videos) from reviews; each opens its review. */
export async function ReviewsPhotos({ section }: Props) {
  const s = section.settings;
  const limit = Math.min(24, Math.max(4, num(s, "limit", 12)));
  const videos = s.include_videos !== false;
  const r = await storefront.storeReviews({
    media: videos ? "any" : "photo",
    sort: "with_photos",
    page_size: 24,
  });
  const items = (r?.data ?? [])
    .flatMap((review) =>
      review.media.filter((m) => videos || !m.video_url).map((media) => ({ media, review })),
    )
    .slice(0, limit);
  if (!items.length) return null;
  const title = str(s, "heading");
  return (
    <Shell section={section} as="section" label={title || "Customer photos"}>
      <div className="sf-reviews sf-section sf-container">
        {title && <SectionHeading title={title} />}
        <PhotoWall items={items} variant="grid" />
      </div>
    </Shell>
  );
}

const BADGE_ALIGN: Record<string, string> = {
  left: "justify-start text-left",
  center: "justify-center text-center",
  right: "justify-end text-right",
};

/** Any page → Rating badge: the store's average and count, in three styles. */
export async function ReviewsBadge({ section, ctx }: Props) {
  const s = section.settings;
  const r = await storefront.storeReviews({ page_size: 1 });
  if (!r || r.summary.count === 0) return null;
  const summary = r.summary;
  const avg = formatRating(Math.round(summary.average * 10) / 10);
  const word = ratingWord(summary.average, summary.count);
  const href = s.link !== false ? (ctx.store.review_style?.page ?? null) : null;
  const align = BADGE_ALIGN[str(s, "alignment")] ?? BADGE_ALIGN.center!;
  const style = str(s, "style") || "line";
  const body =
    style === "card" ? (
      <span className="inline-flex flex-col items-center gap-1 rounded-[var(--sf-card-radius)] border border-line bg-bg px-6 py-4">
        {word && <span className="font-heading text-xl">{word}</span>}
        <Stars rating={summary.average} size={20} label="" />
        <span className="text-sm">
          <span className="font-semibold">{avg}</span> out of 5 · {reviewCount(summary.count)}
        </span>
      </span>
    ) : style === "ribbon" ? (
      <span className="inline-flex items-center gap-3 rounded-full bg-accent px-4 py-2 text-sm text-on-accent">
        <span className="font-semibold">Customer reviews</span>
        <span aria-hidden>★</span>
        <span>
          <span className="font-semibold">{avg}</span> out of 5 ({summary.count})
        </span>
      </span>
    ) : (
      <span className="inline-flex flex-wrap items-center gap-2 text-sm">
        <Stars rating={summary.average} size={18} label="" />
        <span>
          <span className="font-semibold">{avg}</span> out of 5
          {word && <span className="font-semibold"> · {word}</span>}
          <span className="text-muted"> · {reviewCount(summary.count)}</span>
        </span>
      </span>
    );
  return (
    <Shell section={section} label="Store rating">
      <div className={`sf-reviews sf-container flex py-6 ${align}`}>
        {href ? (
          <Link
            href={href}
            className="hover:opacity-90"
            aria-label={`Rated ${avg} out of 5 from ${reviewCount(summary.count)}. See all reviews`}
          >
            {body}
          </Link>
        ) : (
          body
        )}
      </div>
    </Shell>
  );
}

/** Footer → Review popup: a small review card that comes in at a corner, on every page. */
export async function ReviewsPopupSection({ section }: Props) {
  const s = section.settings;
  const reviews = await storefront.featuredReviews(5);
  if (!reviews.length) return null;
  return (
    <ReviewPopup
      reviews={reviews}
      delaySeconds={Math.min(30, Math.max(3, num(s, "delay", 8)))}
      showProduct={s.show_product !== false}
      onProductPages={s.show_on_product === true}
    />
  );
}

/** Pages → All reviews: every published review in the store, with the summary and filters. */
export async function AllReviewsSection({ section, ctx }: Props) {
  const s = section.settings;
  const pageSize = Math.min(24, Math.max(5, num(s, "page_size", 10)));
  const sort = sortOf(s);
  const reviews = await storefront.storeReviews({ page_size: pageSize, sort });
  if (!reviews) return null; // app not installed
  const title = str(s, "heading") || "What our customers say";
  return (
    <Shell section={section} as="section" label={title}>
      <div id="reviews" className="sf-reviews sf-section sf-container">
        <SectionHeading title={title} />
        {reviews.summary.count === 0 ? (
          <p className="text-muted">No reviews yet.</p>
        ) : (
          <ReviewsBrowser
            handle={null}
            initial={reviews}
            summary={reviews.summary}
            initialSort={sort}
            options={{ ...listOptions(s), showVerified: true, showDates: true }}
            pageSize={pageSize}
            storeName={ctx.store.name}
            locale={ctx.store.locale}
            dateFormat={ctx.store.review_style?.date_format}
            showBreakdown={s.show_breakdown !== false}
            showPhotos={s.show_photos !== false}
          />
        )}
      </div>
    </Shell>
  );
}
