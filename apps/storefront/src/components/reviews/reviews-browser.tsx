"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import {
  STOREFRONT_REVIEW_SORTS,
  STOREFRONT_REVIEW_SORT_LABELS,
  ratingWord,
  type StorefrontFeaturedReview,
  type StorefrontRatingSummary,
  type StorefrontReview,
  type StorefrontReviewSort,
} from "@cartforge/types";
import { loadReviews, type LoadedReviews } from "@/app/actions/reviews";
import { MediaThumb } from "./media-thumb";
import { ReviewActions } from "./review-actions";
import { AnswersSummary, ReviewAnswers } from "./review-answers";
import { Stars, formatRating, reviewCount } from "./stars";
import type { ReviewDateFormat } from "@cartforge/types";
import { reviewDateFormatter } from "@/lib/review-date";

/** A product's review, or a store-wide one that names its product. */
type AnyReview = StorefrontReview & { product?: StorefrontFeaturedReview["product"] };

/** What a review list shows (theme settings of Product reviews and All reviews). */
export interface ReviewListOptions {
  showHelpful: boolean;
  showVerified: boolean;
  showDates: boolean;
  /** Answers to the store's extra questions, on each review and in the summary. */
  showAnswers: boolean;
}

/**
 * Product reviews (one product) and All reviews (the whole store, `handle` null): summary
 * with a bar per star rating (each filters the list), customers' photos, sort, Helpful and
 * Report, and "Show more". The first page arrives with the page.
 */
export function ReviewsBrowser({
  handle,
  initial,
  summary,
  initialSort,
  pageSize,
  storeName,
  locale,
  dateFormat,
  showBreakdown,
  showPhotos,
  options,
}: {
  handle: string | null;
  initial: LoadedReviews;
  summary: StorefrontRatingSummary;
  initialSort: StorefrontReviewSort;
  pageSize: number;
  storeName: string;
  locale: string;
  /** Settings → Look: "12 Mar 2026" or "3 days ago". */
  dateFormat?: ReviewDateFormat;
  showBreakdown: boolean;
  showPhotos: boolean;
  options: ReviewListOptions;
}) {
  const [sort, setSort] = useState<StorefrontReviewSort>(initialSort);
  const [rating, setRating] = useState<number | null>(null);
  const [withMedia, setWithMedia] = useState(false);
  const [verified, setVerified] = useState(false);
  const [items, setItems] = useState(initial.data);
  const [meta, setMeta] = useState(initial.meta);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();

  type Filters = {
    sort: StorefrontReviewSort;
    rating: number | null;
    withMedia: boolean;
    verified: boolean;
  };
  const current: Filters = { sort, rating, withMedia, verified };
  const fetchPage = (next: Filters & { page: number }) =>
    start(async () => {
      const r = await loadReviews({ handle, page_size: pageSize, ...next }).catch(() => null);
      if (!r) return setFailed(true);
      setFailed(false);
      setItems((cur) => (next.page === 1 ? r.data : [...cur, ...r.data]));
      setMeta(r.meta);
    });

  const change = (next: Partial<Filters>) => {
    const f = { ...current, ...next };
    setSort(f.sort);
    setRating(f.rating);
    setWithMedia(f.withMedia);
    setVerified(f.verified);
    fetchPage({ ...f, page: 1 });
  };
  const filtered = rating !== null || withMedia || verified;
  const chips = [
    summary.with_media > 0 && {
      label: "With photos",
      on: withMedia,
      toggle: () => change({ withMedia: !withMedia }),
    },
    summary.verified > 0 &&
      options.showVerified && {
        label: "Verified buyers",
        on: verified,
        toggle: () => change({ verified: !verified }),
      },
  ].filter((c): c is { label: string; on: boolean; toggle: () => void } => Boolean(c));

  const photos = showPhotos
    ? initial.data.flatMap((r) => r.media.map((m) => ({ ...m, by: r.author_name }))).slice(0, 10)
    : [];
  const showDate = reviewDateFormatter(locale, dateFormat);

  return (
    <div className="grid gap-10 md:grid-cols-[minmax(0,18rem)_minmax(0,1fr)] md:gap-14">
      <div className="flex flex-col gap-4">
        <Summary summary={summary} />
        {showBreakdown && (
          <Breakdown
            summary={summary}
            active={rating}
            onPick={(n) => change({ rating: rating === n ? null : n })}
          />
        )}
        {options.showAnswers && <AnswersSummary attributes={summary.attributes} />}
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        {photos.length > 0 && (
          <div>
            <h3 className="mb-3 font-body text-sm font-semibold">From customers</h3>
            <ul className="flex gap-2 overflow-x-auto pb-1" aria-label="Customer photos and videos">
              {photos.map((p, i) => (
                <li key={`${p.url}-${i}`} className="shrink-0">
                  <MediaThumb
                    m={p}
                    by={p.by}
                    className="size-20 rounded-[var(--sf-card-radius)] border border-line object-cover"
                  />
                </li>
              ))}
            </ul>
          </div>
        )}

        {chips.length > 0 && (
          <div role="group" aria-label="Filter reviews" className="flex flex-wrap gap-2">
            {chips.map((c) => (
              <button
                key={c.label}
                type="button"
                aria-pressed={c.on}
                onClick={c.toggle}
                className={`rounded-full border px-3 py-1.5 text-sm ${
                  c.on ? "border-ink bg-ink text-bg" : "border-line hover:border-current"
                }`}
              >
                {c.label}
              </button>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <p className="text-sm text-muted" aria-live="polite">
            {describe(meta.total, rating, withMedia, verified)}
            {filtered && (
              <button
                type="button"
                onClick={() => change({ rating: null, withMedia: false, verified: false })}
                className="sf-link ml-2"
              >
                Show all
              </button>
            )}
          </p>
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted">Sort by</span>
            <select
              className="sf-field sf-select w-auto"
              value={sort}
              onChange={(e) => change({ sort: e.target.value as StorefrontReviewSort })}
            >
              {STOREFRONT_REVIEW_SORTS.map((v) => (
                <option key={v} value={v}>
                  {STOREFRONT_REVIEW_SORT_LABELS[v]}
                </option>
              ))}
            </select>
          </label>
        </div>

        <ul
          aria-label="Reviews"
          aria-busy={pending || undefined}
          className={`flex flex-col divide-y divide-line ${pending ? "opacity-60" : ""}`}
        >
          {items.map((r) => (
            <ReviewItem
              key={r.id}
              review={r}
              storeName={storeName}
              showDate={showDate}
              options={options}
            />
          ))}
        </ul>
        {items.length === 0 && !pending && (
          <p className="text-sm text-muted">No reviews match yet.</p>
        )}
        {failed && (
          <p role="alert" className="text-sm text-error">
            Couldn’t load reviews. Please try again.
          </p>
        )}
        {meta.page < meta.total_pages && (
          <button
            type="button"
            className="sf-button self-center"
            disabled={pending}
            onClick={() => fetchPage({ ...current, page: meta.page + 1 })}
          >
            {pending ? "Loading…" : "Show more reviews"}
          </button>
        )}
      </div>
    </div>
  );
}

/** "12 reviews", "3 reviews with 5 stars, with photos, by verified buyers". */
function describe(total: number, rating: number | null, media: boolean, verified: boolean) {
  const parts = [
    rating !== null && `with ${rating} star${rating === 1 ? "" : "s"}`,
    media && "with photos",
    verified && "by verified buyers",
  ].filter(Boolean);
  return parts.length ? `${reviewCount(total)} ${parts.join(", ")}` : reviewCount(total);
}

function Summary({ summary }: { summary: StorefrontRatingSummary }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-baseline gap-2">
        <span className="font-heading text-5xl">
          {formatRating(Math.round(summary.average * 10) / 10)}
        </span>
        <span className="text-sm text-muted">out of 5</span>
        {ratingWord(summary.average, summary.count) && (
          <span className="text-sm font-semibold">
            {ratingWord(summary.average, summary.count)}
          </span>
        )}
      </p>
      <Stars rating={summary.average} size={20} />
      <p className="text-sm text-muted">Based on {reviewCount(summary.count)}</p>
    </div>
  );
}

function Breakdown({
  summary,
  active,
  onPick,
}: {
  summary: StorefrontRatingSummary;
  active: number | null;
  onPick: (n: number) => void;
}) {
  const max = Math.max(1, ...summary.by_rating);
  return (
    <ul aria-label="Filter by stars" className="flex flex-col gap-1">
      {[5, 4, 3, 2, 1].map((n) => {
        const count = summary.by_rating[n - 1]!;
        return (
          <li key={n}>
            <button
              type="button"
              aria-pressed={active === n}
              disabled={count === 0}
              onClick={() => onPick(n)}
              className={`flex w-full items-center gap-3 rounded px-1 py-1 text-sm transition-colors enabled:hover:bg-surface disabled:opacity-60 ${active === n ? "bg-surface font-semibold" : ""}`}
            >
              <span aria-hidden className="w-6 shrink-0 text-left">
                {n}★
              </span>
              <span className="sr-only">
                {n} star{n === 1 ? "" : "s"},{" "}
              </span>
              <span aria-hidden className="h-2 flex-1 overflow-hidden rounded-full bg-line">
                <span
                  className="block h-full rounded-full bg-accent"
                  style={{ width: `${(count / max) * 100}%` }}
                />
              </span>
              <span className="w-8 shrink-0 text-right tabular-nums text-muted">
                {count}
                <span className="sr-only"> review{count === 1 ? "" : "s"}</span>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function ReviewItem({
  review: r,
  storeName,
  showDate,
  options,
}: {
  review: AnyReview;
  storeName: string;
  showDate: (iso: string) => string;
  options: ReviewListOptions;
}) {
  return (
    <li className="flex flex-col gap-2 py-6 first:pt-0">
      <article aria-label={`Review by ${r.author_name}`} className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Stars rating={r.rating} size={15} />
          {r.featured && (
            <span className="rounded-full bg-surface px-2 py-0.5 text-xs text-muted">
              Top review
            </span>
          )}
        </div>
        {r.title && <h3 className="font-body text-base font-semibold">{r.title}</h3>}
        {r.body && <p className="whitespace-pre-line text-sm leading-relaxed">{r.body}</p>}
        {options.showAnswers && <ReviewAnswers answers={r.answers} />}
        {r.media.length > 0 && (
          <ul
            className="flex flex-wrap gap-2"
            aria-label={`Photos and video from ${r.author_name}`}
          >
            {r.media.map((m, i) => (
              <li key={`${m.url}-${i}`}>
                <MediaThumb
                  m={m}
                  by={r.author_name}
                  className="size-16 rounded border border-line object-cover"
                />
              </li>
            ))}
          </ul>
        )}
        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted">
          <span className="font-semibold text-ink">{r.author_name}</span>
          {r.verified && options.showVerified && (
            <span className="inline-flex items-center gap-1 text-ink">
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
              >
                <path d="M20 6L9 17l-5-5" />
              </svg>
              Verified buyer
            </span>
          )}
          {options.showDates && (
            <>
              <span aria-hidden>·</span>
              <time dateTime={r.submitted_at} suppressHydrationWarning>
                {showDate(r.submitted_at)}
              </time>
            </>
          )}
          {r.variant_title && (
            <>
              <span aria-hidden>·</span>
              <span>{r.variant_title}</span>
            </>
          )}
        </p>
        {r.product && (
          <Link
            href={`/products/${r.product.handle}`}
            className="flex items-center gap-2 self-start text-sm hover:underline"
          >
            {r.product.image_url && (
              <img
                src={r.product.image_url}
                alt=""
                loading="lazy"
                className="size-8 shrink-0 rounded object-cover"
              />
            )}
            <span>
              <span className="sr-only">Review of </span>
              {r.product.title}
            </span>
          </Link>
        )}
        {r.reply && (
          <div className="mt-2 rounded-[var(--sf-card-radius)] bg-surface px-4 py-3 text-sm">
            <p className="font-semibold">Reply from {storeName}</p>
            <p className="mt-1 whitespace-pre-line text-muted">{r.reply.body}</p>
          </div>
        )}
        {options.showHelpful && <ReviewActions id={r.id} helpful={r.helpful_count} />}
      </article>
    </li>
  );
}
