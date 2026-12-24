"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { StorefrontFeaturedReview } from "@cartforge/types";
import { Stars } from "./stars";

const CLOSED = "sf-review-popup-closed";

/**
 * Review popup: after a few seconds a small card with a review comes in at the bottom
 * corner, then the next one, up to five. It never takes focus or covers the page, stops
 * while pointed at, and stays away for the visit once closed.
 */
export function ReviewPopup({
  reviews,
  delaySeconds,
  showProduct,
  onProductPages,
}: {
  reviews: StorefrontFeaturedReview[];
  delaySeconds: number;
  showProduct: boolean;
  onProductPages: boolean;
}) {
  const path = usePathname();
  const [at, setAt] = useState<number | null>(null);
  const [held, setHeld] = useState(false);
  const [open, setOpen] = useState(false);
  const skip =
    (!onProductPages && path.startsWith("/products/")) ||
    path.startsWith("/checkout") ||
    path.startsWith("/cart");

  useEffect(() => {
    if (skip) return;
    try {
      if (sessionStorage.getItem(CLOSED)) return;
    } catch {
      // Storage blocked: still show it.
    }
    const t = setTimeout(() => setAt(0), delaySeconds * 1000);
    return () => clearTimeout(t);
  }, [skip, delaySeconds]);

  useEffect(() => {
    if (at === null || held || open) return;
    const t = setTimeout(
      () => setAt((i) => (i === null || i + 1 >= reviews.length ? null : i + 1)),
      8000,
    );
    return () => clearTimeout(t);
  }, [at, held, open, reviews.length]);

  if (skip || at === null) return null;
  const r = reviews[at]!;
  const close = () => {
    setAt(null);
    try {
      sessionStorage.setItem(CLOSED, "1");
    } catch {
      // ignore
    }
  };
  return (
    <aside
      aria-label="A customer review"
      className="sf-reviews fixed bottom-4 left-4 z-40 w-[min(22rem,calc(100vw-2rem))] rounded-[var(--sf-card-radius)] border border-line bg-bg p-4 text-ink shadow-lg motion-safe:animate-[sf-pop_.3s_ease-out]"
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)}
      onBlur={() => setHeld(false)}
    >
      <button
        type="button"
        onClick={close}
        aria-label="Close review popup"
        className="absolute right-2 top-2 grid size-8 place-items-center rounded-full text-lg text-muted hover:bg-surface"
      >
        ×
      </button>
      <div className="flex flex-col gap-2 pr-6">
        <Stars rating={r.rating} size={15} />
        <p className="text-sm">
          <span className="font-semibold">{r.author_name}</span>
          {r.verified && <span className="text-muted"> · Verified buyer</span>}
        </p>
        {r.body && (
          <p
            className={`text-sm leading-relaxed ${open ? "max-h-48 overflow-y-auto" : "line-clamp-3"}`}
          >
            “{r.body}”
          </p>
        )}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          {r.body.length > 120 && (
            <button type="button" className="sf-link" onClick={() => setOpen((o) => !o)}>
              {open ? "Show less" : "Read more"}
            </button>
          )}
          {showProduct && (
            <Link href={`/products/${r.product.handle}`} className="sf-link">
              See {r.product.title}
            </Link>
          )}
        </div>
      </div>
    </aside>
  );
}
