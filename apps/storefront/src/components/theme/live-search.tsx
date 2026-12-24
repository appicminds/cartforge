"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ProductLabels } from "../product-labels";
import type {
  SearchBrowse,
  SearchLink,
  SearchResponse,
  SearchSuggestion,
} from "@/app/api/search/route";

/** The search panel's content before anything is typed (header settings). */
export interface SearchPanelConfig {
  popularHeading: string;
  /** Collection handles; empty = the store's biggest collections. */
  popular: string[];
  newHeading: string;
  /** Collection handle for the products; null = newest products. */
  newCollection: string | null;
  /** Product labels on result tiles (theme: Product cards → Show product labels). */
  labels?: boolean;
  /** "inline": the discount as plain text in the price line; otherwise a small label. */
  discount?: "badge" | "inline";
}

const DEFAULT_CONFIG: SearchPanelConfig = {
  popularHeading: "Popular searches",
  popular: [],
  newHeading: "New in",
  newCollection: null,
};

export function SearchIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <circle cx="11" cy="11" r="7" />
      <path d="M20 20l-3.5-3.5" />
    </svg>
  );
}

function Chevron() {
  return (
    <svg
      aria-hidden
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function CloseIcon({ size = 22 }: { size?: number }) {
  return (
    <svg
      aria-hidden
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    >
      <path d="M6 6l12 12M18 6 6 18" />
    </svg>
  );
}

/** Fetches suggestions for `q` (debounced); stale answers are dropped. */
function useSuggestions(q: string, enabled: boolean) {
  const [result, setResult] = useState<SearchResponse | null>(null);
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
        .then((r) => r.json() as Promise<SearchResponse>)
        .then((r) => {
          setResult(r);
          setLoading(false);
        })
        .catch((e: unknown) => {
          if ((e as Error).name !== "AbortError") setLoading(false);
        });
    }, 200);
    return () => {
      clearTimeout(t);
      ctl.abort();
    };
  }, [q, enabled]);
  return { result, loading };
}

/** Popular links and new arrivals, fetched once per page when the panel first opens. */
const browseCache = new Map<string, Promise<SearchBrowse>>();
function useBrowse(config: SearchPanelConfig, enabled: boolean) {
  const [data, setData] = useState<SearchBrowse | null>(null);
  const key = `${config.popular.join(",")}|${config.newCollection ?? ""}`;
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    let p = browseCache.get(key);
    if (!p) {
      const qs = new URLSearchParams({ browse: "1" });
      if (config.popular.length) qs.set("popular", config.popular.join(","));
      if (config.newCollection) qs.set("new_in", config.newCollection);
      p = fetch(`/api/search?${qs}`)
        .then((r) => r.json() as Promise<SearchBrowse>)
        .catch(() => ({ popular: [], new_in: [], error: true }));
      browseCache.set(key, p);
    }
    void p.then((d) => alive && setData(d));
    return () => {
      alive = false;
    };
    // config's parts are in `key`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, enabled]);
  return data;
}

/** A small caps heading: "POPULAR SEARCHES", tracked per the brand's label style. */
function PanelHeading({ children, action }: { children: string; action?: ReactNode }) {
  return (
    <div className="mb-2 flex items-baseline justify-between gap-4">
      <p className="text-xs font-medium uppercase tracking-[0.16em] text-ink">{children}</p>
      {action}
    </div>
  );
}

/** "🔍 Black abayas ›" — a full-width row with a divider under it. */
function LinkRow({
  href,
  children,
  onPick,
}: {
  href: string;
  children: ReactNode;
  onPick: () => void;
}) {
  return (
    <li className="border-b border-line">
      <Link
        href={href}
        onClick={onPick}
        className="flex min-h-14 items-center gap-4 py-3 text-[0.95rem] hover:text-muted"
      >
        <span className="shrink-0 text-ink">
          <SearchIcon size={22} />
        </span>
        <span className="min-w-0 flex-1 truncate font-medium">{children}</span>
        <span className="shrink-0 text-muted">
          <Chevron />
        </span>
      </Link>
    </li>
  );
}

function ProductTile({
  p,
  onPick,
  active = false,
  id,
  config,
}: {
  p: SearchSuggestion;
  onPick: () => void;
  active?: boolean;
  id?: string;
  config: SearchPanelConfig;
}) {
  const inline = config.discount === "inline";
  return (
    <Link
      href={`/products/${p.handle}`}
      onClick={onPick}
      id={id}
      className={`group flex flex-col rounded-[var(--sf-card-radius)] outline-offset-4 ${active ? "outline outline-2 outline-accent" : ""}`}
    >
      <span className="relative block aspect-[2/3] overflow-hidden rounded-[var(--sf-card-radius)] bg-surface">
        {config.labels !== false && (
          <ProductLabels
            labels={p.labels}
            className="pointer-events-none absolute inset-x-1.5 bottom-1.5 z-[1] justify-center"
          />
        )}
        {p.image && (
          <img
            src={p.image}
            alt=""
            loading="lazy"
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
        )}
      </span>
      <span className="mt-2.5 flex flex-col gap-0.5 text-center">
        {p.vendor && (
          <span className="truncate font-heading text-sm uppercase tracking-[0.12em] text-muted">
            {p.vendor}
          </span>
        )}
        <span className="truncate text-sm">{p.title}</span>
        <span className="flex flex-wrap items-baseline justify-center gap-x-1.5 text-sm [font-variant-numeric:lining-nums]">
          {p.price ? (
            <span className={p.compare_at ? "font-medium text-sale" : "font-medium"}>
              {p.price}
            </span>
          ) : (
            <span className="text-muted">Price on request</span>
          )}
          {p.compare_at && <s className="text-muted">{p.compare_at}</s>}
          {inline && p.discount ? (
            <span className="whitespace-nowrap text-xs uppercase tracking-[0.08em] text-muted">
              {p.discount}% off
            </span>
          ) : null}
        </span>
        {!inline && p.discount ? (
          <span className="mt-0.5">
            <span className="sf-sale-badge inline-block rounded-[min(var(--sf-radius),4px)] px-2 py-0.5 text-[0.7rem] font-semibold uppercase tracking-[0.08em]">
              {p.discount}% off
            </span>
          </span>
        ) : null}
        {!p.available && <span className="text-xs text-muted">Sold out</span>}
      </span>
    </Link>
  );
}

/**
 * Everything under the search field: popular links and new arrivals while the
 * box is empty, then matching collections and products as the shopper types.
 */
function PanelBody({
  q,
  result,
  loading,
  browse,
  config,
  listId,
  active,
  onPick,
  desktop,
}: {
  q: string;
  result: SearchResponse | null;
  loading: boolean;
  browse: SearchBrowse | null;
  config: SearchPanelConfig;
  listId: string;
  active: number;
  onPick: () => void;
  desktop: boolean;
}) {
  const term = q.trim();
  const typing = term.length >= 2;
  const newInUrl = config.newCollection
    ? `/collections/${config.newCollection}`
    : "/products?sort=newest";

  // Left: links. Right (desktop) / below (phone): products.
  let links: ReactNode;
  let products: ReactNode;

  if (!typing) {
    // Phones show the top three, so the new-in products stay in view.
    const popular: SearchLink[] = (browse?.popular ?? []).slice(0, desktop ? undefined : 3);
    links = popular.length ? (
      <section>
        <PanelHeading>{config.popularHeading}</PanelHeading>
        <ul>
          {popular.map((l) => (
            <LinkRow key={l.url} href={l.url} onPick={onPick}>
              {l.title}
            </LinkRow>
          ))}
        </ul>
        <Link
          href="/collections"
          onClick={onPick}
          className="mt-4 inline-block text-sm font-medium uppercase tracking-[0.08em] text-sale underline underline-offset-4"
        >
          See all collections
        </Link>
      </section>
    ) : null;
    const items = browse?.new_in ?? [];
    products = items.length ? (
      <section>
        <PanelHeading
          action={
            <Link
              href={newInUrl}
              onClick={onPick}
              className="text-xs font-medium uppercase tracking-[0.16em] text-sale hover:underline"
            >
              See all
            </Link>
          }
        >
          {config.newHeading}
        </PanelHeading>
        <ul
          className={
            desktop
              ? "mt-3 grid grid-cols-4 gap-4 xl:grid-cols-5"
              : "-mx-4 mt-3 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none]"
          }
        >
          {items.slice(0, desktop ? 5 : 8).map((p, i) => (
            <li
              key={p.handle}
              className={`${desktop ? "" : "w-[44%] shrink-0 snap-start"} ${desktop && i === 4 ? "hidden xl:block" : ""}`}
            >
              <ProductTile p={p} onPick={onPick} config={config} />
            </li>
          ))}
        </ul>
      </section>
    ) : !browse ? (
      <p className="py-6 text-center text-sm text-muted" role="status">
        Loading…
      </p>
    ) : null;
  } else if (!result) {
    links = null;
    products = (
      <p className="py-8 text-center text-sm text-muted" role="status">
        {loading ? "Searching…" : ""}
      </p>
    );
  } else if (result.error) {
    links = null;
    products = (
      <p className="py-8 text-center text-sm text-muted" role="status">
        Search isn&apos;t available right now. Press Enter to try the search page.
      </p>
    );
  } else {
    links = (
      <section>
        <PanelHeading>Suggestions</PanelHeading>
        <ul>
          <LinkRow href={`/search?q=${encodeURIComponent(result.q)}`} onPick={onPick}>
            {result.q}
          </LinkRow>
          {result.collections.map((l) => (
            <LinkRow key={l.url} href={l.url} onPick={onPick}>
              {l.title}
              <span className="ml-2 text-xs font-normal uppercase tracking-[0.12em] text-muted">
                Collection
              </span>
            </LinkRow>
          ))}
        </ul>
      </section>
    );
    products = result.products.length ? (
      <section>
        <p className="sr-only" role="status">
          {result.total} {result.total === 1 ? "product" : "products"} found
        </p>
        <PanelHeading
          action={
            <Link
              href={`/search?q=${encodeURIComponent(result.q)}`}
              onClick={onPick}
              className="text-xs font-medium uppercase tracking-[0.16em] text-sale hover:underline"
            >
              See all {result.total}
            </Link>
          }
        >
          Products
        </PanelHeading>
        <ul
          id={listId}
          role="listbox"
          aria-label="Suggested products"
          className={
            desktop
              ? "mt-3 grid grid-cols-4 gap-4 xl:grid-cols-5"
              : "mt-3 grid grid-cols-2 gap-x-3 gap-y-6"
          }
        >
          {result.products.slice(0, desktop ? 5 : 8).map((p, i) => (
            <li
              key={p.handle}
              role="option"
              aria-selected={i === active}
              className={desktop && i === 4 ? "hidden xl:block" : ""}
            >
              <ProductTile
                p={p}
                onPick={onPick}
                active={i === active}
                id={`${listId}-${i}`}
                config={config}
              />
            </li>
          ))}
        </ul>
        <Link
          href={`/search?q=${encodeURIComponent(result.q)}`}
          onClick={onPick}
          className="sf-button mt-6 w-full justify-center"
        >
          See all {result.total} {result.total === 1 ? "result" : "results"}
        </Link>
      </section>
    ) : (
      <div className="py-8 text-center" role="status" data-testid="search-empty">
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

  if (desktop) {
    return (
      <div className="grid gap-10 md:grid-cols-[minmax(14rem,18rem)_1fr]">
        <div>{links}</div>
        <div className="min-w-0">{products}</div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-8">
      {links}
      {products}
    </div>
  );
}

/** The search field with its panel; used in the phone overlay and on desktop. */
function SearchBox({
  live,
  autoFocus,
  onDone,
  compact,
  inputId,
  config = DEFAULT_CONFIG,
  trailing,
}: {
  live: boolean;
  /** Beside the field (the phone overlay's Cancel). */
  trailing?: ReactNode;
  /** A fixed id for the field (tests and labels); generated when left out. */
  inputId?: string;
  autoFocus?: boolean;
  onDone?: () => void;
  /** Desktop: a small field in the header; the panel opens full width under the header. */
  compact?: boolean;
  config?: SearchPanelConfig;
}) {
  const autoId = useId();
  const id = inputId ?? autoId;
  const listId = `${id}-list`;
  const router = useRouter();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(!compact);
  const [active, setActive] = useState(-1);
  const { result, loading } = useSuggestions(q, live);
  const browse = useBrowse(config, live && open);
  const wrap = useRef<HTMLFormElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [top, setTop] = useState(0);
  const products = result?.products ?? [];

  useEffect(() => setActive(-1), [result]);

  // Desktop: close when clicking outside the field and the panel.
  useEffect(() => {
    if (!compact || !open) return;
    const close = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!wrap.current?.contains(t) && !panel.current?.contains(t)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
    };
  }, [compact, open]);

  // Desktop: the panel hangs from the bottom of the header, whatever its height.
  useLayoutEffect(() => {
    if (!compact || !open) return;
    const measure = () => {
      const header = wrap.current?.closest("header") ?? wrap.current;
      setTop(Math.max(0, header?.getBoundingClientRect().bottom ?? 0));
    };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
    };
  }, [compact, open]);

  const done = () => {
    if (compact) setOpen(false);
    onDone?.();
  };
  const showPanel = live && open;

  const body = (
    <PanelBody
      q={q}
      result={result}
      loading={loading}
      browse={browse}
      config={config}
      listId={listId}
      active={active}
      onPick={done}
      desktop={!!compact}
    />
  );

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
        }
        done();
      }}
    >
      <label htmlFor={id} className="sr-only">
        Search products
      </label>
      <div className={trailing ? "flex items-center gap-2" : ""}>
        <div className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted">
            <SearchIcon size={compact ? 18 : 20} />
          </span>
          <input
            ref={input}
            id={id}
            name="q"
            type="search"
            autoComplete="off"
            autoFocus={autoFocus}
            placeholder={compact ? "Search" : "Search products"}
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                // Not the search field's own "clear on Escape": that would reopen the panel.
                e.preventDefault();
                return setOpen(false);
              }
              if (!products.length) return;
              if (e.key === "ArrowDown" || e.key === "ArrowRight") {
                if (e.key === "ArrowRight" && active < 0) return;
                e.preventDefault();
                setActive((a) => Math.min(products.length - 1, a + 1));
              } else if (e.key === "ArrowUp" || e.key === "ArrowLeft") {
                if (e.key === "ArrowLeft" && active < 0) return;
                e.preventDefault();
                setActive((a) => Math.max(-1, a - 1));
              }
            }}
            role={live ? "combobox" : undefined}
            aria-expanded={live ? showPanel && q.trim().length >= 2 : undefined}
            aria-controls={live ? listId : undefined}
            aria-autocomplete={live ? "list" : undefined}
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            className={`sf-field w-full pl-10 pr-10 [&::-webkit-search-cancel-button]:appearance-none ${compact ? "text-sm md:w-64 xl:w-72" : "min-h-12 text-base"}`}
          />
          {q && (
            <button
              type="button"
              onClick={() => {
                setQ("");
                input.current?.focus();
              }}
              className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center text-muted hover:text-ink"
            >
              <CloseIcon size={16} />
              <span className="sr-only">Clear search</span>
            </button>
          )}
        </div>
        {trailing}
      </div>
      {showPanel &&
        (compact ? (
          createPortal(
            <>
              <div
                aria-hidden
                className="fixed inset-x-0 bottom-0 z-40 bg-black/30"
                style={{ top }}
                onMouseDown={() => setOpen(false)}
              />
              <div
                ref={panel}
                className="fixed inset-x-0 z-50 overflow-y-auto border-t border-line bg-bg text-ink shadow-xl"
                style={{ top, maxHeight: `calc(100vh - ${top}px - 2rem)` }}
                data-testid="search-panel"
              >
                <div className="sf-container py-8">{body}</div>
              </div>
            </>,
            document.body,
          )
        ) : (
          <div className="mt-6" data-testid="search-panel">
            {body}
          </div>
        ))}
    </form>
  );
}

/** Desktop: the search field, with the full-width panel under the header when `live`. */
export function DesktopSearch({ live, config }: { live: boolean; config?: SearchPanelConfig }) {
  return <SearchBox live={live} compact inputId="search-desktop" config={config} />;
}

/** The plain search field inside the phone menu (the older "menu, logo, account, bag" layout). */
export function MenuSearch() {
  return <SearchBox live={false} inputId="search-mobile" />;
}

/**
 * Phones: a search icon. Without JavaScript it's a link to /search; with it,
 * it opens a full-screen search: popular links and new arrivals, then
 * suggestions as the shopper types.
 */
export function MobileSearchButton({
  live,
  config,
}: {
  live: boolean;
  config?: SearchPanelConfig;
}) {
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
            className="fixed inset-0 z-[60] flex flex-col overflow-y-auto bg-bg px-4 pb-8 pt-3 text-ink"
          >
            <SearchBox
              live={live}
              autoFocus
              config={config}
              onDone={() => setOpen(false)}
              inputId="search-overlay"
              trailing={
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="flex h-12 shrink-0 items-center px-1 text-sm font-medium"
                >
                  Cancel
                  <span className="sr-only"> search</span>
                </button>
              }
            />
          </div>,
          document.body,
        )}
    </>
  );
}
