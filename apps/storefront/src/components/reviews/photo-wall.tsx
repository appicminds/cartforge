"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type { StorefrontFeaturedReview, StorefrontReview } from "@cartforge/types";
import { Stars } from "./stars";

type Item = { media: StorefrontReview["media"][number]; review: StorefrontFeaturedReview };

/**
 * Customer photos and videos from reviews. Each opens a viewer with the photo or video
 * and its review (stars, words, name, product), with previous and next.
 */
export function PhotoWall({ items, variant }: { items: Item[]; variant: "grid" | "cover" }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const player = useRef<HTMLVideoElement>(null);
  const [at, setAt] = useState(0);
  const cur = items[at];
  const open = (i: number) => {
    setAt(i);
    dialog.current?.showModal();
  };
  const go = (d: number) => {
    player.current?.pause();
    setAt((i) => (i + d + items.length) % items.length);
  };
  const label = (it: Item) =>
    `${it.media.video_url ? "Video" : "Photo"} from ${it.review.author_name}${it.review.product ? `, ${it.review.product.title}` : ""}`;

  return (
    <>
      <ul
        aria-label={variant === "grid" ? "Customer photos and videos" : undefined}
        className={
          variant === "grid" ? "grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-6" : "contents"
        }
      >
        {items.map((it, i) => (
          <li key={`${it.review.id}-${i}`} className={variant === "cover" ? "list-none" : ""}>
            <button
              type="button"
              className="relative block w-full"
              aria-label={`Open ${label(it)}`}
              onClick={() => open(i)}
            >
              <img
                src={it.media.thumbnail_url ?? it.media.url}
                alt=""
                loading="lazy"
                className={`aspect-square w-full object-cover ${variant === "grid" ? "rounded-[var(--sf-card-radius)]" : ""}`}
              />
              {it.media.video_url && (
                <span
                  aria-hidden
                  className="absolute inset-0 grid place-items-center text-2xl text-white drop-shadow"
                >
                  ▶
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <dialog
        ref={dialog}
        aria-label={cur ? label(cur) : "Customer photo"}
        className="m-auto w-[min(60rem,94vw)] rounded-[var(--sf-card-radius)] bg-bg p-0 text-ink backdrop:bg-black/70"
        onClose={() => player.current?.pause()}
        onClick={(e) => e.target === e.currentTarget && dialog.current?.close()}
        onKeyDown={(e) => {
          if (items.length < 2) return;
          if (e.key === "ArrowRight") go(1);
          if (e.key === "ArrowLeft") go(-1);
        }}
      >
        {cur && (
          <div className="grid md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="bg-black">
              {cur.media.video_url ? (
                <video
                  key={cur.media.video_url}
                  ref={player}
                  src={cur.media.video_url}
                  poster={cur.media.url}
                  controls
                  playsInline
                  preload="none"
                  className="block max-h-[75vh] w-full"
                />
              ) : (
                <img
                  src={cur.media.url}
                  alt={cur.media.alt ?? label(cur)}
                  className="block max-h-[75vh] w-full object-contain"
                />
              )}
            </div>
            <div className="flex flex-col gap-3 p-5">
              <Stars rating={cur.review.rating} />
              {cur.review.title && <p className="font-semibold">{cur.review.title}</p>}
              {cur.review.body && (
                <p className="max-h-60 overflow-y-auto whitespace-pre-line text-sm leading-relaxed">
                  {cur.review.body}
                </p>
              )}
              <p className="text-sm">
                <span className="font-semibold">{cur.review.author_name}</span>
                {cur.review.verified && <span className="text-muted"> · Verified buyer</span>}
              </p>
              {cur.review.product && (
                <Link href={`/products/${cur.review.product.handle}`} className="sf-link text-sm">
                  See {cur.review.product.title}
                </Link>
              )}
              <div className="mt-auto flex flex-wrap gap-2 pt-2">
                {items.length > 1 && (
                  <>
                    <button
                      type="button"
                      className="sf-button"
                      data-variant="outline"
                      onClick={() => go(-1)}
                    >
                      Previous
                    </button>
                    <button
                      type="button"
                      className="sf-button"
                      data-variant="outline"
                      onClick={() => go(1)}
                    >
                      Next
                    </button>
                  </>
                )}
                <form method="dialog">
                  <button type="submit" className="sf-button">
                    Close
                  </button>
                </form>
              </div>
            </div>
          </div>
        )}
      </dialog>
    </>
  );
}
