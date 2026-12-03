"use client";

import type { StorefrontImage } from "@cartforge/types";

/**
 * Product images and videos: the selected item large, with an optional badge
 * ("Bestseller"), the sale discount and a caption ("Model is 5′6″…") on top, then
 * labelled thumbnails.
 */
export function Gallery({
  images,
  active,
  onSelect,
  title,
  badge,
  discount,
  caption,
}: {
  images: StorefrontImage[];
  active: number;
  onSelect: (i: number) => void;
  title: string;
  badge?: string | null;
  /** Whole percent off, shown as "−55%". */
  discount?: number | null;
  caption?: string | null;
}) {
  const img = images[active];
  if (!img) {
    return (
      <div className="sf-card-media flex items-center justify-center rounded-[var(--sf-card-radius)] text-muted">
        <span>No image</span>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="relative overflow-hidden rounded-[var(--sf-card-radius)] bg-surface">
        {img.video ? (
          // No type attribute: Chrome plays H.264 .mov files but skips a "video/quicktime" source.
          <video
            key={img.video.url}
            src={img.video.url}
            poster={img.large_url ?? img.url}
            controls
            playsInline
            muted
            loop
            // Started by the shopper choosing it, not on page load (saves their data).
            autoPlay={active !== 0}
            preload={active === 0 ? "metadata" : "auto"}
            width={img.width ?? undefined}
            height={img.height ?? undefined}
            aria-label={img.alt ?? `${title} video`}
            className="h-auto max-h-[80vh] w-full bg-black object-contain"
          />
        ) : (
          <img
            key={img.url}
            src={img.large_url ?? img.url}
            srcSet={
              [
                img.medium_url && `${img.medium_url} 600w`,
                img.large_url && `${img.large_url} 1200w`,
              ]
                .filter(Boolean)
                .join(", ") || undefined
            }
            sizes="(min-width: 1024px) 55vw, 100vw"
            alt={img.alt ?? title}
            width={img.width ?? undefined}
            height={img.height ?? undefined}
            fetchPriority="high"
            className="h-auto w-full object-contain"
          />
        )}
        {badge && (
          <span className="absolute left-3.5 top-3.5 rounded bg-white px-2.5 py-1 text-xs font-semibold text-[#1b1b1f] shadow-sm">
            {badge}
          </span>
        )}
        {discount ? (
          <span className="absolute right-3.5 top-3.5 rounded bg-emerald-800 px-2.5 py-1 text-xs font-semibold text-white">
            <span className="sr-only">Discount </span>−{discount}%
          </span>
        ) : null}
        {caption && !img.video && (
          <span className="absolute bottom-3.5 left-3.5 rounded-full bg-black/75 px-3 py-1 text-xs text-white">
            {caption}
          </span>
        )}
      </div>
      {images.length > 1 && (
        <ul className="grid grid-cols-4 gap-2.5" aria-label="Product images">
          {images.map((im, i) => (
            <li key={im.url}>
              <button
                type="button"
                onClick={() => onSelect(i)}
                aria-current={i === active ? "true" : undefined}
                className={`relative block w-full overflow-hidden rounded-[var(--sf-card-radius)] border-2 bg-surface ${i === active ? "border-ink" : "border-line hover:border-muted"}`}
              >
                <img
                  src={im.thumb_url ?? im.url}
                  alt=""
                  loading="lazy"
                  className="aspect-square w-full object-cover"
                />
                {im.video && (
                  <span
                    aria-hidden
                    className="absolute inset-0 flex items-center justify-center bg-black/20"
                  >
                    <span className="flex size-7 items-center justify-center rounded-full bg-white/90 text-black">
                      <svg viewBox="0 0 24 24" className="ml-0.5 size-3.5 fill-current">
                        <path d="M8 5v14l11-7z" />
                      </svg>
                    </span>
                  </span>
                )}
                {im.label && (
                  <span
                    aria-hidden
                    className="absolute bottom-1.5 left-1.5 max-w-[calc(100%-0.75rem)] truncate rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-medium text-black"
                  >
                    {im.label}
                  </span>
                )}
                <span className="sr-only">
                  Show {im.label ?? (im.video ? "video" : "image")} ({i + 1} of {images.length})
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
