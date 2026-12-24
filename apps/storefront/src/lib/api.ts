import "server-only";
import type {
  ListResponse,
  StorefrontArticle,
  StorefrontBlog,
  StorefrontPage,
  StorefrontThemePayload,
  StorefrontCategory,
  StorefrontCategoryDetail,
  StorefrontCollectionSummary,
  StorefrontImage,
  StorefrontPreviewProduct,
  StorefrontProduct,
  StorefrontProductExtras,
  StorefrontMarket,
  StorefrontSitemap,
  StorefrontStore,
  StorefrontFeaturedReview,
  StorefrontProductQuestions,
  StorefrontProductReviews,
  StorefrontReviewHighlight,
  StorefrontReviewSort,
  StorefrontStoreReviews,
  ReviewRequestView,
} from "@cartforge/types";
import { marketForCountry } from "@cartforge/checkout-engine/markets";
import { cookies, headers } from "next/headers";
import { cache } from "react";
import { config, site } from "./config";
import { THEME_PREVIEW_HEADER } from "./site-headers";

/** Every catalog read is filed under this tag; the API purges it on each write. */
export const CATALOG_TAG = "catalog";
/** Backstop when a purge is missed (e.g. the storefront was unreachable). */
const REVALIDATE_SECONDS = 300;

export class StorefrontApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

type Result<T> = { kind: "ok"; data: T } | { kind: "not_found" } | { kind: "moved"; to: string };

/** Cache tags: the store's own (purged on its writes) plus the global one. */
const tagsFor = (storeId: string) => [CATALOG_TAG, `${CATALOG_TAG}:${storeId}`];

async function get<T>(
  path: string,
  opts: { fresh?: boolean; headers?: Record<string, string> } = {},
): Promise<Result<T>> {
  const { storeId } = await site();
  const res = await fetch(`${config.apiUrl}/api/v1/storefront${path}`, {
    headers: { "X-Store-Id": storeId, Accept: "application/json", ...opts.headers },
    redirect: "manual",
    ...(opts.fresh
      ? { cache: "no-store" as const }
      : {
          cache: "force-cache" as const,
          next: { tags: tagsFor(storeId), revalidate: REVALIDATE_SECONDS },
        }),
  });
  if (res.status === 404) return { kind: "not_found" };
  if (res.status === 301 || res.status === 308) {
    const body = (await res.json().catch(() => null)) as { redirect_to?: string } | null;
    if (body?.redirect_to) return { kind: "moved", to: body.redirect_to };
  }
  if (!res.ok) {
    throw new StorefrontApiError(res.status, `Storefront API ${path} answered ${res.status}`);
  }
  return { kind: "ok", data: ((await res.json()) as { data: T }).data };
}

async function list<T>(path: string): Promise<ListResponse<T>> {
  const { storeId } = await site();
  const res = await fetch(`${config.apiUrl}/api/v1/storefront${path}`, {
    headers: { "X-Store-Id": storeId, Accept: "application/json" },
    cache: "force-cache",
    next: { tags: tagsFor(storeId), revalidate: REVALIDATE_SECONDS },
  });
  if (res.status === 404) return { data: [], meta: emptyMeta(), request_id: "" };
  if (!res.ok)
    throw new StorefrontApiError(res.status, `Storefront API ${path} answered ${res.status}`);
  return (await res.json()) as ListResponse<T>;
}

/** A response that isn't `{ data }`-shaped; null on 404 (e.g. an app that isn't installed). */
async function raw<T>(path: string): Promise<T | null> {
  const { storeId } = await site();
  const res = await fetch(`${config.apiUrl}/api/v1/storefront${path}`, {
    headers: { "X-Store-Id": storeId, Accept: "application/json" },
    cache: "force-cache",
    next: { tags: tagsFor(storeId), revalidate: REVALIDATE_SECONDS },
  });
  if (res.status === 404) return null;
  if (!res.ok)
    throw new StorefrontApiError(res.status, `Storefront API ${path} answered ${res.status}`);
  return (await res.json()) as T;
}

export interface ReviewsQuery {
  page?: number;
  page_size?: number;
  sort?: StorefrontReviewSort;
  rating?: number;
  /** "With photos": a photo or a video. */
  media?: "any" | "with";
  /** "Verified buyers"; sent as "true", left out otherwise. */
  verified?: true;
}

export interface StoreReviewsQuery extends Omit<ReviewsQuery, "media"> {
  min_rating?: number;
  media?: "any" | "with" | "photo" | "video";
}

const emptyMeta = () => ({ page: 1, page_size: 24, total: 0, total_pages: 0 });

function must<T>(r: Result<T>, what: string): T {
  if (r.kind !== "ok") throw new StorefrontApiError(404, `${what} unavailable`);
  return r.data;
}

export type ProductSort = "featured" | "newest" | "title_asc" | "price_asc" | "price_desc";
export const PRODUCT_SORTS: { value: ProductSort; label: string }[] = [
  { value: "featured", label: "Featured" },
  { value: "newest", label: "Newest" },
  { value: "price_asc", label: "Price, low to high" },
  { value: "price_desc", label: "Price, high to low" },
  { value: "title_asc", label: "Alphabetical" },
];

export interface ProductQuery {
  q?: string;
  collection?: string;
  category?: string;
  sort?: ProductSort;
  page?: number;
  page_size?: number;
}

/** The shopper's chosen market (set by the country selector). */
export const MARKET_COOKIE = "cf_market";

/**
 * The shopper's market: their choice, else the one for the country their request
 * comes from (Vercel / Cloudflare geo header), else the store's primary market.
 */
export const currentMarket = cache(async (): Promise<StorefrontMarket> => {
  const list = await storefront.markets();
  if (!list.length) {
    const store = await storefront.store();
    return {
      id: "primary",
      name: store.name,
      currency: store.currency,
      countries: [],
      is_primary: true,
    };
  }
  const chosen = (await cookies()).get(MARKET_COOKIE)?.value;
  const hit = list.find((m) => m.id === chosen);
  if (hit) return hit;
  const h = await headers();
  const country = h.get("x-vercel-ip-country") ?? h.get("cf-ipcountry");
  return (
    marketForCountry(
      list.map((m) => ({ ...m, active: true })),
      country,
    ) ?? list[0]!
  );
});

/** `market=<id>` for catalog reads in another market (part of the URL, so caches stay apart). */
async function marketQuery(): Promise<string> {
  const m = await currentMarket();
  return m.is_primary ? "" : m.id;
}

export const storefront = {
  /** Cached per request so layout, metadata and pages share one call. */
  store: cache(async () => must(await get<StorefrontStore>("/store"), "Store")),
  categories: cache(async () => must(await get<StorefrontCategory[]>("/categories"), "Categories")),
  collections: cache(async () =>
    must(await get<StorefrontCollectionSummary[]>("/collections"), "Collections"),
  ),
  markets: cache(async () => {
    const r = await get<StorefrontMarket[]>("/markets");
    return r.kind === "ok" && r.data.length ? r.data : [];
  }),
  products: async (q: ProductQuery) => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== "") qs.set(k, String(v));
    const market = await marketQuery();
    if (market) qs.set("market", market);
    return list<StorefrontProduct>(`/products?${qs}`);
  },
  product: cache(async (handle: string) => {
    const market = await marketQuery();
    return get<StorefrontProduct>(
      `/products/${encodeURIComponent(handle)}${market ? `?market=${market}` : ""}`,
    );
  }),
  collection: cache((handle: string) =>
    get<{
      id: string;
      handle: string;
      title: string;
      description_html: string;
      template_suffix?: string | null;
      image: StorefrontImage | null;
      seo: { title: string; description: string };
    }>(`/collections/${encodeURIComponent(handle)}`),
  ),
  category: cache((handle: string) =>
    get<StorefrontCategoryDetail>(`/categories/${encodeURIComponent(handle)}`),
  ),
  sitemap: async () => must(await get<StorefrontSitemap>("/sitemap"), "Sitemap"),
  /** The live theme, or a draft while previewing (never cached then). */
  theme: (previewToken: string | null) =>
    get<StorefrontThemePayload>(
      "/theme",
      previewToken ? { fresh: true, headers: { "X-Theme-Preview": previewToken } } : {},
    ),
  page: cache(async (handle: string) => {
    const token = (await headers()).get(THEME_PREVIEW_HEADER);
    return get<StorefrontPage>(
      `/pages/${encodeURIComponent(handle)}`,
      token ? { fresh: true, headers: { "X-Theme-Preview": token } } : {},
    );
  }),
  blog: cache(async (handle: string, page = 1, tag = "", pageSize = 12) => {
    const token = (await headers()).get(THEME_PREVIEW_HEADER);
    const qs = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
    if (tag) qs.set("tag", tag);
    return get<StorefrontBlog>(
      `/blogs/${encodeURIComponent(handle)}?${qs}`,
      token ? { fresh: true, headers: { "X-Theme-Preview": token } } : {},
    );
  }),
  article: cache(async (blog: string, handle: string) => {
    const token = (await headers()).get(THEME_PREVIEW_HEADER);
    return get<StorefrontArticle>(
      `/blogs/${encodeURIComponent(blog)}/${encodeURIComponent(handle)}`,
      token ? { fresh: true, headers: { "X-Theme-Preview": token } } : {},
    );
  }),
  blogs: cache(async () => {
    const r = await get<
      {
        handle: string;
        title: string;
        updated_at: string;
        articles: { handle: string; updated_at: string }[];
      }[]
    >("/blogs");
    return r.kind === "ok" ? r.data : [];
  }),
  pages: cache(async () => {
    const r = await get<{ handle: string; title: string; updated_at: string }[]>("/pages");
    return r.kind === "ok" ? r.data : [];
  }),
  /** Delivery estimate and live offers for a product page (empty on failure). */
  productExtras: cache(async (id: string): Promise<StorefrontProductExtras> => {
    const market = await marketQuery();
    const r = await get<StorefrontProductExtras>(
      `/products/${encodeURIComponent(id)}/extras${market ? `?market=${market}` : ""}`,
    ).catch(() => null);
    return r?.kind === "ok" ? r.data : { delivery: null, offers: [] };
  }),
  /** Reviews app: a product's published reviews (null when the app isn't installed). */
  /** The write-a-review page behind a review-request link; null when the link is invalid or expired. */
  reviewRequest: async (token: string): Promise<ReviewRequestView | null> => {
    if (!/^[\w-]{22}\.[\w-]{22}$/.test(token)) return null;
    const r = await get<ReviewRequestView>(`/review-requests/${token}`, { fresh: true });
    return r.kind === "ok" ? r.data : null;
  },
  productReviews: cache(
    async (handle: string, q: ReviewsQuery = {}): Promise<StorefrontProductReviews | null> => {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(q)) if (v !== undefined) qs.set(k, String(v));
      return raw<StorefrontProductReviews>(
        `/products/${encodeURIComponent(handle)}/reviews${qs.size ? `?${qs}` : ""}`,
      );
    },
  ),
  /** Reviews app: a product's review highlights ([] when the app isn't installed). */
  reviewHighlights: cache(async (handle: string): Promise<StorefrontReviewHighlight[]> => {
    const r = await raw<{ data: StorefrontReviewHighlight[] }>(
      `/products/${encodeURIComponent(handle)}/highlights?limit=5`,
    );
    return r?.data ?? [];
  }),
  /** Reviews app: a product's answered questions (null when the app isn't installed). */
  productQuestions: cache(
    async (handle: string, page = 1, pageSize = 5): Promise<StorefrontProductQuestions | null> =>
      raw<StorefrontProductQuestions>(
        `/products/${encodeURIComponent(handle)}/questions?page=${page}&page_size=${pageSize}`,
      ),
  ),
  /** Reviews app: the whole store's reviews (null when the app isn't installed). */
  storeReviews: cache(async (q: StoreReviewsQuery = {}): Promise<StorefrontStoreReviews | null> => {
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(q)) if (v !== undefined) qs.set(k, String(v));
    return raw<StorefrontStoreReviews>(`/reviews${qs.size ? `?${qs}` : ""}`);
  }),
  /** Reviews app: featured and recent 4★+ reviews ([] when the app isn't installed). */
  featuredReviews: cache(async (limit: number): Promise<StorefrontFeaturedReview[]> => {
    const r = await raw<{ data: StorefrontFeaturedReview[] }>(`/reviews/featured?limit=${limit}`);
    return r?.data ?? [];
  }),
  /** Never cached: drafts must not leak into the shared cache. */
  preview: (id: string, token: string) =>
    get<StorefrontPreviewProduct>(
      `/preview/products/${encodeURIComponent(id)}?token=${encodeURIComponent(token)}`,
      { fresh: true },
    ),
};

/** "/products/new-handle" → "new-handle" */
export const lastSegment = (path: string) => path.split("/").filter(Boolean).pop() ?? "";
