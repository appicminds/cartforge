"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { SearchSuggestion } from "@/app/api/search/route";

interface Result {
  q: string;
  total: number;
  products: SearchSuggestion[];
  error?: boolean;
}

export function SearchIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}

/** Fetches suggestions for `q` (debounced); stale answers are dropped. */
function useSuggestions(q: string, enabled: boolean) {
  const [result, setResult] = useState<Result | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const term = q.trim();
    if (!enabled || term.length < 2) {
      setResult(null);
      setLoading(false);
      return;
    }
    const ctl = new AbortController();
    setLoading(true);
    const t = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctl.signal })
        .then((r) => r.json() as Promise<Result>)
        .then((r) => {
          setResult(r);
          setLoading(false);
        })
        .catch((e: unknown) => {
          if ((e as Error).name !== "AbortError") setLoading(false);
        });
    }, 220);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, enabled]);
  return { result, loading };
}

function Suggestions({
  q,
  result,
  loading,
  listId,
  active,
  onPick,
}: {
  q: string;
  result: Result | null;
  loading: boolean;
  listId: string;
  active: number;
  onPick: () => void;
}) {
  const term = q.trim();
  if (term.length < 2) return null;
  if (!result) {
    return (
      <p className="px-1 py-6 text-center text-sm text-muted" role="status">
        {loading ? "Searching…" : ""}
      </p>
    );
  }
  if (result.error) {
    return (
      <p className="px-1 py-6 text-center text-sm text-muted" role="status">
        Search isn&apos;t available right now. Press Enter to try the search page.
      </p>
    );
  }
  if (!result.products.length) {
    return (
      <div className="px-1 py-8 text-center" role="status" data-testid="search-empty">
        <p className="text-base text-ink">No results for “{result.q}”</p>
        <p className="mt-2 text-sm text-muted">
          Check the spelling, or try a colour, fabric or style, like “black”, “satin” or “printed”.
        </p>
        <Link href="/products" onClick={onPick} className="sf-link mt-4 inline-block text-sm">
          Browse all products
        </Link>
      </div>
    );
  }
  return (
    <div>
      <p className="sr-only" role="status">
        {result.total} {result.total === 1 ? "product" : "products"} found
      </p>
      <p className="mb-2 text-xs uppercase tracking-wider text-muted">Products</p>
      <ul id={listId} role="listbox" aria-label="Suggested products" className="flex flex-col">
        {result.products.map((p, i) => (
          <li key={p.handle} role="option" aria-selected={i === active} id={`${listId}-${i}`}>
            <Link
              href={`/products/${p.handle}`}
              onClick={onPick}
              className={`flex items-center gap-3 rounded-[var(--sf-box-radius)] p-2 hover:bg-surface ${i === active ? "bg-surface" : ""}`}
            >
              <span className="h-16 w-12 shrink-0 overflow-hidden rounded-[var(--sf-card-radius)] bg-surface">
                {p.image && (
                  <img src={p.image} alt="" loading="lazy" className="h-full w-full object-cover" />
                )}
              </span>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-sm font-medium">{p.title}</span>
                <span className="flex flex-wrap items-baseline gap-x-2 text-sm">
                  {p.price ? (
                    <span className={p.compare_at ? "font-semibold text-sale" : ""}>{p.price}</span>
                  ) : (
                    <span className="text-muted">Price on request</span>
                  )}
                  {p.compare_at && <s className="text-xs text-muted">{p.compare_at}</s>}
                  {p.discount && (
                    <span className="text-xs font-semibold text-sale">−{p.discount}%</span>
                  )}
                  {!p.available && <span className="text-xs text-muted">Sold out</span>}
                </span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
      <Link
        href={`/search?q=${encodeURIComponent(result.q)}`}
        onClick={onPick}
        className="sf-button mt-4 w-full justify-center"
      >
        See all {result.total} {result.total === 1 ? "result" : "results"}
      </Link>
    </div>
  );
}

/** The search box with suggestions; used in the overlay and on desktop. */
function SearchBox({
  live,
  autoFocus,
  onDone,
  compact,
  inputId,
}: {
  live: boolean;
  /** A fixed id for the field (tests and labels); generated when left out. */
  inputId?: string;
  autoFocus?: boolean;
  onDone?: () => void;
  /** Desktop: a small field with suggestions in a dropdown under it. */
  compact?: boolean;
}) {
  const autoId = useId();
  const id = inputId ?? autoId;
  const listId = `${id}-list`;
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const { result, loading } = useSuggestions(q, live);
  const wrap = useRef<HTMLFormElement>(null);
  const products = result?.products ?? [];

  useEffect(() => setActive(-1), [result]);
  useEffect(() => {
    if (!compact) return;
    const close = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [compact]);

  const done = () => {
    setOpen(false);
    onDone?.();
  };
  const showList = live && q.trim().length >= 2 && (!compact || open);

  return (
    <form
      ref={wrap}
      action="/search"
      method="get"
      role="search"
      className={compact ? "relative" : "flex flex-col"}
      onSubmit={(e) => {
        const pick = products[active];
        if (pick) {
          e.preventDefault();
          router.push(`/products/${pick.handle}`);
          done();
        } else onDone?.();
      }}
    >
      <label htmlFor={id} className="sr-only">
        Search products
      </label>
      <div className="relative">
        <input
          id={id}
          name="q"
          type="search"
          autoComplete="off"
          autoFocus={autoFocus}
          placeholder={compact ? "Search" : "Search abayas, colours, fabrics…"}
          value={q}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={(e) => {
            if (!products.length) return;
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(products.length - 1, a + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(-1, a - 1));
            } else if (e.key === "Escape") setOpen(false);
          }}
          role={live ? "combobox" : undefined}
          aria-expanded={live ? showList : undefined}
          aria-controls={live ? listId : undefined}
          aria-autocomplete={live ? "list" : undefined}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          className={`sf-field w-full pr-10 ${compact ? "text-sm md:w-64" : "text-base"}`}
        />
        <button
          type="submit"
          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-muted hover:text-ink"
        >
          <SearchIcon size={18} />
          <span className="sr-only">Search</span>
        </button>
      </div>
      {showList &&
        (compact ? (
          <div className="absolute right-0 top-full z-50 mt-2 max-h-[70vh] w-[26rem] overflow-y-auto rounded-[var(--sf-box-radius)] border border-line bg-bg p-3 shadow-lg">
            <Suggestions
              q={q}
              result={result}
              loading={loading}
              listId={listId}
              active={active}
              onPick={done}
            />
          </div>
        ) : (
          <div className="mt-4">
            <Suggestions
              q={q}
              result={result}
              loading={loading}
              listId={listId}
              active={active}
              onPick={done}
            />
          </div>
        ))}
    </form>
  );
}

/** Desktop: the search field, with suggestions under it when `live`. */
export function DesktopSearch({ live }: { live: boolean }) {
  return <SearchBox live={live} compact inputId="search-desktop" />;
}

/** The plain search field inside the phone menu (the older "menu, logo, account, bag" layout). */
export function MenuSearch() {
  return <SearchBox live={false} inputId="search-mobile" />;
}

/**
 * Phones: a search icon. Without JavaScript it's a link to /search; with it,
 * it opens a full-screen search with suggestions.
 */
export function MobileSearchButton({ live }: { live: boolean }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <>
      <a
        href="/search"
        onClick={(e) => {
          e.preventDefault();
          setOpen(true);
        }}
        className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-surface"
        data-testid="mobile-search"
      >
        <SearchIcon size={22} />
        <span className="sr-only">Search</span>
      </a>
      {/* In <body>: the header's backdrop blur would otherwise clip a fixed panel to the header. */}
      {open &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Search"
            className="fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-bg p-4"
          >
            <div className="mb-3 flex items-center justify-between">
              <p className="text-base font-medium">Search</p>
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-surface"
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
                <span className="sr-only">Close search</span>
              </button>
            </div>
            <SearchBox live={live} autoFocus onDone={() => setOpen(false)} />
          </div>,
          document.body,
        )}
    </>
  );
}
