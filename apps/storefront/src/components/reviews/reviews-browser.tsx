"use client";

import { useRef, useState, useTransition } from "react";
import type {
  StorefrontProductReviews,
  StorefrontRatingSummary,
  StorefrontReview,
  StorefrontReviewSort,
} from "@cartforge/types";
import { loadReviews } from "@/app/actions/reviews";
import { Stars, formatRating, reviewCount } from "./stars";

const SORTS: { value: StorefrontReviewSort; label: string }[] = [
  { value: "newest", label: "Most recent" },
  { value: "highest", label: "Highest rated" },
  { value: "lowest", label: "Lowest rated" },
  { value: "with_photos", label: "With photos or video" },
];

/**
 * Product reviews: summary with a bar per star rating (each filters the list),
 * customers' photos, sort, and "Load more". The first page arrives with the page.
 */
export function ReviewsBrowser({
  handle,
  initial,
  pageSize,
  storeName,
  locale,
  showBreakdown,
  showPhotos,
}: {
  handle: string;
  initial: StorefrontProductReviews;
  pageSize: number;
  storeName: string;
  locale: string;
  showBreakdown: boolean;
  showPhotos: boolean;
}) {
  const [sort, setSort] = useState<StorefrontReviewSort>("newest");
  const [rating, setRating] = useState<number | null>(null);
  const [items, setItems] = useState(initial.data);
  const [meta, setMeta] = useState(initial.meta);
  const [failed, setFailed] = useState(false);
  const [pending, start] = useTransition();
  const summary = initial.summary;

  const fetchPage = (next: { sort: StorefrontReviewSort; rating: number | null; page: number }) =>
    start(async () => {
      const r = await loadReviews({ handle, page_size: pageSize, ...next }).catch(() => null);
      if (!r) return setFailed(true);
      setFailed(false);
      setItems((cur) => (next.page === 1 ? r.data : [...cur, ...r.data]));
      setMeta(r.meta);
    });

  const change = (next: { sort?: StorefrontReviewSort; rating?: number | null }) => {
    const s = next.sort ?? sort;
    const r = next.rating !== undefined ? next.rating : rating;
    setSort(s);
    setRating(r);
    fetchPage({ sort: s, rating: r, page: 1 });
  };

  const photos = showPhotos
    ? initial.data.flatMap((r) => r.media.map((m) => ({ ...m, by: r.author_name }))).slice(0, 10)
    : [];
  const dateFmt = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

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

        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
          <p className="text-sm text-muted" aria-live="polite">
            {rating
              ? `${reviewCount(meta.total)} with ${rating} star${rating === 1 ? "" : "s"}`
              : reviewCount(meta.total)}
            {rating && (
              <button
                type="button"
                onClick={() => change({ rating: null })}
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
              {SORTS.map((s) => (
                <option key={s.value} value={s.value}>
                  {s.label}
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
            <ReviewItem key={r.id} review={r} storeName={storeName} dateFmt={dateFmt} />
          ))}
        </ul>
        {items.length === 0 && !pending && (
          <p className="text-sm text-muted">No reviews with {rating} stars yet.</p>
        )}
        {failed && (
          <p role="alert" className="text-sm text-sale">
            Couldn’t load reviews. Please try again.
          </p>
        )}
        {meta.page < meta.total_pages && (
          <button
            type="button"
            className="sf-button self-center"
            disabled={pending}
            onClick={() => fetchPage({ sort, rating, page: meta.page + 1 })}
          >
            {pending ? "Loading…" : "Show more reviews"}
          </button>
        )}
      </div>
    </div>
  );
}

function Summary({ summary }: { summary: StorefrontRatingSummary }) {
  return (
    <div className="flex flex-col gap-2">
      <p className="flex items-baseline gap-2">
        <span className="font-heading text-5xl">
          {formatRating(Math.round(summary.average * 10) / 10)}
        </span>
        <span className="text-sm text-muted">out of 5</span>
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
  dateFmt,
}: {
  review: StorefrontReview;
  storeName: string;
  dateFmt: Intl.DateTimeFormat;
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
          {r.verified && (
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
          <span aria-hidden>·</span>
          <time dateTime={r.submitted_at}>{dateFmt.format(new Date(r.submitted_at))}</time>
          {r.variant_title && (
            <>
              <span aria-hidden>·</span>
              <span>{r.variant_title}</span>
            </>
          )}
        </p>
        {r.reply && (
          <div className="mt-2 rounded-[var(--sf-card-radius)] bg-surface px-4 py-3 text-sm">
            <p className="font-semibold">Reply from {storeName}</p>
            <p className="mt-1 whitespace-pre-line text-muted">{r.reply.body}</p>
          </div>
        )}
      </article>
    </li>
  );
}

type ReviewMedia = StorefrontReview["media"][number];

/** A photo (opens full size) or a video (plays in a dialog over the page). */
function MediaThumb({ m, by, className }: { m: ReviewMedia; by: string; className: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const img = (
    <img
      src={m.thumbnail_url ?? m.url}
      alt={m.alt ?? (m.video_url ? `Video from ${by}` : `Photo from ${by}`)}
      loading="lazy"
      className={className}
    />
  );
  if (!m.video_url)
    return (
      <a href={m.url} target="_blank" rel="noreferrer" className="block">
        {img}
      </a>
    );
  return (
    <>
      <button
        type="button"
        className="relative block"
        aria-label={`Play video from ${by}`}
        onClick={() => {
          dialog.current?.showModal();
          void player.current?.play().catch(() => {});
        }}
      >
        {img}
        <span
          aria-hidden
          className="absolute inset-0 grid place-items-center text-xl text-white drop-shadow"
        >
          ▶
        </span>
      </button>
      <dialog
        ref={dialog}
        aria-label={`Video from ${by}`}
        className="m-auto w-[min(56rem,92vw)] rounded-[var(--sf-card-radius)] bg-bg p-0 backdrop:bg-black/70"
        onClose={() => player.current?.pause()}
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
      >
        <video
          ref={player}
          src={m.video_url}
          poster={m.url}
          controls
          playsInline
          preload="none"
          className="block max-h-[80vh] w-full bg-black"
        />
        <form method="dialog" className="flex justify-end p-2">
          <button type="submit" className="sf-button" data-variant="outline">
            Close
          </button>
        </form>
      </dialog>
    </>
  );
}
