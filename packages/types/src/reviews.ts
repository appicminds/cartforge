/** Reviews app (docs/APPS.md §3). */

export const REVIEW_STATUSES = ["pending", "published", "hidden", "spam"] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];
export type ReviewSource = "email_request" | "storefront" | "import" | "admin";
export type ReviewSort = "newest" | "oldest" | "highest" | "lowest";

export interface ReviewMediaView {
  id: string;
  url: string;
  /** Small version for lists, when the media pipeline made one. */
  thumbnail_url: string | null;
  alt: string | null;
}

/** A review as staff see it (includes the reviewer's email; never sent to shoppers). */
export interface ReviewView {
  id: string;
  product: { id: string; title: string; handle: string; image_url: string | null };
  variant_title: string | null;
  rating: number;
  title: string | null;
  body: string;
  author_name: string;
  author_email: string | null;
  author_country: string | null;
  status: ReviewStatus;
  source: ReviewSource;
  verified: boolean;
  featured: boolean;
  order_id: string | null;
  reply: { body: string; replied_at: string } | null;
  media: ReviewMediaView[];
  submitted_at: string;
  published_at: string | null;
}

/** The summary above the list: published reviews only, plus how many wait in each tab. */
export interface ReviewStats {
  /** Average of published reviews, 0 when none. */
  average: number;
  published: number;
  /** Published reviews by stars: index 0 = 1★ … index 4 = 5★. */
  by_rating: [number, number, number, number, number];
  counts: Record<ReviewStatus, number>;
}

export interface ReviewBulkResult {
  updated: number;
}

// ───────────── Storefront (public: no email, order, customer or IP fields) ─────────────

export type StorefrontReviewSort = "newest" | "highest" | "lowest" | "with_photos";

/** A published review as shoppers see it. */
export interface StorefrontReview {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  author_name: string;
  verified: boolean;
  featured: boolean;
  variant_title: string | null;
  media: { url: string; thumbnail_url: string | null; alt: string | null }[];
  reply: { body: string; replied_at: string } | null;
  submitted_at: string;
}

/** Star summary of a product's published reviews. */
export interface StorefrontRatingSummary {
  average: number;
  count: number;
  /** index 0 = 1★ … index 4 = 5★ */
  by_rating: [number, number, number, number, number];
}

/** `GET /storefront/products/:handle/reviews`. */
export interface StorefrontProductReviews {
  summary: StorefrontRatingSummary;
  data: StorefrontReview[];
  meta: { page: number; page_size: number; total: number; total_pages: number };
  /**
   * For Google rich results: the same numbers without reviews the store added by hand
   * (Google doesn't accept reviews a business writes itself). Null when none are left.
   */
  rich_results: { average: number; count: number; reviews: StorefrontReview[] } | null;
}

/** A review in the home-page carousel, with the product it is about. */
export interface StorefrontFeaturedReview extends StorefrontReview {
  product: { handle: string; title: string; image_url: string | null };
}
