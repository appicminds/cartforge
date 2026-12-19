"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { CART_COUNT_EVENT, hasCartDrawer, openCartDrawer } from "@/lib/cart-client";

/** The header's bag icon. The count follows adds made in the browser without a page refresh. */
export function CartLink({ count: initial }: { count: number }) {
  const [count, setCount] = useState(initial);
  useEffect(() => setCount(initial), [initial]);
  useEffect(() => {
    const on = (e: Event) => {
      const n = (e as CustomEvent<{ count?: unknown }>).detail?.count;
      if (typeof n === "number" && Number.isFinite(n)) setCount(Math.max(0, n));
    };
    window.addEventListener(CART_COUNT_EVENT, on);
    return () => window.removeEventListener(CART_COUNT_EVENT, on);
  }, []);
  const path = usePathname();
  return (
    <Link
      href="/cart"
      // Drawer themes: open the side cart instead (the cart page itself just reloads).
      onClick={(e) => {
        if (path === "/cart" || !hasCartDrawer() || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        openCartDrawer();
      }}
      className="relative flex h-10 w-10 items-center justify-center rounded-full hover:bg-surface"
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
        <path
          d="M5 8h14l-1.2 11.1a2 2 0 0 1-2 1.9H8.2a2 2 0 0 1-2-1.9L5 8Z"
          strokeLinejoin="round"
        />
        <path d="M9 8V6.5a3 3 0 0 1 6 0V8" />
      </svg>
      <span className="sr-only">Cart, {count === 1 ? "1 item" : `${count} items`}</span>
      {count > 0 && (
        <span
          aria-hidden
          data-testid="cart-count"
          className="absolute -right-0.5 -top-0.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-[11px] font-semibold text-on-accent"
        >
          {count > 99 ? "99+" : count}
        </span>
      )}
    </Link>
  );
}
