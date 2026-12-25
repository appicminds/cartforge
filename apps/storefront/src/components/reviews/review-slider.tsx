"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { StorefrontFeaturedReview } from "@cartforge/types";
import { Stars } from "./stars";

/**
 * Reviews carousel → "One large review at a time": previous and next, and (when the
 * merchant turned it on) a new review every 5 seconds, with Pause. It stops while the
 * shopper points at it or tabs into it, and for people who prefer less motion.
 */
export function ReviewSlider({
  reviews,
  showProduct,
  autoplay,
}: {
  reviews: StorefrontFeaturedReview[];
  showProduct: boolean;
  autoplay: boolean;
}) {
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(autoplay);
  const [held, setHeld] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const r = reviews[at]!;
  const go = (d: number) => setAt((i) => (i + d + reviews.length) % reviews.length);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) setPlaying(false);
  }, []);
  useEffect(() => {
    if (!playing || held || reviews.length < 2) return;
    const t = setTimeout(() => go(1), 5000);
    return () => clearTimeout(t);
  });

  return (
    <div
      ref={box}
      role="group"
      aria-roledescription="carousel"
      aria-label="Customer reviews"
      className="mx-auto flex max-w-3xl flex-col items-center gap-5 text-center"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={(e) => !box.current?.contains(e.relatedTarget as Node) && setHeld(false)}
    >
      <div
        aria-live={playing && !held ? "off" : "polite"}
        aria-roledescription="slide"
        aria-label={`${at + 1} of ${reviews.length}`}
        className="flex flex-col items-center gap-4"
      >
        <Stars rating={r.rating} size={22} />
        {r.title && <p className="font-heading text-xl">{r.title}</p>}
        {r.body && (
          <blockquote className="line-clamp-6 text-lg leading-relaxed">“{r.body}”</blockquote>
        )}
        <p className="text-sm">
          <span className="font-semibold">{r.author_name}</span>
          {r.verified && <span className="text-muted"> · Verified buyer</span>}
        </p>
        {showProduct && (
          <Link href={`/products/${r.product.handle}`} className="sf-link text-sm">
            {r.product.title}
          </Link>
        )}
      </div>
      {reviews.length > 1 && (
        <div className="flex items-center gap-2">
          <button
            type="button"
            className="sf-button"
            data-variant="outline"
            aria-label="Previous review"
            onClick={() => go(-1)}
          >
            ←
          </button>
          {autoplay && (
            <button
              type="button"
              className="sf-button"
              data-variant="outline"
              onClick={() => setPlaying((p) => !p)}
            >
              {playing ? "Pause" : "Play"}
            </button>
          )}
          <button
            type="button"
            className="sf-button"
            data-variant="outline"
            aria-label="Next review"
            onClick={() => go(1)}
          >
            →
          </button>
        </div>
      )}
    </div>
  );
}
