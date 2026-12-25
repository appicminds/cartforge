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
  /** A video review: `url` is its cover frame, this the video itself. */
  video_url: string | null;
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
  /** Last private reply emailed to the reviewer (needs their email). */
  private_replied_at: string | null;
  media: ReviewMediaView[];
  /** Shoppers who found it helpful, and who reported it (the store's eyes only). */
  helpful_count: number;
  report_count: number;
  /** Answers to the store's extra questions. */
  answers: ReviewAnswer[];
  /** Sentences picked for the Review highlights block. */
  highlights: ReviewHighlightView[];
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

export const STOREFRONT_REVIEW_SORTS = [
  "newest",
  "oldest",
  "most_helpful",
  "with_photos",
  "highest",
  "lowest",
] as const;
export type StorefrontReviewSort = (typeof STOREFRONT_REVIEW_SORTS)[number];

/** How each sort reads in a widget's menu and in its theme setting. */
export const STOREFRONT_REVIEW_SORT_LABELS: Record<StorefrontReviewSort, string> = {
  newest: "Most recent",
  oldest: "Oldest",
  most_helpful: "Most helpful",
  with_photos: "Photos and videos first",
  highest: "Highest rating",
  lowest: "Lowest rating",
};

/** Why a shopper reports a review. */
export const REVIEW_REPORT_REASONS = ["spam", "offensive", "not_about_product", "other"] as const;
export type ReviewReportReason = (typeof REVIEW_REPORT_REASONS)[number];
export const REVIEW_REPORT_REASON_LABELS: Record<ReviewReportReason, string> = {
  spam: "It's spam or an ad",
  offensive: "It's rude or offensive",
  not_about_product: "It isn't about this product",
  other: "Something else",
};

/**
 * The word next to an average in widgets: Excellent (above 4), Good (3–4), Poor (2–3),
 * Very poor (below 2). Empty when there are no reviews.
 */
export function ratingWord(average: number, count = 1): string {
  if (!count || average <= 0) return "";
  if (average > 4) return "Excellent";
  if (average >= 3) return "Good";
  if (average >= 2) return "Poor";
  return "Very poor";
}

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
  /** Photos, and at most one video (`url` is then its cover frame). */
  media: {
    url: string;
    thumbnail_url: string | null;
    alt: string | null;
    video_url: string | null;
  }[];
  reply: { body: string; replied_at: string } | null;
  /** "N people found this helpful". */
  helpful_count: number;
  /** Answers to the store's extra questions (enabled questions only). */
  answers: ReviewAnswer[];
  submitted_at: string;
}

/** Star summary of a product's published reviews. */
export interface StorefrontRatingSummary {
  average: number;
  count: number;
  /** index 0 = 1★ … index 4 = 5★ */
  by_rating: [number, number, number, number, number];
  /** Reviews with a photo or video, and by verified buyers (for the filters). */
  with_media: number;
  verified: number;
  /** "80% recommend" and each scale's average (product pages only; empty elsewhere). */
  attributes: ReviewAttributeSummary[];
}

/** `GET /storefront/products/:handle/reviews`. */
/** Who may use the product page's "Write a review" form. */
export type ReviewFormMode = "off" | "customers" | "anyone";

export interface StorefrontProductReviews {
  summary: StorefrontRatingSummary;
  data: StorefrontReview[];
  meta: { page: number; page_size: number; total: number; total_pages: number };
  /**
   * For Google rich results: the same numbers without reviews the store added by hand
   * (Google doesn't accept reviews a business writes itself). Null when none are left.
   */
  rich_results: { average: number; count: number; reviews: StorefrontReview[] } | null;
  /** Who may write a review from the product page (the store's Reviews settings). */
  form: ReviewFormMode;
  /** The store's extra questions for this product, for the form. */
  questions: ReviewQuestion[];
}

/** What the product page's form gets back. Pending reviews wait for the store's approval. */
export interface StorefrontReviewSubmitResult {
  status: "published" | "pending";
  verified: boolean;
}

/** A review in the home-page carousel, with the product it is about. */
export interface StorefrontFeaturedReview extends StorefrontReview {
  product: { handle: string; title: string; image_url: string | null };
}

/**
 * `GET /storefront/reviews`: the whole store's published reviews (All reviews page,
 * carousels, photo strip, popup, badge). The summary covers every published review.
 */
export interface StorefrontStoreReviews {
  summary: StorefrontRatingSummary;
  data: StorefrontFeaturedReview[];
  meta: { page: number; page_size: number; total: number; total_pages: number };
}

/** `POST /storefront/reviews/{id}/helpful`. */
export interface StorefrontReviewVote {
  helpful_count: number;
}

// ───────────── Review requests: the write-a-review page (docs/APPS.md §3.3) ─────────────

/** The customer's own review of one product, as written through their link. */
export interface ReviewRequestOwnReview {
  id: string;
  rating: number;
  title: string | null;
  body: string;
  author_name: string;
  /** "pending" until the store approves it (lower ratings), else "published". */
  status: "pending" | "published" | "hidden";
  media: { id: string; url: string; thumbnail_url: string | null; video_url: string | null }[];
  /** Answers by question id, as the form sends them. */
  answers: Record<string, string>;
}

/** A product from the order that can be reviewed through the link. */
export interface ReviewRequestProduct {
  product_id: string;
  handle: string;
  title: string;
  variant_title: string | null;
  image_url: string | null;
  review: ReviewRequestOwnReview | null;
  /** The store's extra questions for this product. */
  questions: ReviewQuestion[];
}

/** What the write-a-review page shows (GET /storefront/review-requests/:token). */
export interface ReviewRequestView {
  order_name: string;
  /** "Ayesha", for the greeting; null when unknown. */
  first_name: string | null;
  /** Suggested public name ("Ayesha K."). */
  author_name: string;
  expires_at: string;
  /** The customer asked for no more review emails (the link still works). */
  unsubscribed: boolean;
  products: ReviewRequestProduct[];
}

export interface ReviewRequestSubmitResult {
  review: ReviewRequestOwnReview;
}

/** Most photos on one review. */
export const REVIEW_MAX_PHOTOS = 5;
/** Largest review photo, in bytes. */
export const REVIEW_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
/** Longest review video, in seconds (one video per review). */
export const REVIEW_VIDEO_MAX_SECONDS = 60;
/** Largest review video, in bytes. */
export const REVIEW_VIDEO_MAX_BYTES = 100 * 1024 * 1024;

// ───────────── Dashboard (Apps → Reviews → Dashboard) ─────────────

/**
 * Getting-started checklist, in order. `auto` steps tick themselves from the store's
 * data; the others tick when the merchant saves that screen. `optional` steps can be
 * skipped.
 */
export const REVIEWS_SETUP_STEPS = [
  { key: "branding", label: "Choose your star and brand colours", optional: false },
  { key: "requests", label: "Check when review requests go out", optional: false },
  { key: "product_page", label: "Show reviews on your product page", optional: false },
  { key: "photo_discount", label: "Offer a discount for photo reviews", optional: true },
  { key: "import", label: "Bring in reviews from another app", optional: true },
] as const;
export type ReviewsSetupStepKey = (typeof REVIEWS_SETUP_STEPS)[number]["key"];

export interface ReviewsSetupStep {
  key: ReviewsSetupStepKey;
  label: string;
  optional: boolean;
  state: "todo" | "done" | "skipped";
}

export interface ReviewsDashboard {
  /** The period the counts cover (inclusive start, exclusive end). */
  from: string;
  to: string;
  requests: {
    /** Request emails sent in the period. */
    sent: number;
    reminders: number;
    /** Requests that got at least one review in the period. */
    completed: number;
    /** completed / sent, 0–1; null when nothing was sent. */
    response_rate: number | null;
    /** Scheduled to go out (now, not in the period). */
    scheduled: number;
  };
  reviews: {
    /** Reviews written or added in the period. */
    collected: number;
    with_media: number;
    text_only: number;
    verified: number;
  };
  /** Review request and reminder emails in the period (docs/APPS.md §6.2). */
  emails: {
    /** Emails that were opened (an email clicked counts as opened). */
    opened: number;
    /** Emails with at least one click. */
    clicked: number;
    /** Of the emails sent in the period, 0–1; null when nothing was sent. */
    open_rate: number | null;
    click_rate: number | null;
    /** Orders placed in the period within 7 days of a click in a review email. */
    sales: { orders: number; amount_minor: number; currency: string };
  };
  /** All-time, as on the Reviews tab. */
  stats: ReviewStats;
  setup: { hidden: boolean; steps: ReviewsSetupStep[] };
  /**
   * The At a glance strip: each figure with the same length of time just before (null when
   * the store had no reviews data then) and a value per day of the period, oldest first.
   */
  metrics: {
    requests_sent: DashboardMetric;
    /** Percent with one decimal (12.5 = 12.5%). */
    response_rate: DashboardMetric;
    collected: DashboardMetric;
    with_media: DashboardMetric;
    /** Minor units of the store currency. */
    sales_minor: DashboardMetric;
  };
  /** Reviews collected in each of the last 7 days, oldest first (today last). */
  week: number[];
}

/** One figure of an app dashboard's At a glance strip. */
export interface DashboardMetric {
  value: number;
  /** The same length of time just before; null when the store had no data then. */
  previous: number | null;
  /** One value per day of the period, oldest first. */
  daily: number[];
}

// ───────────── Email allowance (docs/APPS.md §6.3) ─────────────

/**
 * Review requests a store can send each month, by its ShopsYard plan (`stores.plan`).
 * A request counts once, its reminder included; manual requests count too. Every other
 * review email is free. Plans not listed get Starter's allowance.
 */
export const REVIEW_REQUEST_ALLOWANCE: Readonly<Record<string, number>> = {
  trial: 10,
  starter: 100,
  growth: 500,
  scale: 1000,
};
export const REVIEW_REQUEST_ALLOWANCE_DEFAULT = 100;

export function reviewRequestAllowance(plan: string | null | undefined): number {
  return (plan && REVIEW_REQUEST_ALLOWANCE[plan]) || REVIEW_REQUEST_ALLOWANCE_DEFAULT;
}

/** This month's use of the allowance (Dashboard meter, Collecting page). */
export interface ReviewRequestUsage {
  /** "2026-12", in the store's time zone. */
  month: string;
  plan: string;
  limit: number;
  /** Requests sent this month. */
  used: number;
  /** Requests held until next month or an upgrade. */
  waiting: number;
  /** When the allowance starts again (the 1st, store time zone). */
  resets_at: string;
  /** "ok" below 80%, "near" from 80%, "reached" at 100%. */
  level: "ok" | "near" | "reached";
}

// ───────────── Requests on the order page (docs/APPS.md §6.2) ─────────────

export type ReviewRequestStatus = "scheduled" | "waiting" | "sent" | "completed" | "skipped";

/** An order's review request, as the "Review request" card on the order page shows it. */
export interface ReviewRequestSummary {
  id: string;
  status: ReviewRequestStatus;
  manual: boolean;
  /** When it goes out (scheduled), or went out. */
  due_at: string;
  sent_at: string | null;
  reminder_due_at: string | null;
  reminder_sent_at: string | null;
  completed_at: string | null;
  /** unsubscribed · nothing_to_review · order_canceled · canceled */
  skip_reason: string | null;
  /** Products asked about (empty = all of the order's, up to 5). */
  product_ids: string[];
}

export interface OrderReviewRequest {
  request: ReviewRequestSummary | null;
  /** The order's products a request can ask about (distinct, not deleted). */
  products: { product_id: string; title: string; reviewed: boolean }[];
  /** Why no request can be sent now; null when Send is allowed. */
  blocked: null | "no_email" | "order_canceled" | "unsubscribed" | "already_sent" | "all_reviewed";
  usage: ReviewRequestUsage;
}

// ───────────── Widgets gallery (Settings → Look, docs/APPS.md §6.4) ─────────────

/** `GET /reviews/widgets`: which widgets the live theme has, for the gallery. */
export interface ReviewWidgetsView {
  /** The live theme, or null when the store has none yet. */
  theme: { id: string; name: string } | null;
  widgets: { key: string; added: boolean }[];
  /** The All reviews page, once made. */
  page: { id: string; handle: string; title: string } | null;
}

// ───────────── Extra questions on the review form (docs/APPS.md §6.11) ─────────────

export const REVIEW_ATTRIBUTE_KINDS = ["recommend", "scale", "choice"] as const;
export type ReviewAttributeKind = (typeof REVIEW_ATTRIBUTE_KINDS)[number];
export const REVIEW_ATTRIBUTE_KIND_LABELS: Record<ReviewAttributeKind, string> = {
  recommend: "Yes or no",
  scale: "Scale of 5",
  choice: "One choice",
};
/** How many questions a store can have, and limits on each. */
export const REVIEW_ATTRIBUTE_MAX = 10;
export const REVIEW_ATTRIBUTE_CHOICES_MAX = 10;
export const REVIEW_ATTRIBUTE_LABEL_MAX = 40;
export const REVIEW_ATTRIBUTE_PRODUCTS_MAX = 100;

/** Ready-made questions: one click fills the form, the store can change the words. */
export const REVIEW_ATTRIBUTE_PRESETS = [
  {
    key: "recommend",
    name: "Would you recommend it?",
    kind: "recommend",
    question: "Would you recommend this product?",
    labels: [],
  },
  {
    key: "fit",
    name: "Fit",
    kind: "scale",
    question: "How does it fit?",
    labels: ["Runs small", "A little small", "True to size", "A little big", "Runs big"],
  },
  {
    key: "quality",
    name: "Quality",
    kind: "scale",
    question: "How is the quality?",
    labels: ["Poor", "Fair", "Good", "Very good", "Excellent"],
  },
  {
    key: "value",
    name: "Value for money",
    kind: "scale",
    question: "Is it good value for money?",
    labels: ["Poor value", "Fair value", "Good value", "Very good value", "Great value"],
  },
] as const satisfies readonly {
  key: string;
  name: string;
  kind: ReviewAttributeKind;
  question: string;
  labels: readonly string[];
}[];
/** The five points a new scale starts with. */
export const REVIEW_SCALE_DEFAULT_LABELS = ["Poor", "Fair", "Good", "Very good", "Excellent"];

/** A question as the store manages it. */
export interface ReviewAttributeView {
  id: string;
  kind: ReviewAttributeKind;
  question: string;
  /** scale: five names, lowest first; choice: the options; recommend: empty. */
  labels: string[];
  required: boolean;
  /** Empty: every product. */
  products: { id: string; title: string }[];
  enabled: boolean;
  /** Reviews that answered it. */
  answer_count: number;
}

/** A question on the storefront form. */
export interface ReviewQuestion {
  id: string;
  kind: ReviewAttributeKind;
  question: string;
  labels: string[];
  required: boolean;
}

/**
 * One answer on a review. `value`: recommend 1 (yes) or 0; scale 1–5; choice null.
 * `text` reads on its own: "Yes", the scale point's name or the option chosen.
 */
export interface ReviewAnswer {
  question_id: string;
  kind: ReviewAttributeKind;
  question: string;
  value: number | null;
  text: string;
  /** Scale only: the five names, for a bar. */
  labels: string[];
}

/** "80% recommend" (recommend) or the average of a scale, over published reviews. */
export interface ReviewAttributeSummary {
  question_id: string;
  kind: "recommend" | "scale";
  question: string;
  /** Reviews that answered. */
  count: number;
  /** recommend: share answering yes, 0–100; scale: average 1–5, one decimal. */
  value: number;
  labels: string[];
}

// ───────────── Questions (docs/APPS.md §6.12) ─────────────

export const QUESTION_STATUSES = ["pending", "answered", "hidden"] as const;
export type QuestionStatus = (typeof QUESTION_STATUSES)[number];

/** A question as staff see it (with the asker's email). */
export interface QuestionView {
  id: string;
  product: { id: string; title: string; handle: string; image_url: string | null };
  body: string;
  asker_name: string;
  asker_email: string | null;
  status: QuestionStatus;
  answer: string | null;
  answered_at: string | null;
  added_by_store: boolean;
  /** The asker was emailed the answer. */
  answer_emailed: boolean;
  created_at: string;
}

/** `GET /questions`: one tab, with how many are in each. */
export interface QuestionList {
  data: QuestionView[];
  meta: { page: number; page_size: number; total: number; total_pages: number };
  counts: Record<QuestionStatus, number>;
}

/** An answered question as shoppers see it: never the email. */
export interface StorefrontQuestion {
  id: string;
  body: string;
  asker_name: string;
  answer: string;
  answered_at: string;
  created_at: string;
}

/** `GET /storefront/products/:handle/questions`. */
export interface StorefrontProductQuestions {
  data: StorefrontQuestion[];
  meta: { page: number; page_size: number; total: number; total_pages: number };
  /** Who may ask from the product page. */
  form: ReviewFormMode;
}

// ───────────── Highlights (docs/APPS.md §6.13) ─────────────

/** Highlights one review can have, and their length. */
export const REVIEW_HIGHLIGHTS_PER_REVIEW = 3;
export const REVIEW_HIGHLIGHT_MIN_LENGTH = 10;
export const REVIEW_HIGHLIGHT_MAX_LENGTH = 300;

export interface ReviewHighlightView {
  id: string;
  text: string;
  created_at: string;
}

/** `GET /storefront/products/{handle}/highlights`: newest first, published reviews only. */
export interface StorefrontReviewHighlight {
  id: string;
  text: string;
  author_name: string;
  rating: number;
  verified: boolean;
}

// ── Look: how reviewers' names, dates and stars show on the storefront (step 15) ──

export const REVIEW_NAME_FORMATS = ["full", "first_initial", "initials"] as const;
export type ReviewNameFormat = (typeof REVIEW_NAME_FORMATS)[number];
export const REVIEW_DATE_FORMATS = ["date", "relative"] as const;
export type ReviewDateFormat = (typeof REVIEW_DATE_FORMATS)[number];
export const REVIEW_STAR_ICONS = ["star", "heart", "paw", "circle"] as const;
export type ReviewStarIcon = (typeof REVIEW_STAR_ICONS)[number];

/**
 * A reviewer's name as shoppers see it: "Maya Lopez", "Maya L." or "M. L.".
 * Applied by the API, so a full name never reaches the storefront when the store hides it.
 */
export function reviewerName(name: string, format: ReviewNameFormat): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return name;
  const initial = (p: string) => `${Array.from(p)[0]!.toLocaleUpperCase()}.`;
  if (format === "initials") return parts.map(initial).join(" ");
  if (format === "first_initial")
    return parts.length === 1 ? parts[0]! : `${parts[0]} ${initial(parts[parts.length - 1]!)}`;
  return parts.join(" ");
}

/** Settings → Collecting → Google Shopping: where the feed is and what's in it. */
export interface ReviewGoogleFeedView {
  /** The public feed address to add in Merchant Center (null until the store has an address). */
  url: string | null;
  enabled: boolean;
  /** Reviews the feed lists: published, with text, on products for sale. */
  review_count: number;
  /** When the newest change in the feed happened (ISO), or null when it's empty. */
  last_updated: string | null;
}

/** A product left out of automatic review requests (Settings → Collecting → More options). */
export interface ReviewExcludedProduct {
  id: string;
  title: string;
  thumbnail_url: string | null;
}
