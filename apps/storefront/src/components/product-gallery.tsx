"use client";

import type { StorefrontImage } from "@cartforge/types";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type PointerEvent as RPointerEvent,
  type ReactNode,
  type WheelEvent as RWheelEvent,
} from "react";
import { createPortal } from "react-dom";

export interface GalleryOptions {
  /** "large": four bigger thumbnails in a row. */
  thumbnails: "small" | "large";
  /** Photo descriptions (alt text) on the thumbnails. */
  labels: boolean;
  saleBadge: boolean;
  /** Comma-separated product tags to show on the photo (first match). */
  badgeTags: string;
  /** Caption from a "caption:" tag. */
  caption: boolean;
  /** Swipe between photos (phones), with a counter and dots. */
  swipe: boolean;
  /** Tap a photo to open it full screen, with pinch and double-tap zoom. */
  zoom: boolean;
}

export const DEFAULT_GALLERY: GalleryOptions = {
  thumbnails: "small",
  labels: false,
  saleBadge: false,
  badgeTags: "",
  caption: false,
  swipe: true,
  zoom: true,
};

const srcSet = (img: StorefrontImage) =>
  [img.medium_url && `${img.medium_url} 600w`, img.large_url && `${img.large_url} 1200w`]
    .filter(Boolean)
    .join(", ") || undefined;

function PlayBadge() {
  return (
    <span aria-hidden className="absolute inset-0 flex items-center justify-center bg-black/20">
      <span className="flex size-7 items-center justify-center rounded-full bg-white/90 text-black">
        <svg viewBox="0 0 24 24" className="ml-0.5 size-3.5 fill-current">
          <path d="M8 5v14l11-7z" />
        </svg>
      </span>
    </span>
  );
}

function Media({
  img,
  title,
  index,
  active,
  eager,
}: {
  img: StorefrontImage;
  title: string;
  index: number;
  active: boolean;
  eager: boolean;
}) {
  if (img.video)
    return (
      // No type attribute: Chrome plays H.264 .mov files but skips a "video/quicktime" source.
      <video
        src={img.video.url}
        poster={img.large_url ?? img.url}
        controls
        playsInline
        muted
        loop
        // Started by the shopper choosing it, not on page load (saves their data).
        autoPlay={active && index !== 0}
        preload={active ? "metadata" : "none"}
        width={img.width ?? undefined}
        height={img.height ?? undefined}
        aria-label={img.alt ?? `${title} video`}
        className="h-auto max-h-[80vh] w-full bg-black object-contain"
      />
    );
  return (
    <img
      src={img.large_url ?? img.url}
      srcSet={srcSet(img)}
      sizes="(min-width: 1024px) 55vw, 100vw"
      alt={img.alt ?? title}
      width={img.width ?? undefined}
      height={img.height ?? undefined}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={index === 0 ? "high" : undefined}
      draggable={false}
      className="h-auto w-full object-contain"
    />
  );
}

export function Gallery({
  images,
  active,
  onSelect,
  title,
  options = DEFAULT_GALLERY,
  badge,
  discount,
  caption,
}: {
  images: StorefrontImage[];
  active: number;
  onSelect: (i: number) => void;
  title: string;
  options?: GalleryOptions;
  /** e.g. "Bestseller" */
  badge?: string;
  /** Percent off, shown as −55% */
  discount?: number | null;
  caption?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const [zoomAt, setZoomAt] = useState<number | null>(null);
  const swipe = options.swipe && images.length > 1;
  // Set while the shopper swipes, so the "scroll to the active photo" effect doesn't fight them.
  const fromScroll = useRef(false);

  // A thumbnail or variant picked elsewhere: bring that photo into view.
  useEffect(() => {
    const el = track.current;
    if (!swipe || !el) return;
    if (fromScroll.current) {
      fromScroll.current = false;
      return;
    }
    const left = active * el.clientWidth;
    if (Math.abs(el.scrollLeft - left) > 2)
      el.scrollTo({
        left,
        behavior: Math.abs(el.scrollLeft - left) > el.clientWidth * 1.5 ? "auto" : "smooth",
      });
  }, [active, swipe]);

  // Swiping: the photo that is mostly in view becomes the active one.
  useEffect(() => {
    const el = track.current;
    if (!swipe || !el) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    const onScroll = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        const i = Math.round(el.scrollLeft / Math.max(1, el.clientWidth));
        if (i !== active && i >= 0 && i < images.length) {
          fromScroll.current = true;
          onSelect(i);
        }
      }, 60);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      clearTimeout(t);
      el.removeEventListener("scroll", onScroll);
    };
  }, [swipe, active, images.length, onSelect]);

  const img = images[active];
  if (!img) {
    return (
      <div className="sf-card-media flex items-center justify-center rounded-[var(--sf-card-radius)] text-muted">
        <span>No image</span>
      </div>
    );
  }
  const large = options.thumbnails === "large";
  const zoomable = (i: number) => options.zoom && !images[i]?.video;

  const overlays = (
    <>
      {badge && (
        <span className="pointer-events-none absolute left-3.5 top-3.5 z-10 rounded bg-white px-2.5 py-1 text-xs font-semibold text-[#1b1b1f]">
          {badge}
        </span>
      )}
      {discount ? (
        <span className="pointer-events-none absolute right-3.5 top-3.5 z-10 rounded bg-sale px-2.5 py-1 text-xs font-semibold text-white">
          −{discount}%
        </span>
      ) : null}
      {caption && !img.video && (
        <span className="pointer-events-none absolute bottom-3.5 left-3.5 z-10 rounded-full bg-[#1b1b1f]/80 px-3 py-1 text-xs text-white">
          {caption}
        </span>
      )}
      {images.length > 1 && (
        <span
          className="pointer-events-none absolute bottom-3.5 right-3.5 z-10 rounded-full bg-[#1b1b1f]/70 px-2.5 py-1 text-xs tabular-nums text-white"
          data-testid="gallery-counter"
        >
          {active + 1} / {images.length}
        </span>
      )}
      {zoomable(active) && (
        <span
          className={`pointer-events-none absolute right-3.5 z-10 hidden size-9 items-center justify-center rounded-full bg-white/85 text-[#1b1b1f] lg:flex ${discount ? "top-12" : "top-3.5"}`}
        >
          <svg
            aria-hidden
            viewBox="0 0 24 24"
            className="size-[18px]"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <circle cx="11" cy="11" r="6.5" />
            <path d="M20 20l-4-4M11 8.5v5M8.5 11h5" strokeLinecap="round" />
          </svg>
        </span>
      )}
    </>
  );

  const zoomButton = (i: number, children: ReactNode) =>
    zoomable(i) ? (
      <button
        type="button"
        onClick={() => setZoomAt(i)}
        className="block w-full cursor-zoom-in"
        aria-label={`Zoom image ${i + 1} of ${images.length}`}
      >
        {children}
      </button>
    ) : (
      children
    );

  return (
    <div className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-[var(--sf-card-radius)] bg-surface">
        {overlays}
        {swipe ? (
          <div
            ref={track}
            className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            aria-roledescription="carousel"
            aria-label={`${title} images`}
            data-testid="gallery-track"
          >
            {images.map((im, i) => (
              <div
                key={im.url}
                className="flex w-full shrink-0 snap-center snap-always items-center"
                aria-roledescription="slide"
                aria-label={`${i + 1} of ${images.length}`}
                aria-hidden={i !== active || undefined}
                inert={i !== active || undefined}
              >
                {zoomButton(
                  i,
                  <Media
                    img={im}
                    title={title}
                    index={i}
                    active={i === active}
                    eager={Math.abs(i - active) <= 1}
                  />,
                )}
              </div>
            ))}
          </div>
        ) : (
          zoomButton(
            active,
            <Media key={img.url} img={img} title={title} index={active} active eager />,
          )
        )}
      </div>

      {swipe && (
        <div className="flex justify-center gap-1.5 md:hidden" aria-hidden>
          {images.map((im, i) => (
            <span
              key={im.url}
              className={`h-1.5 rounded-full transition-all ${i === active ? "w-5 bg-ink" : "w-1.5 bg-line"}`}
            />
          ))}
        </div>
      )}

      {images.length > 1 && (
        <ul
          className={`${swipe ? "hidden md:grid" : "grid"} ${large ? "grid-cols-4 gap-2.5" : "grid-cols-5 gap-2"}`}
          aria-label="Product images"
        >
          {images.map((im, i) => (
            <li key={im.url}>
              <button
                type="button"
                onClick={() => onSelect(i)}
                aria-current={i === active ? "true" : undefined}
                className={`relative block w-full overflow-hidden rounded-[var(--sf-card-radius)] bg-surface ${i === active ? "border-2 border-ink" : large ? "border border-line hover:border-ink" : "border-2 border-transparent hover:border-line"}`}
              >
                <img
                  src={im.thumb_url ?? im.url}
                  alt=""
                  loading="lazy"
                  className="aspect-square w-full object-cover"
                />
                {im.video && <PlayBadge />}
                {options.labels && im.alt && (
                  <span
                    aria-hidden
                    className="absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] truncate rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-black"
                  >
                    {im.alt}
                  </span>
                )}
                <span className="sr-only">
                  Show {im.video ? "video" : "image"} {i + 1} of {images.length}
                  {im.alt ? `: ${im.alt}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {zoomAt !== null &&
        createPortal(
          <Lightbox
            images={images.filter((im) => !im.video)}
            start={images.filter((im) => !im.video).indexOf(images[zoomAt]!)}
            title={title}
            onClose={(shownImg) => {
              setZoomAt(null);
              const i = shownImg ? images.indexOf(shownImg) : -1;
              if (i >= 0 && i !== active) onSelect(i);
            }}
          />,
          document.body,
        )}
    </div>
  );
}

const MAX_SCALE = 4;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Full-screen photos. All gestures are handled here (touch-action: none), so the
 * page behind never scrolls: swipe left/right between photos, pinch or
 * double-tap to zoom, drag to look around a zoomed photo.
 */
function Lightbox({
  images,
  start,
  title,
  onClose,
}: {
  images: StorefrontImage[];
  start: number;
  title: string;
  onClose: (shown: StorefrontImage | undefined) => void;
}) {
  const [index, setIndex] = useState(Math.max(0, start));
  const [scale, setScale] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [dragX, setDragX] = useState(0);
  const [animate, setAnimate] = useState(false);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    startDist: number;
    startScale: number;
    startPos: { x: number; y: number };
    startMid: { x: number; y: number };
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const lastTap = useRef(0);
  const stage = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  const close = useCallback(() => onClose(images[index]), [onClose, images, index]);

  const go = useCallback(
    (i: number) => {
      const next = clamp(i, 0, images.length - 1);
      setAnimate(true);
      setIndex(next);
      setScale(1);
      setPos({ x: 0, y: 0 });
      setDragX(0);
    },
    [images.length],
  );

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeBtn.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight") go(index + 1);
      else if (e.key === "ArrowLeft") go(index - 1);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [close, go, index]);

  /** Keeps a zoomed photo from being dragged off screen. */
  const bound = (p: { x: number; y: number }, s: number) => {
    const el = stage.current;
    if (!el || s <= 1) return { x: 0, y: 0 };
    const maxX = ((s - 1) * el.clientWidth) / 2;
    const maxY = ((s - 1) * el.clientHeight) / 2;
    return { x: clamp(p.x, -maxX, maxX), y: clamp(p.y, -maxY, maxY) };
  };

  /** Zoom to `s`, keeping the point (cx, cy) (relative to the stage centre) still. */
  const zoomTo = (s: number, cx: number, cy: number) => {
    const next = clamp(s, 1, MAX_SCALE);
    const k = next / scale;
    setAnimate(true);
    setScale(next);
    setPos(bound({ x: cx - (cx - pos.x) * k, y: cy - (cy - pos.y) * k }, next));
  };

  const centre = (x: number, y: number) => {
    const r = stage.current!.getBoundingClientRect();
    return { x: x - r.left - r.width / 2, y: y - r.top - r.height / 2 };
  };

  const onDown = (e: RPointerEvent) => {
    (e.target as Element).setPointerCapture?.(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setAnimate(false);
    const pts = [...pointers.current.values()];
    if (pts.length === 2) {
      const [a, b] = pts as [{ x: number; y: number }, { x: number; y: number }];
      gesture.current = {
        startDist: Math.hypot(a.x - b.x, a.y - b.y),
        startScale: scale,
        startPos: pos,
        startMid: centre((a.x + b.x) / 2, (a.y + b.y) / 2),
        startX: e.clientX,
        startY: e.clientY,
        moved: true,
      };
      setDragX(0);
    } else if (pts.length === 1) {
      gesture.current = {
        startDist: 0,
        startScale: scale,
        startPos: pos,
        startMid: { x: 0, y: 0 },
        startX: e.clientX,
        startY: e.clientY,
        moved: false,
      };
    }
  };

  const onMove = (e: RPointerEvent) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const pts = [...pointers.current.values()];
    if (pts.length >= 2 && g.startDist > 0) {
      const [a, b] = pts as [{ x: number; y: number }, { x: number; y: number }];
      const s = clamp(
        (g.startScale * Math.hypot(a.x - b.x, a.y - b.y)) / g.startDist,
        1,
        MAX_SCALE,
      );
      const mid = centre((a.x + b.x) / 2, (a.y + b.y) / 2);
      const k = s / g.startScale;
      setScale(s);
      setPos(
        bound(
          {
            x: mid.x - (g.startMid.x - g.startPos.x) * k,
            y: mid.y - (g.startMid.y - g.startPos.y) * k,
          },
          s,
        ),
      );
      return;
    }
    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) g.moved = true;
    if (scale > 1) setPos(bound({ x: g.startPos.x + dx, y: g.startPos.y + dy }, scale));
    else setDragX(dx);
  };

  const onUp = (e: RPointerEvent) => {
    const g = gesture.current;
    pointers.current.delete(e.pointerId);
    if (pointers.current.size > 0) {
      // One finger left after a pinch: carry on as a drag from here.
      const [p] = [...pointers.current.values()];
      if (p)
        gesture.current = {
          startDist: 0,
          startScale: scale,
          startPos: pos,
          startMid: { x: 0, y: 0 },
          startX: p.x,
          startY: p.y,
          moved: true,
        };
      return;
    }
    gesture.current = null;
    if (!g) return;
    if (scale <= 1 && g.moved) {
      // Swipe: past a fifth of the screen moves to the next photo.
      const w = stage.current?.clientWidth ?? 1;
      if (dragX < -w / 5) go(index + 1);
      else if (dragX > w / 5) go(index - 1);
      else {
        setAnimate(true);
        setDragX(0);
      }
      return;
    }
    if (g.moved) return;
    // A tap: double tap (or a click with a mouse) zooms in or out at that point.
    const now = Date.now();
    const double = now - lastTap.current < 300;
    lastTap.current = double ? 0 : now;
    if (double || e.pointerType === "mouse") {
      const c = centre(e.clientX, e.clientY);
      if (scale > 1) {
        setAnimate(true);
        setScale(1);
        setPos({ x: 0, y: 0 });
      } else zoomTo(2.5, c.x, c.y);
    }
  };

  const onWheel = (e: RWheelEvent) => {
    const c = centre(e.clientX, e.clientY);
    zoomTo(scale * (e.deltaY < 0 ? 1.25 : 0.8), c.x, c.y);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${title}: image ${index + 1} of ${images.length}`}
      className="fixed inset-0 z-[80] flex flex-col bg-[#0b0b0b] text-white"
      data-testid="gallery-zoom"
    >
      <div className="flex items-center justify-between p-3">
        <span className="px-2 text-sm tabular-nums" aria-live="polite">
          {index + 1} / {images.length}
        </span>
        <button
          ref={closeBtn}
          type="button"
          onClick={close}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
        >
          <svg
            aria-hidden
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
          >
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
          <span className="sr-only">Close</span>
        </button>
      </div>
      <div
        ref={stage}
        className="relative flex-1 touch-none select-none overflow-hidden"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
        style={{ cursor: scale > 1 ? "grab" : "zoom-in" }}
      >
        <div
          className="flex h-full"
          style={{
            transform: `translateX(calc(${-index * 100}% + ${dragX}px))`,
            transition: animate ? "transform 250ms ease" : "none",
          }}
        >
          {images.map((im, i) => (
            <div key={im.url} className="flex h-full w-full shrink-0 items-center justify-center">
              {Math.abs(i - index) <= 1 && (
                <img
                  src={im.large_url ?? im.url}
                  alt={im.alt ?? title}
                  draggable={false}
                  className="max-h-full max-w-full object-contain"
                  style={
                    i === index
                      ? {
                          transform: `translate(${pos.x}px, ${pos.y}px) scale(${scale})`,
                          transition: animate ? "transform 200ms ease" : "none",
                        }
                      : undefined
                  }
                />
              )}
            </div>
          ))}
        </div>
        {images.length > 1 && (
          <>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => go(index - 1)}
              disabled={index === 0}
              className="absolute left-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 md:flex"
            >
              <span aria-hidden>‹</span>
              <span className="sr-only">Previous image</span>
            </button>
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => go(index + 1)}
              disabled={index === images.length - 1}
              className="absolute right-3 top-1/2 hidden h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-30 md:flex"
            >
              <span aria-hidden>›</span>
              <span className="sr-only">Next image</span>
            </button>
          </>
        )}
      </div>
      <p className="p-3 text-center text-xs text-white/70">
        {scale > 1
          ? "Drag to look around · double-tap to zoom out"
          : "Pinch or double-tap to zoom · swipe for more"}
      </p>
    </div>
  );
}
