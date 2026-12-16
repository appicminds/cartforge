"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { loadNewArrivals } from "@/app/actions/products";

/**
 * New arrivals with "Load more products as shoppers scroll": the first cards
 * come from the server; when the end of the grid comes near, the next page is
 * added to the same grid, until `max` products or the catalog's end. A button
 * stays as a fallback (and for keyboard users, who don't scroll by wheel).
 */
export function LoadMoreGrid({
  className,
  children,
  shown,
  pageSize,
  max,
  hasMore: initialMore,
  locale,
}: {
  className: string;
  /** The server-rendered first page of cards. */
  children: ReactNode;
  shown: number;
  pageSize: number;
  max: number;
  hasMore: boolean;
  locale?: string;
}) {
  const [pages, setPages] = useState<ReactNode[]>([]);
  const [count, setCount] = useState(shown);
  const [more, setMore] = useState(initialMore && shown < max);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const loading = useRef(false);
  const end = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    if (loading.current || !more) return;
    loading.current = true;
    setBusy(true);
    setFailed(false);
    try {
      const r = await loadNewArrivals({
        page: pages.length + 2,
        page_size: pageSize,
        take: Math.min(pageSize, max - count),
        locale,
      });
      if (!r) throw new Error("Could not load products");
      setPages((p) => [...p, r.cards]);
      const next = count + r.count;
      setCount(next);
      setMore(r.hasMore && r.count > 0 && next < max);
    } catch {
      setFailed(true);
    } finally {
      loading.current = false;
      setBusy(false);
    }
  }, [more, pages.length, pageSize, max, count, locale]);

  useEffect(() => {
    const el = end.current;
    if (!el || !more || failed) return;
    // Start a little before the end comes into view, so new cards are ready in time.
    const io = new IntersectionObserver(([e]) => e?.isIntersecting && void load(), {
      rootMargin: "0px 0px 600px 0px",
    });
    io.observe(el);
    return () => io.disconnect();
  }, [more, failed, load]);

  return (
    <>
      <ul className={className} aria-busy={busy || undefined}>
        {children}
        {pages.map((p, i) => (
          <Fragment key={i}>{p}</Fragment>
        ))}
      </ul>
      <div
        ref={end}
        className={more ? "mt-10 flex min-h-10 justify-center" : ""}
        aria-live="polite"
      >
        {more &&
          (busy ? (
            <p className="text-sm text-muted">Loading more products…</p>
          ) : (
            <button
              type="button"
              onClick={() => void load()}
              className="sf-button"
              data-variant="outline"
            >
              {failed ? "Try again" : "Load more"}
            </button>
          ))}
      </div>
    </>
  );
}
