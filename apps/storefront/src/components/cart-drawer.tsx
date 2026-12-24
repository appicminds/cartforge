"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { startCheckout } from "@/app/actions/cart";
import { SubmitButton } from "@/components/submit-button";
import { Icon } from "@/components/theme/icons";
import { announceCartCount, CART_OPEN_EVENT } from "@/lib/cart-client";
import type { CartView } from "@/lib/commerce-types";
import { formatMoney } from "@/lib/money";

type Line = CartView["lines"][number];

/**
 * The side cart (theme setting "Cart type: Drawer"). The bag icon and Add to cart open it;
 * quantities change in place. Without JavaScript the bag icon is still a link to /cart.
 */
export function CartDrawer({ locale, trust }: { locale: string; trust: string }) {
  const [open, setOpen] = useState(false);
  const [cart, setCart] = useState<CartView | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);
  const path = usePathname();

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/cart", {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });
      const j = (await r.json()) as { cart: CartView | null };
      setCart(j.cart);
    } catch {
      setError("We couldn't load your bag. Check your connection and try again.");
    }
  }, []);

  useEffect(() => {
    const on = () => {
      opener.current = document.activeElement;
      setError(null);
      setOpen(true);
      void load();
    };
    window.addEventListener(CART_OPEN_EVENT, on);
    return () => window.removeEventListener(CART_OPEN_EVENT, on);
  }, [load]);

  // Moving to another page closes it.
  useEffect(() => setOpen(false), [path]);

  // While open: no page scroll, Escape closes, focus stays in the panel.
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    root.classList.add("sf-scroll-lock");
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
      if (e.key !== "Tab" || !panel.current) return;
      const f = panel.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input, [tabindex]:not([tabindex="-1"])',
      );
      if (!f.length) return;
      const first = f[0]!;
      const last = f[f.length - 1]!;
      if (
        e.shiftKey &&
        (document.activeElement === first || document.activeElement === panel.current)
      ) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      root.classList.remove("sf-scroll-lock");
      document.removeEventListener("keydown", onKey);
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, [open]);

  const change = async (line: Line, quantity: number) => {
    setBusy(line.id);
    setError(null);
    try {
      const r = await fetch("/api/cart", {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(
          quantity <= 0 ? { line_id: line.id, remove: true } : { line_id: line.id, quantity },
        ),
        cache: "no-store",
      });
      const j = (await r.json()) as { ok: boolean; message?: string; cart: CartView | null };
      setCart(j.cart);
      announceCartCount(j.cart?.item_count ?? 0);
      if (!j.ok) setError(j.message ?? "That didn't work. Please try again.");
    } catch {
      setError("We couldn't reach the store. Check your connection and try again.");
    } finally {
      setBusy(null);
    }
  };

  const money = (m: number) => formatMoney(m, cart?.currency ?? "USD", locale);
  const count = cart?.item_count ?? 0;

  return (
    <div data-cart-drawer hidden={!open}>
      <div
        aria-hidden
        className="fixed inset-0 z-[60] bg-black/40"
        onClick={() => setOpen(false)}
      />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-drawer-h"
        tabIndex={-1}
        className="fixed inset-y-0 right-0 z-[61] flex w-full max-w-[26rem] flex-col bg-[var(--sf-panel,var(--sf-bg))] text-ink shadow-2xl outline-none"
        data-testid="cart-drawer"
      >
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-4">
          <h2 id="cart-drawer-h" className="sf-co-h !text-2xl">
            Shopping cart
            {count > 0 && <span className="ml-2 font-body text-sm text-muted">({count})</span>}
          </h2>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-surface"
          >
            <svg
              aria-hidden
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
            >
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
            <span className="sr-only">Close cart</span>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5">
          {error && (
            <p
              role="alert"
              className="mt-4 rounded-[var(--sf-box-radius)] border border-error p-3 text-sm text-error"
            >
              {error}
            </p>
          )}
          {cart === undefined ? (
            <p className="py-10 text-center text-sm text-muted">Loading your bag…</p>
          ) : !cart || cart.lines.length === 0 ? (
            <div className="flex flex-col items-center py-16 text-center">
              <p className="sf-co-h">Your cart is empty</p>
              <p className="mt-2 text-sm text-muted">
                Find something you love — it’ll wait for you here.
              </p>
              <Link href="/products" className="sf-button mt-6" onClick={() => setOpen(false)}>
                Continue shopping
              </Link>
            </div>
          ) : (
            <ul className="divide-y divide-line" aria-busy={!!busy}>
              {cart.lines.map((l) => {
                const was =
                  l.compare_at_minor !== null && l.compare_at_minor > l.unit_price_minor
                    ? l.compare_at_minor * l.quantity
                    : null;
                return (
                  <li
                    key={l.id}
                    className={`flex gap-3 ${l.parent_line_id ? "!border-t-0 pb-4 pl-8" : "py-4"} ${busy === l.id ? "opacity-60" : ""}`}
                  >
                    <div
                      className={`shrink-0 overflow-hidden rounded-[var(--sf-card-radius)] bg-surface ${l.parent_line_id ? "h-12 w-10" : "h-24 w-[4.5rem]"}`}
                    >
                      {l.image && (
                        <img src={l.image.url} alt="" className="h-full w-full object-cover" />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 text-sm">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          {l.parent_line_id && (
                            <p className="text-xs uppercase tracking-wide text-muted">Add-on</p>
                          )}
                          <Link
                            href={`/products/${l.product_handle}`}
                            onClick={() => setOpen(false)}
                            className="line-clamp-2 font-semibold hover:underline"
                          >
                            {l.product_title}
                          </Link>
                          {l.options.length > 0 && (
                            <p className="mt-0.5 text-muted">
                              {l.options.map((o) => `${o.option}: ${o.value}`).join(" · ")}
                            </p>
                          )}
                          {l.properties?.map((p) => (
                            <p key={p.name} className="text-muted">
                              {p.name}: {p.value}
                            </p>
                          ))}
                          {!l.available && <p className="mt-1 font-medium text-sale">Sold out</p>}
                        </div>
                        <div className="shrink-0 text-right">
                          <p className={was ? "font-medium text-sale" : "font-medium"}>
                            {money(l.line_total_minor)}
                          </p>
                          {was && <s className="text-xs text-muted">{money(was)}</s>}
                        </div>
                      </div>
                      {!l.parent_line_id && (
                        <div className="mt-3 flex items-center gap-4">
                          <div className="flex items-center rounded-full border border-line">
                            <button
                              type="button"
                              disabled={!!busy}
                              onClick={() => void change(l, l.quantity - 1)}
                              className="h-8 w-8 text-base disabled:opacity-40"
                              aria-label={`Decrease quantity of ${l.product_title}`}
                            >
                              −
                            </button>
                            <span
                              className="w-6 text-center"
                              aria-label={`Quantity of ${l.product_title}`}
                            >
                              {l.quantity}
                            </span>
                            <button
                              type="button"
                              disabled={
                                !!busy || (l.max_quantity !== null && l.quantity >= l.max_quantity)
                              }
                              onClick={() => void change(l, l.quantity + 1)}
                              className="h-8 w-8 text-base disabled:opacity-40"
                              aria-label={`Increase quantity of ${l.product_title}`}
                            >
                              +
                            </button>
                          </div>
                          <button
                            type="button"
                            disabled={!!busy}
                            onClick={() => void change(l, 0)}
                            className="sf-link text-muted hover:text-ink"
                          >
                            Remove<span className="sr-only"> {l.product_title}</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {cart && cart.lines.length > 0 && (
          <div className="border-t border-line px-5 pb-5 pt-4">
            <div className="flex items-baseline justify-between">
              <span className="text-xs font-semibold uppercase tracking-[0.14em]">Subtotal</span>
              <span className="text-lg font-semibold" data-testid="drawer-subtotal">
                {money(cart.subtotal_minor)}
              </span>
            </div>
            <p className="mt-1 text-xs text-muted">
              Delivery options and any taxes are shown at checkout.
            </p>
            <form action={startCheckout} className="mt-4">
              <SubmitButton
                className="sf-button w-full"
                disabled={!cart.ready || !!busy}
                pendingLabel="Starting checkout…"
              >
                Continue to checkout
              </SubmitButton>
            </form>
            {!cart.ready && (
              <p className="mt-2 text-sm text-error">Remove sold-out items to check out.</p>
            )}
            <div className="mt-3 flex items-center justify-between gap-3 text-xs text-muted">
              {trust ? (
                <span className="flex items-center gap-1.5">
                  <Icon name="shield" className="h-4 w-4 shrink-0" />
                  {trust}
                </span>
              ) : (
                <span />
              )}
              <Link
                href="/cart"
                className="sf-link shrink-0 text-ink"
                onClick={() => setOpen(false)}
              >
                View full cart
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
