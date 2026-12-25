import { z } from "zod";
import {
  REVIEW_ATTRIBUTE_CHOICES_MAX,
  REVIEW_ATTRIBUTE_KINDS,
  REVIEW_ATTRIBUTE_LABEL_MAX,
  REVIEW_ATTRIBUTE_MAX,
  REVIEW_ATTRIBUTE_PRODUCTS_MAX,
  QUESTION_STATUSES,
  REVIEW_HIGHLIGHT_MAX_LENGTH,
  REVIEW_HIGHLIGHT_MIN_LENGTH,
  REVIEW_REPORT_REASONS,
  REVIEW_STATUSES,
  REVIEW_VIDEO_MAX_BYTES,
  REVIEW_VIDEO_MAX_SECONDS,
  STOREFRONT_REVIEW_SORTS,
} from "@cartforge/types";
import { paginationQuerySchema } from "./common.js";
import { videoCompleteSchema } from "./media.js";

const bool = z.enum(["true", "false"]).transform((v) => v === "true");

/** Apps → Reviews list: tab, filters, search, sort, page. */
export const reviewListQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum([...REVIEW_STATUSES, "all"]).default("all"),
    rating: z.coerce.number().int().min(1).max(5).optional(),
    product_id: z.string().uuid().optional(),
    verified: bool.optional(),
    has_media: bool.optional(),
    featured: bool.optional(),
    /** Name, email, title, text or product title. */
    q: z.string().trim().max(200).optional(),
    /** Written on or after this day (YYYY-MM-DD, UTC). */
    from: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional(),
    /** Reported by shoppers at least once. */
    reported: bool.optional(),
    sort: z.enum(["newest", "oldest", "highest", "lowest"]).default("newest"),
  })
  .strict();
export type ReviewListQuery = z.infer<typeof reviewListQuerySchema>;

/** Change one review: status, featured, or the store's public reply (null removes it). */
export const reviewUpdateSchema = z
  .object({
    status: z.enum(REVIEW_STATUSES).optional(),
    featured: z.boolean().optional(),
    reply: z.string().trim().max(2000).nullable().optional(),
  })
  .strict()
  .refine((d) => Object.keys(d).length > 0, "Nothing to change");
export type ReviewUpdateInput = z.infer<typeof reviewUpdateSchema>;

/** A private reply: emailed to the reviewer from the store, never shown on the site. */
export const reviewPrivateReplySchema = z
  .object({ message: z.string().trim().min(1, "Write a message").max(2000) })
  .strict();
export type ReviewPrivateReplyInput = z.infer<typeof reviewPrivateReplySchema>;

/** The same change on many reviews (Select all → Publish). */
export const reviewBulkSchema = z
  .object({
    ids: z.array(z.string().uuid()).min(1, "Choose at least one review").max(250),
    action: z.enum(["publish", "hide", "spam", "pending", "delete", "feature", "unfeature"]),
  })
  .strict();
export type ReviewBulkInput = z.infer<typeof reviewBulkSchema>;

/**
 * A review the store adds by hand (e.g. from an email or a market stall). Marked
 * "added by the store", never verified, and kept out of Google rich results.
 */
export const reviewCreateSchema = z
  .object({
    product_id: z.string().uuid("Choose a product"),
    rating: z.number().int().min(1, "Choose 1 to 5 stars").max(5, "Choose 1 to 5 stars"),
    title: z
      .string()
      .trim()
      .max(120)
      .nullish()
      .transform((v) => v || null),
    body: z.string().trim().max(5000).default(""),
    author_name: z.string().trim().min(1, "Enter the reviewer's name").max(80),
    author_email: z
      .string()
      .trim()
      .toLowerCase()
      .email("Enter a valid email")
      .max(254)
      .nullish()
      .transform((v) => v || null),
    submitted_at: z.coerce
      .date()
      .refine((d) => d.getTime() <= Date.now() + 60_000, "Can't be in the future")
      .optional(),
    status: z.enum(["published", "pending"]).default("published"),
  })
  .strict();
export type ReviewCreateInput = z.infer<typeof reviewCreateSchema>;

/** Storefront: a product's published reviews ("Load more" asks for the next page). */
/** `?verified=true` → true; absent or "false" → false. */
const queryFlag = z
  .enum(["true", "false"])
  .optional()
  .transform((v) => v === "true");

export const storefrontReviewsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(500).default(1),
    page_size: z.coerce.number().int().min(1).max(20).default(5),
    sort: z.enum(STOREFRONT_REVIEW_SORTS).default("newest"),
    rating: z.coerce.number().int().min(1).max(5).optional(),
    /** "With photos" (a photo or a video) and "Verified buyers" filters. */
    media: z.enum(["any", "with"]).default("any"),
    verified: queryFlag,
  })
  .strict();
export type StorefrontReviewsQuery = z.infer<typeof storefrontReviewsQuerySchema>;

/** Storefront: the whole store's reviews (All reviews page and the store-wide widgets). */
export const storefrontStoreReviewsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(500).default(1),
    page_size: z.coerce.number().int().min(1).max(24).default(10),
    sort: z.enum(STOREFRONT_REVIEW_SORTS).default("newest"),
    rating: z.coerce.number().int().min(1).max(5).optional(),
    /** This many stars and up (carousels show 4★+). */
    min_rating: z.coerce.number().int().min(1).max(5).optional(),
    /** Only reviews with a photo, or with a video. */
    media: z.enum(["any", "with", "photo", "video"]).default("any"),
    verified: queryFlag,
  })
  .strict();
export type StorefrontStoreReviewsQuery = z.infer<typeof storefrontStoreReviewsQuerySchema>;

/** Storefront: a shopper reports a review. */
export const reviewReportSchema = z
  .object({ reason: z.enum(REVIEW_REPORT_REASONS).default("other") })
  .strict();
export type ReviewReportInput = z.infer<typeof reviewReportSchema>;

/** Storefront: reviews for the home-page carousel. */
export const storefrontFeaturedReviewsQuerySchema = z
  .object({ limit: z.coerce.number().int().min(1).max(12).default(8) })
  .strict();
export type StorefrontFeaturedReviewsQuery = z.infer<typeof storefrontFeaturedReviewsQuerySchema>;

const formInt = (min: number, max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
    z.number().int().min(min).max(max),
  );
const optionalUuid = z.preprocess(
  (v) => (typeof v === "string" ? v.trim() || undefined : v),
  z.uuid().optional(),
);
const optionalText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" ? v.trim() : v),
    z.string().max(max).optional().default(""),
  );

/**
 * Answers to the store's extra questions, sent by the forms as JSON:
 * `{"<question id>": "yes" | "no" | "1"–"5" | "<option>"}`. Checked against the questions.
 */
const answersField = z.preprocess(
  (v) => {
    if (typeof v !== "string") return v ?? {};
    if (!v.trim()) return {};
    try {
      return JSON.parse(v);
    } catch {
      return v;
    }
  },
  z
    .record(z.uuid(), z.string().max(REVIEW_ATTRIBUTE_LABEL_MAX))
    .refine((r) => Object.keys(r).length <= REVIEW_ATTRIBUTE_MAX, "Too many answers"),
);

/**
 * A review written through the link in a review-request email (multipart fields;
 * photos come as files). `keep_media_ids`: photos of the earlier review to keep when
 * editing, comma-separated.
 */
export const reviewRequestSubmitSchema = z
  .object({
    product_id: z.uuid({ message: "Choose a product" }),
    rating: formInt(1, 5).describe("Stars, 1–5"),
    title: optionalText(120),
    body: optionalText(5000),
    author_name: z.preprocess(
      (v) => (typeof v === "string" ? v.trim() : v),
      z.string().min(1, "Enter the name to show").max(80),
    ),
    keep_media_ids: z.preprocess(
      (v) =>
        typeof v === "string"
          ? v
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean)
          : (v ?? []),
      z.array(z.uuid()).max(6),
    ),
    /** A video uploaded first through /storefront/review-videos. */
    video_id: optionalUuid,
    answers: answersField,
  })
  .strict();
export type ReviewRequestSubmitInput = z.infer<typeof reviewRequestSubmitSchema>;

/**
 * A review from the product page's "Write a review" form (multipart; photos as files).
 * `website` is a honeypot (people leave it empty); `elapsed_ms` is how long the form was open.
 */
export const storefrontReviewSubmitSchema = z
  .object({
    rating: formInt(1, 5),
    title: optionalText(120),
    body: optionalText(5000),
    author_name: z.preprocess(
      (v) => (typeof v === "string" ? v.trim() : v),
      z.string().min(1, "Enter the name to show").max(80),
    ),
    /** Required unless a signed-in customer writes it (their account email is used). */
    author_email: z.preprocess(
      (v) => (typeof v === "string" ? v.trim().toLowerCase() || undefined : v),
      z.email("Enter a valid email address").max(254).optional(),
    ),
    /** A video uploaded first through /storefront/review-videos. */
    video_id: optionalUuid,
    answers: answersField,
    website: z.string().max(500).optional().default(""),
    elapsed_ms: z.preprocess(
      (v) => (typeof v === "string" && v.trim() !== "" ? Number(v) : v),
      z.number().int().min(0).max(86_400_000).optional(),
    ),
  })
  .strict();
export type StorefrontReviewSubmitInput = z.infer<typeof storefrontReviewSubmitSchema>;

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), "Not a date");

/**
 * Apps → Reviews → Dashboard: the period, as whole days (UTC). Defaults to the last
 * 30 days including today; at most a year.
 */
export const reviewsDashboardQuerySchema = z
  .object({ from: day.optional(), to: day.optional() })
  .strict()
  .transform((q, ctx) => {
    const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00Z");
    const to = new Date((q.to ? Date.parse(`${q.to}T00:00:00Z`) : today.getTime()) + 86_400_000);
    const from = q.from
      ? new Date(`${q.from}T00:00:00Z`)
      : new Date(to.getTime() - 30 * 86_400_000);
    if (from >= to) ctx.addIssue({ code: "custom", path: ["from"], message: "Start after end" });
    else if (to.getTime() - from.getTime() > 366 * 86_400_000)
      ctx.addIssue({ code: "custom", path: ["from"], message: "At most a year at a time" });
    return { from, to };
  });
export type ReviewsDashboardQuery = z.infer<typeof reviewsDashboardQuerySchema>;

/** Send request (order page): optionally only some of the order's products, up to 5. */
export const reviewRequestSendSchema = z
  .object({
    order_id: z.uuid(),
    product_ids: z.array(z.uuid()).max(5).default([]),
  })
  .strict();
export type ReviewRequestSendInput = z.infer<typeof reviewRequestSendSchema>;

/** Settings → Emails: the editor's unsaved draft of one email, for preview and test send. */
export { reviewEmailOverrideSchema as reviewEmailDraftSchema } from "./apps.js";

/** An open or a click of a review request email, reported by the storefront (§6.2). */
export const reviewEmailEventSchema = z
  .object({
    token: z.string().regex(/^[\w-]{23}\.[\w-]{22}$/),
    kind: z.enum(["open", "click"]),
  })
  .strict();
export type ReviewEmailEventInput = z.infer<typeof reviewEmailEventSchema>;

/** Ask past customers (Collecting → More options): orders shipped in the last N days. Once only. */
export const reviewPastOrdersSchema = z
  .object({ days: z.union([z.literal(30), z.literal(60), z.literal(90)]) })
  .strict();
export type ReviewPastOrdersInput = z.infer<typeof reviewPastOrdersSchema>;

/**
 * A shopper's review video, step 1 (JSON): where to send the file. Allowed through a
 * review-request link (`token`) or, when the store allows it, the product page's form
 * (`product_handle`).
 */
export const reviewVideoStartSchema = z
  .object({
    filename: z.string().trim().min(1).max(255),
    mime_type: z.enum(["video/mp4", "video/webm", "video/quicktime"]),
    size_bytes: z
      .number()
      .int()
      .min(1)
      .max(100 * 1024 * 1024, "Videos can be up to 100 MB"),
    checksum_sha256: z.string().regex(/^[0-9a-f]{64}$/),
    token: z.string().max(60).optional(),
    product_handle: z.string().max(200).optional(),
  })
  .strict()
  .refine((v) => Boolean(v.token) !== Boolean(v.product_handle), {
    message: "Give the review link or the product",
    path: ["token"],
  });
export type ReviewVideoStartInput = z.infer<typeof reviewVideoStartSchema>;

export { REVIEW_VIDEO_MAX_SECONDS, REVIEW_VIDEO_MAX_BYTES };

/** Step 2 (multipart): register the uploaded review video with its cover frame. */
export const reviewVideoCompleteSchema = videoCompleteSchema
  .extend({
    // Half a second of slack for how browsers round a clip's length.
    duration_ms: z.coerce
      .number()
      .int()
      .min(0)
      .max(
        REVIEW_VIDEO_MAX_SECONDS * 1000 + 500,
        `Videos can be up to ${REVIEW_VIDEO_MAX_SECONDS} seconds long`,
      ),
    token: z.string().max(60).optional(),
    product_handle: z.string().max(200).optional(),
  })
  .refine((v) => Boolean(v.token) !== Boolean(v.product_handle), {
    message: "Give the review link or the product",
    path: ["token"],
  });
export type ReviewVideoCompleteInput = z.output<typeof reviewVideoCompleteSchema>;

// ───────────── Extra questions on the review form (docs/APPS.md §6.11) ─────────────

const attrLabel = z
  .string()
  .trim()
  .min(1, "Can't be empty")
  .max(REVIEW_ATTRIBUTE_LABEL_MAX, `Up to ${REVIEW_ATTRIBUTE_LABEL_MAX} characters`);

const attributeFields = {
  question: z.string().trim().min(1, "Enter the question").max(120),
  labels: z.array(attrLabel).max(REVIEW_ATTRIBUTE_CHOICES_MAX),
  required: z.boolean(),
  /** Empty: every product. */
  product_ids: z
    .array(z.uuid())
    .max(REVIEW_ATTRIBUTE_PRODUCTS_MAX, `Up to ${REVIEW_ATTRIBUTE_PRODUCTS_MAX} products`),
  enabled: z.boolean(),
};

/** The labels a kind needs: five names for a scale, 2–10 different options for a choice. */
export function reviewAttributeLabelIssues(
  kind: (typeof REVIEW_ATTRIBUTE_KINDS)[number],
  labels: readonly string[],
): string | null {
  if (kind === "recommend") return null;
  if (kind === "scale") return labels.length === 5 ? null : "Name all five points";
  if (labels.length < 2) return "Add at least two options";
  const seen = new Set(labels.map((l) => l.toLowerCase()));
  return seen.size === labels.length ? null : "Each option must be different";
}

/** Settings → Collecting → Extra questions: add one. */
export const reviewAttributeCreateSchema = z
  .object({
    kind: z.enum(REVIEW_ATTRIBUTE_KINDS),
    ...attributeFields,
    labels: attributeFields.labels.default([]),
    required: attributeFields.required.default(false),
    product_ids: attributeFields.product_ids.default([]),
    enabled: attributeFields.enabled.default(true),
  })
  .strict()
  .superRefine((v, ctx) => {
    const issue = reviewAttributeLabelIssues(v.kind, v.labels);
    if (issue) ctx.addIssue({ code: "custom", path: ["labels"], message: issue });
  })
  .transform((v) => ({ ...v, labels: v.kind === "recommend" ? [] : v.labels }));
export type ReviewAttributeCreateInput = z.infer<typeof reviewAttributeCreateSchema>;

/** Change a question (its kind stays: answers already given depend on it). */
export const reviewAttributeUpdateSchema = z
  .object({
    question: attributeFields.question.optional(),
    labels: attributeFields.labels.optional(),
    required: attributeFields.required.optional(),
    product_ids: attributeFields.product_ids.optional(),
    enabled: attributeFields.enabled.optional(),
  })
  .strict();
export type ReviewAttributeUpdateInput = z.infer<typeof reviewAttributeUpdateSchema>;

/** The questions in their new order (every one of the store's questions, once). */
export const reviewAttributeOrderSchema = z
  .object({ ids: z.array(z.uuid()).min(1).max(REVIEW_ATTRIBUTE_MAX) })
  .strict()
  .refine((v) => new Set(v.ids).size === v.ids.length, {
    path: ["ids"],
    message: "Each question once",
  });
export type ReviewAttributeOrderInput = z.infer<typeof reviewAttributeOrderSchema>;

// ───────────── Questions (docs/APPS.md §6.12) ─────────────

const questionText = z
  .string()
  .trim()
  .min(1, "Please enter a question")
  .max(1000, "Up to 1,000 characters");
const answerText = z.string().trim().min(1, "Enter the answer").max(3000, "Up to 3,000 characters");

/** Apps → Reviews → Questions: one tab, search, product, page. */
export const questionListQuerySchema = paginationQuerySchema
  .extend({
    status: z.enum([...QUESTION_STATUSES, "all"]).default("pending"),
    q: z.string().trim().max(200).optional(),
    product_id: z.uuid().optional(),
  })
  .strict();
export type QuestionListQuery = z.infer<typeof questionListQuerySchema>;

/** The store adds a question (and usually its answer) to a product. */
export const questionCreateSchema = z
  .object({
    product_id: z.uuid({ message: "Choose a product" }),
    body: questionText,
    answer: answerText.optional(),
    /** Shown with the question; defaults to the store's name. */
    asker_name: z.string().trim().min(1).max(80).optional(),
  })
  .strict();
export type QuestionCreateInput = z.infer<typeof questionCreateSchema>;

/**
 * Answer, edit or hide. Answering publishes the question; the asker is emailed the first
 * time. `status: "hidden"` takes it off the product page; `"shown"` brings it back.
 */
export const questionUpdateSchema = z
  .object({
    body: questionText.optional(),
    answer: answerText.optional(),
    visibility: z.enum(["hidden", "shown"]).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");
export type QuestionUpdateInput = z.infer<typeof questionUpdateSchema>;

/** Answered questions on the product page. */
export const storefrontQuestionsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).max(1000).default(1),
    page_size: z.coerce.number().int().min(1).max(20).default(5),
  })
  .strict();
export type StorefrontQuestionsQuery = z.infer<typeof storefrontQuestionsQuerySchema>;

/** "Ask a question" on the product page. `website` is a honeypot; `elapsed_ms` time on form. */
export const storefrontQuestionSubmitSchema = z
  .object({
    body: questionText,
    asker_name: z.string().trim().min(1, "Please enter a name").max(80),
    /** Required unless a signed-in customer asks (their account email is used). */
    asker_email: z.preprocess(
      (v) => (typeof v === "string" ? v.trim().toLowerCase() || undefined : v),
      z.email("Please enter an email address").max(254).optional(),
    ),
    website: z.string().max(500).optional().default(""),
    elapsed_ms: z.number().int().min(0).max(86_400_000).optional(),
  })
  .strict();
export type StorefrontQuestionSubmitInput = z.infer<typeof storefrontQuestionSubmitSchema>;

/** "Add highlight": a sentence (or part of one) from the review's own text. */
export const reviewHighlightCreateSchema = z.object({
  text: z
    .string()
    .trim()
    .min(REVIEW_HIGHLIGHT_MIN_LENGTH, `Choose at least ${REVIEW_HIGHLIGHT_MIN_LENGTH} characters`)
    .max(REVIEW_HIGHLIGHT_MAX_LENGTH, `Up to ${REVIEW_HIGHLIGHT_MAX_LENGTH} characters`),
});
export type ReviewHighlightCreateInput = z.infer<typeof reviewHighlightCreateSchema>;

export const storefrontHighlightsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(10).default(3),
});
export type StorefrontHighlightsQuery = z.infer<typeof storefrontHighlightsQuerySchema>;
