import type { StorefrontLabel, StorefrontProduct } from "@cartforge/types";
import { NextResponse, type NextRequest } from "next/server";
import { storefront } from "@/lib/api";
import { discountPercent, priceView } from "@/lib/money";

export interface SearchSuggestion {
  handle: string;
  title: string;
  vendor: string | null;
  image: string | null;
  price: string | null;
  compare_at: string | null;
  discount: number | null;
  available: boolean;
  labels: StorefrontLabel[];
}

/** A collection shown as a quick link ("Black abayas ›"). */
export interface SearchLink {
  title: string;
  url: string;
}

export interface SearchResponse {
  q: string;
  total: number;
  products: SearchSuggestion[];
  /** Collections whose name matches what was typed. */
  collections: SearchLink[];
  error?: boolean;
}

/** What the search panel shows before anything is typed. */
export interface SearchBrowse {
  popular: SearchLink[];
  new_in: SearchSuggestion[];
  error?: boolean;
}

const HANDLE = /^[a-z0-9][a-z0-9-]{0,99}$/;

function suggestion(p: StorefrontProduct, locale: string): SearchSuggestion {
  const view = priceView(p, p.currency, locale);
  const img = p.images[0];
  return {
    handle: p.handle,
    title: p.title,
    vendor: p.vendor || null,
    image: img ? (img.medium_url ?? img.thumb_url ?? img.url) : null,
    price: view?.label ?? null,
    compare_at: view?.compareAt ?? null,
    discount: discountPercent(p),
    available: p.available,
    labels: p.labels ?? [],
  };
}

/** Collections worth suggesting: non-empty, the biggest first. */
async function collections() {
  const list = await storefront.collections().catch(() => []);
  return list.filter((c) => c.product_count > 0).sort((a, b) => b.product_count - a.product_count);
}

/**
 * The header search. `?q=` (2+ characters): matching products and collections
 * as the shopper types. `?browse=1`: popular collections and new arrivals for
 * the empty search box (`new_in=<collection handle>` picks the products,
 * `popular=<handle,handle>` the links; both default to the store's own).
 */
export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const headers = { "Cache-Control": "private, max-age=30" };

  if (params.get("browse") === "1") {
    try {
      const newIn = params.get("new_in") ?? "";
      const wanted = (params.get("popular") ?? "")
        .split(",")
        .map((h) => h.trim())
        .filter((h) => HANDLE.test(h))
        .slice(0, 8);
      const [store, cols, products] = await Promise.all([
        storefront.store(),
        collections(),
        storefront.products({
          ...(HANDLE.test(newIn) ? { collection: newIn } : { sort: "newest" }),
          page_size: 8,
        }),
      ]);
      const picked = wanted.length
        ? wanted.flatMap((h) => cols.filter((c) => c.handle === h))
        : cols.slice(0, 6);
      const body: SearchBrowse = {
        popular: picked.map((c) => ({ title: c.title, url: `/collections/${c.handle}` })),
        new_in: products.data.map((p) => suggestion(p, store.locale)),
      };
      return NextResponse.json(body, { headers: { "Cache-Control": "private, max-age=120" } });
    } catch {
      const body: SearchBrowse = { popular: [], new_in: [], error: true };
      return NextResponse.json(body, { status: 502 });
    }
  }

  const q = (params.get("q") ?? "").trim().slice(0, 100);
  if (q.length < 2) {
    const body: SearchResponse = { q, total: 0, products: [], collections: [] };
    return NextResponse.json(body);
  }
  try {
    const term = q.toLowerCase();
    const [store, result, cols] = await Promise.all([
      storefront.store(),
      storefront.products({ q, page_size: 8 }),
      collections(),
    ]);
    const body: SearchResponse = {
      q,
      total: result.meta.total,
      products: result.data.map((p) => suggestion(p, store.locale)),
      collections: cols
        .filter((c) => c.title.toLowerCase().includes(term))
        .slice(0, 4)
        .map((c) => ({ title: c.title, url: `/collections/${c.handle}` })),
    };
    return NextResponse.json(body, { headers });
  } catch {
    const body: SearchResponse = { q, total: 0, products: [], collections: [], error: true };
    return NextResponse.json(body, { status: 502 });
  }
}
