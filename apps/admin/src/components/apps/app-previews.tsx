import { Mail, Play, Star } from "lucide-react";
import { cn } from "@cartforge/ui";

/**
 * Drawn previews of what an app does, for its App Store card and listing gallery.
 * They're illustrations built from the admin's own styles (no screenshots to keep up to date),
 * kept monochrome so they read as product shots rather than decoration. The only colour is the
 * stars, as on a real storefront. Apps without their own get no preview.
 */

function Stars({ className }: { className?: string }) {
  return (
    <span aria-hidden className={cn("inline-flex gap-0.5 text-rating", className)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className="size-[1em]" fill="currentColor" strokeWidth={0} />
      ))}
    </span>
  );
}

/** Stand-in for a product photo: a soft studio-grey gradient. */
function Photo({ className }: { className?: string }) {
  return (
    <span
      className={cn("block bg-gradient-to-br from-[#e9e7e3] via-[#d9d6d0] to-[#c7c3bc]", className)}
    />
  );
}

const lift = "shadow-[0_24px_48px_-24px_rgb(16_24_40/0.25),0_0_0_1px_rgb(16_24_40/0.06)]";

/** The big tile: a product page with its rating and a review. */
function ReviewsProductPage() {
  return (
    <div className="flex h-full items-center justify-center bg-[#f6f5f3] p-8">
      <div
        className={cn(
          "grid w-full max-w-lg grid-cols-[5fr_6fr] gap-5 rounded-2xl bg-white p-5",
          lift,
        )}
      >
        <Photo className="aspect-[4/5] rounded-xl" />
        <div className="flex flex-col gap-2.5 py-1">
          <span className="text-[10px] font-medium uppercase tracking-[0.14em] text-fg-subtle">
            New season
          </span>
          <span className="text-base font-semibold tracking-tight text-fg">Linen overshirt</span>
          <span className="flex items-center gap-1.5 text-xs text-fg-muted">
            <Stars className="text-xs" /> 4.8 (126)
          </span>
          <span className="text-sm font-medium text-fg">$64.00</span>
          <span className="mt-1 flex h-8 items-center justify-center rounded-full bg-fg text-[11px] font-medium text-white">
            Add to cart
          </span>
          <figure className="mt-auto border-t border-border pt-3">
            <Stars className="text-[10px]" />
            <blockquote className="mt-1.5 text-[11px] leading-4 text-fg">
              “Soft, breathable and fits true to size.”
            </blockquote>
            <figcaption className="mt-1 text-[10px] text-fg-subtle">
              Maya L. · Verified buyer
            </figcaption>
          </figure>
        </div>
      </div>
    </div>
  );
}

/** A small tile: the review request email. */
function ReviewsEmail() {
  return (
    <div className="flex h-full flex-col justify-between gap-2 bg-[#f6f5f3] p-4">
      <div
        className={cn("mx-auto w-full max-w-[190px] rounded-xl bg-white p-3.5 text-center", lift)}
      >
        <Mail aria-hidden className="mx-auto size-3.5 text-fg-subtle" />
        <p className="mt-1.5 text-[11px] font-semibold text-fg">How was your order?</p>
        <Stars className="mt-1 text-xs" />
        <span className="mx-auto mt-2 block h-5 w-20 rounded-full bg-fg" />
      </div>
      <span className="text-[11px] font-medium text-fg-muted">Review request emails</span>
    </div>
  );
}

/** A small tile: photo and video reviews. */
function ReviewsPhotos() {
  return (
    <div className="flex h-full flex-col justify-between gap-2 bg-[#f6f5f3] p-4">
      <div className="mx-auto grid w-full max-w-[190px] grid-cols-3 gap-1.5 pt-4">
        <Photo className="aspect-square rounded-lg" />
        <span className="relative">
          <Photo className="aspect-square rounded-lg" />
          <Play
            aria-hidden
            className="absolute inset-0 m-auto size-4 text-white drop-shadow"
            fill="currentColor"
          />
        </span>
        <Photo className="aspect-square rounded-lg" />
      </div>
      <span className="text-[11px] font-medium text-fg-muted">Photo and video reviews</span>
    </div>
  );
}

/**
 * A preview is a short muted video that loops (with a still for its first frame and for
 * people who ask for less motion) or a still. Files live in public/apps/<key>/; they are
 * recorded from the app's real storefront look (docs/APPS.md §7.9).
 */
type Tile = {
  key: string;
  label: string;
  video?: string;
  image: string;
  /** The older drawn preview, kept for apps without recordings yet. */
  node?: React.ReactNode;
};

const PREVIEWS: Record<string, Tile[]> = {
  reviews: [
    {
      key: "page",
      label: "Star ratings, photo reviews and the review request email on a store",
      video: "/apps/reviews/preview.mp4",
      image: "/apps/reviews/poster.jpg",
      node: <ReviewsProductPage />,
    },
    {
      key: "email",
      label: "A review request email",
      image: "/apps/reviews/email.jpg",
      node: <ReviewsEmail />,
    },
    {
      key: "photos",
      label: "Photo reviews from verified buyers",
      image: "/apps/reviews/photos.jpg",
      node: <ReviewsPhotos />,
    },
  ],
  popups: [
    {
      key: "popup",
      label: "A signup popup in the store's theme, from email to code",
      video: "/apps/popups/preview.mp4",
      image: "/apps/popups/poster.jpg",
    },
    { key: "code", label: "Each subscriber's one-time code", image: "/apps/popups/code.jpg" },
    { key: "slide-in", label: "A slide-in in another theme", image: "/apps/popups/slide-in.jpg" },
  ],
};

export function appPreviews(key: string): Tile[] {
  return PREVIEWS[key] ?? [];
}

/** A tile's picture: the looping video, or its still when motion is reduced. */
function Media({ tile, main }: { tile: Tile; main?: boolean }) {
  if (main && tile.video)
    return (
      <>
        <video
          className="hidden size-full object-cover motion-safe:block"
          src={tile.video}
          poster={tile.image}
          autoPlay
          muted
          loop
          playsInline
          preload="metadata"
          aria-label={tile.label}
        />
        <img
          className="size-full object-cover motion-safe:hidden"
          src={tile.image}
          alt={tile.label}
        />
      </>
    );
  return (
    <img className="size-full object-cover" src={tile.image} alt={tile.label} loading="lazy" />
  );
}

/** The listing gallery: one large tile and up to two small ones beside it. */
export function AppGallery({ appKey }: { appKey: string }) {
  const [main, ...rest] = appPreviews(appKey);
  if (!main) return null;
  return (
    <ul aria-label="Previews" className="grid gap-3 sm:grid-cols-[3fr_1fr] sm:grid-rows-2">
      <li
        aria-label={main.label}
        className="aspect-video overflow-hidden rounded-2xl border border-border bg-[#f6f5f3] sm:row-span-2"
      >
        <Media tile={main} main />
      </li>
      {rest.slice(0, 2).map((t) => (
        <li
          key={t.key}
          aria-label={t.label}
          className="hidden overflow-hidden rounded-2xl border border-border bg-[#f6f5f3] sm:block"
        >
          <Media tile={t} />
        </li>
      ))}
    </ul>
  );
}

/** The App Store card's top strip: the app's main preview, shrunk to fit whole. */
export function AppCardPreview({ appKey }: { appKey: string }) {
  const main = appPreviews(appKey)[0];
  return (
    <span aria-hidden className="block h-40 overflow-hidden border-b border-border bg-[#f6f5f3]">
      {main && <img className="size-full object-cover" src={main.image} alt="" loading="lazy" />}
    </span>
  );
}
