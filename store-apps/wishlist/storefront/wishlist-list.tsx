"use client";

import type { StorefrontWishlistItem } from "@cartforge/types";
import Link from "next/link";
import { useState, useTransition } from "react";
import { formatMinorUnits as formatMoney } from "@cartforge/checkout-engine";
import type { ShareWishlistAction } from "./types";
import { useWishlist } from "./wishlist";

const LABEL: Record<NonNullable<StorefrontWishlistItem["label"]>, string> = {
  price_dropped: "Price dropped",
  back_in_stock: "Back in stock",
  sold_out: "Sold out",
};

/** The saved products as cards, in the theme's look. `readOnly`: a shared list. */
export function WishlistGrid({
  items,
  locale,
  readOnly = false,
}: {
  items: StorefrontWishlistItem[];
  locale?: string;
  readOnly?: boolean;
}) {
  const w = useWishlist();
  const [pending, start] = useTransition();
  // Removed items leave the page at once (the heart in the header follows).
  const shown = readOnly || !w ? items : items.filter((i) => w.saved.has(i.product_id));
  if (!shown.length)
    return (
      <div className="flex flex-col items-center py-16 text-center" data-testid="wishlist-empty">
        <p className="text-muted">
          {readOnly
            ? "This list is empty."
            : "Nothing saved yet. Tap the heart on any product to keep it here."}
        </p>
        <Link href="/products" className="sf-button mt-6">
          Browse products
        </Link>
      </div>
    );
  return (
    <ul
      className="grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 lg:grid-cols-4 lg:gap-x-6"
      data-testid="wishlist-items"
    >
      {shown.map((i) => {
        const label = i.label
          ? i.label === "sold_out" && i.variant_title
            ? `Sold out in ${i.variant_title}`
            : LABEL[i.label]
          : null;
        return (
          <li key={i.product_id} className="relative flex flex-col" data-testid="wishlist-item">
            <div className="sf-card-media relative rounded-[var(--sf-card-radius)]">
              {i.image_url ? (
                <img src={i.image_url} alt={i.image_alt || i.title} loading="lazy" />
              ) : (
                <div aria-hidden className="h-full w-full bg-surface" />
              )}
              {label && (
                <span
                  className={`absolute left-2 top-2 rounded-full px-2.5 py-1 text-xs font-medium ${i.label === "sold_out" ? "bg-ink text-bg" : "bg-accent text-on-accent"}`}
                  data-testid="wishlist-label"
                >
                  {label}
                </span>
              )}
              {!readOnly && w && (
                <button
                  type="button"
                  aria-label={`Remove ${i.title} from your wishlist`}
                  disabled={pending}
                  onClick={() => start(async () => void (await w.toggle(i.product_id)))}
                  className="absolute right-2 top-2 z-[2] flex h-9 w-9 items-center justify-center rounded-full bg-bg/90 text-ink shadow-sm"
                >
                  <svg
                    aria-hidden
                    width="16"
                    height="16"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                  >
                    <path d="M6 6l12 12M18 6 6 18" />
                  </svg>
                </button>
              )}
            </div>
            <div className="mt-3 flex flex-col gap-1">
              <h2 className="font-body text-base font-medium leading-snug">
                <Link
                  href={`/products/${i.handle}`}
                  className="after:absolute after:inset-0 hover:underline hover:underline-offset-4"
                >
                  {i.title}
                </Link>
              </h2>
              <p className="flex items-baseline gap-2 text-sm">
                <span className={i.label === "price_dropped" ? "font-semibold text-sale" : ""}>
                  {formatMoney(i.price_minor, i.currency, locale)}
                </span>
                {i.label === "price_dropped" && (
                  <span className="text-muted line-through">
                    {formatMoney(i.saved_price_minor, i.currency, locale)}
                  </span>
                )}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/** "Share list": copies a read-only link (products only, never who made it). */
export function ShareButton({ share }: { share: ShareWishlistAction }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const [url, setUrl] = useState("");
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        className="sf-button"
        data-variant="outline"
        disabled={pending}
        data-testid="wishlist-share"
        onClick={() =>
          start(async () => {
            const r = await share();
            if (!r.ok) return setState("failed");
            setUrl(r.url);
            try {
              await navigator.clipboard.writeText(r.url);
              setState("copied");
            } catch {
              setState("idle");
            }
          })
        }
      >
        Share list
      </button>
      <p className="text-xs text-muted" role="status">
        {state === "copied"
          ? "Link copied. Anyone with it can see the products, not who you are."
          : state === "failed"
            ? "Couldn't make a link. Please try again."
            : url}
      </p>
    </div>
  );
}
