"use client";

import type { StorefrontWishlistConfig } from "@cartforge/types";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useState, useTransition } from "react";
import type { SetSavedAction, WishlistState } from "./types";

/**
 * Wishlist app on the storefront (docs/APPS.md §8.2). Everything here uses the
 * theme's colours, fonts and corners; nothing shows while the app is off.
 */

interface Ctx {
  config: StorefrontWishlistConfig;
  signedIn: boolean;
  saved: Set<string>;
  toggle: (productId: string, variantId?: string) => Promise<{ ok: boolean; message?: string }>;
  /** After Notify me added something to the list. */
  markSaved: (productId: string) => void;
}

const WishlistContext = createContext<Ctx | null>(null);

export const useWishlist = () => useContext(WishlistContext);

export function WishlistProvider({
  state,
  setSaved,
  children,
}: {
  state: WishlistState | null;
  /** The storefront's server action that saves or removes a product. */
  setSaved: SetSavedAction;
  children: React.ReactNode;
}) {
  const [saved, setSavedIds] = useState(() => new Set(state?.product_ids ?? []));
  const router = useRouter();
  const toggle = useCallback(
    async (productId: string, variantId?: string) => {
      const on = !saved.has(productId);
      // Fill the heart at once; undo if the save fails.
      setSavedIds((s) => {
        const n = new Set(s);
        if (on) n.add(productId);
        else n.delete(productId);
        return n;
      });
      const r = await setSaved(productId, on, variantId);
      if (r.ok) {
        setSavedIds(new Set(r.product_ids));
        return { ok: true };
      }
      setSavedIds((s) => {
        const n = new Set(s);
        if (on) n.delete(productId);
        else n.add(productId);
        return n;
      });
      if (r.sign_in) router.push(`/account/login?next=${encodeURIComponent(location.pathname)}`);
      return { ok: false, message: r.message };
    },
    [saved, router, setSaved],
  );
  const markSaved = useCallback(
    (productId: string) => setSavedIds((s) => new Set(s).add(productId)),
    [],
  );
  const value = useMemo<Ctx | null>(
    () =>
      state ? { config: state.config, signedIn: state.signed_in, saved, toggle, markSaved } : null,
    [state, saved, toggle, markSaved],
  );
  return <WishlistContext.Provider value={value}>{children}</WishlistContext.Provider>;
}

export function WishIcon({
  icon,
  filled,
  size = 20,
}: {
  icon: StorefrontWishlistConfig["icon"];
  filled: boolean;
  size?: number;
}) {
  const common = {
    "aria-hidden": true,
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: filled ? "currentColor" : "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinejoin: "round" as const,
  };
  if (icon === "bookmark")
    return (
      <svg {...common}>
        <path d="M6 3.5h12v17l-6-4.2-6 4.2v-17Z" />
      </svg>
    );
  if (icon === "star")
    return (
      <svg {...common}>
        <path d="m12 3.3 2.7 5.5 6 .9-4.4 4.2 1 6-5.3-2.8-5.3 2.8 1-6-4.4-4.2 6-.9L12 3.3Z" />
      </svg>
    );
  return (
    <svg {...common}>
      <path d="M12 20.3s-7.8-4.6-7.8-10.4A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7.8 2.9c0 5.8-7.8 10.4-7.8 10.4Z" />
    </svg>
  );
}

const CORNER: Record<StorefrontWishlistConfig["card_corner"], string> = {
  top_right: "right-2 top-2",
  top_left: "left-2 top-2",
  bottom_right: "right-2 bottom-2",
  bottom_left: "left-2 bottom-2",
};

/** The heart button. `place`: on a product card's photo, or beside the product title. */
export function WishlistHeart({
  productId,
  variantId,
  title,
  place,
}: {
  productId: string;
  variantId?: string;
  title: string;
  place: "card" | "product";
}) {
  const w = useWishlist();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  if (!w) return null;
  if (place === "card" && !w.config.card_heart) return null;
  if (place === "product" && !w.config.product_heart) return null;
  const on = w.saved.has(productId);
  const label = on ? `Remove ${title} from your wishlist` : `Save ${title} to your wishlist`;
  const button = (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={on ? "Saved" : "Save for later"}
      data-testid={`wishlist-heart-${place}`}
      disabled={pending}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setError("");
        start(async () => {
          const r = await w.toggle(productId, variantId);
          if (!r.ok && r.message) setError(r.message);
        });
      }}
      className={
        place === "card"
          ? `absolute z-[2] flex h-9 w-9 items-center justify-center rounded-full bg-bg/90 text-ink shadow-sm transition hover:scale-105 ${CORNER[w.config.card_corner]} ${on ? "!text-accent" : ""}`
          : `flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--sf-radius)] border border-line text-ink transition hover:border-ink ${on ? "!text-accent" : ""}`
      }
    >
      <WishIcon icon={w.config.icon} filled={on} size={place === "card" ? 18 : 22} />
    </button>
  );
  if (place === "card") return button;
  return (
    <span className="relative inline-flex">
      {button}
      {error && (
        <span role="status" className="absolute right-0 top-full mt-1 w-max text-xs text-error">
          {error}
        </span>
      )}
    </span>
  );
}

/** The header's heart with how many products are saved. */
export function WishlistLink() {
  const w = useWishlist();
  if (!w || !w.config.header_heart) return null;
  const n = w.saved.size;
  return (
    <Link
      href="/wishlist"
      data-testid="wishlist-link"
      className="relative flex h-10 w-10 items-center justify-center rounded-full hover:bg-surface"
    >
      <WishIcon icon={w.config.icon} filled={false} size={22} />
      <span className="sr-only">Wishlist, {n === 1 ? "1 product" : `${n} products`}</span>
      {n > 0 && (
        <span
          aria-hidden
          data-testid="wishlist-count"
          className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-semibold text-on-accent"
        >
          {n > 99 ? "99+" : n}
        </span>
      )}
    </Link>
  );
}
