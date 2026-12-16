"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";

/**
 * The Category list's row. As a grid it just lays the tiles out; as a sliding
 * row (always, or on mobile only — the CSS decides, see .sf-cat-track) it
 * scrolls sideways, and moves on by itself only while the tiles don't all fit.
 * Auto-scroll stops while a shopper touches, hovers or focuses the row, while
 * it is off screen, and for shoppers who ask for reduced motion.
 */
export function CategoryTrack({
  items,
  layout,
  perRow,
  autoplay,
  seconds,
  arrows,
  label,
}: {
  items: { key: string; node: ReactNode }[];
  layout: "grid" | "slider" | "mobile_slider";
  /** Tiles per row on mobile, tablet and desktop (fractions show a peek of the next one). */
  perRow: { m: number; t: number; d: number };
  autoplay: boolean;
  seconds: number;
  /** Previous / next buttons (desktop only; mobile swipes). */
  arrows: boolean;
  label: string;
}) {
  const ref = useRef<HTMLUListElement>(null);
  const [overflow, setOverflow] = useState(false);
  const [atStart, setAtStart] = useState(true);
  const [atEnd, setAtEnd] = useState(false);
  const paused = useRef(false);
  const visible = useRef(true);

  /** Sliding only when the row actually scrolls (the layout may be a grid at this width). */
  const measure = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    const scrolls = getComputedStyle(el).display === "flex" && el.scrollWidth > el.clientWidth + 2;
    setOverflow(scrolls);
    setAtStart(el.scrollLeft <= 2);
    setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 2);
  }, []);

  useEffect(() => {
    const el = ref.current;
    if (!el || layout === "grid") return;
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const io = new IntersectionObserver(([e]) => (visible.current = !!e?.isIntersecting));
    io.observe(el);
    el.addEventListener("scroll", measure, { passive: true });
    return () => {
      ro.disconnect();
      io.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [layout, measure]);

  const step = useCallback((dir: 1 | -1) => {
    const el = ref.current;
    const first = el?.firstElementChild as HTMLElement | null;
    if (!el || !first) return;
    const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
    const by = first.offsetWidth + gap;
    const end = el.scrollWidth - el.clientWidth;
    if (dir === 1 && el.scrollLeft >= end - 2) el.scrollTo({ left: 0, behavior: "smooth" });
    else el.scrollBy({ left: dir * by, behavior: "smooth" });
  }, []);

  useEffect(() => {
    if (!autoplay || !overflow) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => {
      if (!paused.current && visible.current && !document.hidden) step(1);
    }, seconds * 1000);
    return () => window.clearInterval(t);
  }, [autoplay, overflow, seconds, step]);

  // After a touch, wait a moment before moving again so a swipe isn't undone.
  const resume = useRef<number | undefined>(undefined);
  const pause = () => {
    window.clearTimeout(resume.current);
    paused.current = true;
  };
  const unpause = (delay = 0) => {
    window.clearTimeout(resume.current);
    resume.current = window.setTimeout(() => (paused.current = false), delay);
  };
  useEffect(() => () => window.clearTimeout(resume.current), []);

  const style = { "--m": perRow.m, "--t": perRow.t, "--d": perRow.d } as CSSProperties;
  const arrow =
    "absolute top-1/2 z-10 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/90 text-xl text-black shadow transition-opacity hover:bg-white disabled:pointer-events-none disabled:opacity-0 md:flex";

  return (
    <div
      className="relative"
      role={overflow ? "region" : undefined}
      aria-roledescription={overflow ? "carousel" : undefined}
      aria-label={overflow ? label : undefined}
      onMouseEnter={pause}
      onMouseLeave={() => unpause()}
      onFocus={pause}
      onBlur={() => unpause()}
      onTouchStart={pause}
      onTouchEnd={() => unpause(4000)}
    >
      <ul ref={ref} className="sf-cat-track" data-layout={layout} style={style}>
        {items.map((i) => (
          <li key={i.key} className="min-w-0">
            {i.node}
          </li>
        ))}
      </ul>
      {overflow && arrows && (
        <>
          <button
            type="button"
            onClick={() => step(-1)}
            disabled={atStart}
            className={`${arrow} -left-3`}
          >
            <span aria-hidden>‹</span>
            <span className="sr-only">Previous categories</span>
          </button>
          <button
            type="button"
            onClick={() => step(1)}
            disabled={atEnd && !autoplay}
            className={`${arrow} -right-3`}
          >
            <span aria-hidden>›</span>
            <span className="sr-only">Next categories</span>
          </button>
        </>
      )}
    </div>
  );
}
