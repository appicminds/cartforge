import { createHash } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@cartforge/database";
import {
  ERROR_CODES,
  reviewerName,
  type ReviewNameFormat,
  type ReviewReportReason,
  type StorefrontFeaturedReview,
  type StorefrontProductReviews,
  type StorefrontRatingSummary,
  type StorefrontReview,
  type StorefrontReviewVote,
  type StorefrontStoreReviews,
} from "@cartforge/types";
import type {
  ReviewsSettings,
  StorefrontFeaturedReviewsQuery,
  StorefrontReviewsQuery,
  StorefrontStoreReviewsQuery,
} from "@cartforge/validation";
import { RateLimitService } from "@cartforge/server-kit/rate-limit";
import { AppException } from "@cartforge/server-kit/errors";
import { API_ENV, type ApiEnv } from "@cartforge/server-kit/config";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { mediaUrls } from "@cartforge/server-kit/media-mapper";
import { PrismaService } from "@cartforge/server-kit/prisma";
import {
  ANSWERS_INCLUDE,
  answerViews,
  attributeSummary,
  questionsFor,
  toQuestion,
} from "./review-answers";

const PUBLIC_INCLUDE = {
  media: { orderBy: { position: "asc" }, include: { asset: { include: { derivatives: true } } } },
  ...ANSWERS_INCLUDE,
} as const satisfies Prisma.ReviewInclude;
type PublicRow = Prisma.ReviewGetPayload<{ include: typeof PUBLIC_INCLUDE }>;

/** A review with its product's title, handle and first picture (store-wide widgets). */
const WITH_PRODUCT = {
  ...PUBLIC_INCLUDE,
  product: {
    select: {
      handle: true,
      title: true,
      media: {
        orderBy: [{ is_primary: "desc" }, { position: "asc" }],
        take: 1,
        include: { asset: { include: { derivatives: true } } },
      },
    },
  },
} as const satisfies Prisma.ReviewInclude;
type WithProductRow = Prisma.ReviewGetPayload<{ include: typeof WITH_PRODUCT }>;

const ORDER: Record<StorefrontReviewsQuery["sort"], Prisma.ReviewOrderByWithRelationInput[]> = {
  // Featured (pinned) reviews come first in the default order only.
  newest: [{ featured: "desc" }, { submitted_at: "desc" }, { id: "desc" }],
  oldest: [{ submitted_at: "asc" }, { id: "asc" }],
  most_helpful: [{ helpful_count: "desc" }, { submitted_at: "desc" }, { id: "desc" }],
  highest: [{ rating: "desc" }, { submitted_at: "desc" }, { id: "desc" }],
  lowest: [{ rating: "asc" }, { submitted_at: "desc" }, { id: "desc" }],
  with_photos: [{ media: { _count: "desc" } }, { submitted_at: "desc" }, { id: "desc" }],
};

/** Reviews in Google's structured data (enough for rich results, small page). */
const RICH_RESULT_REVIEWS = 5;

/**
 * Reviews app, shopper side (docs/APPS.md §3.3). Published reviews only, never
 * the reviewer's email, order, customer or IP. 404 when the app isn't installed,
 * so an uninstalled app leaves nothing on the storefront.
 */
@Injectable()
export class ReviewsStorefrontService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly extensions: ExtensionsService,
    private readonly limits: RateLimitService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async forProduct(
    storeId: string,
    handle: string,
    q: StorefrontReviewsQuery,
  ): Promise<StorefrontProductReviews> {
    await this.extensions.assertInstalled(storeId, "reviews");
    const settings = (await this.extensions.settingsOf(
      storeId,
      "reviews",
    )) as ReviewsSettings | null;
    const product = await this.prisma.product.findFirst({
      where: { store_id: storeId, handle, status: "active", deleted_at: null },
      select: { id: true },
    });
    if (!product) throw AppException.notFound("Product");

    const published: Prisma.ReviewWhereInput = {
      store_id: storeId,
      product_id: product.id,
      status: "published",
    };
    const where: Prisma.ReviewWhereInput = {
      AND: [published, ...filters(q)],
    };
    const notByStore: Prisma.ReviewWhereInput = { ...published, source: { not: "admin" } };

    const [byRating, withMedia, verified, total, rows, rich, richRows] =
      await this.prisma.$transaction([
        this.prisma.review.groupBy({
          by: ["rating"],
          where: published,
          _count: { _all: true },
          orderBy: { rating: "asc" },
        }),
        this.prisma.review.count({ where: { ...published, media: { some: {} } } }),
        this.prisma.review.count({ where: { ...published, verified: true } }),
        this.prisma.review.count({ where }),
        this.prisma.review.findMany({
          where,
          include: PUBLIC_INCLUDE,
          orderBy: ORDER[q.sort],
          skip: (q.page - 1) * q.page_size,
          take: q.page_size,
        }),
        this.prisma.review.aggregate({ where: notByStore, _avg: { rating: true }, _count: true }),
        this.prisma.review.findMany({
          where: notByStore,
          include: PUBLIC_INCLUDE,
          orderBy: ORDER.newest,
          take: RICH_RESULT_REVIEWS,
        }),
      ]);

    const [attributes, questions] = await Promise.all([
      attributeSummary(this.prisma, storeId, product.id),
      questionsFor(this.prisma, storeId, product.id),
    ]);
    const richCount = rich._count;
    const names = settings?.name_format ?? "full";
    return {
      form: settings?.storefront_form ?? "off",
      questions: questions.map(toQuestion),
      summary: { ...summarize(byRating), with_media: withMedia, verified, attributes },
      data: rows.map((r) => toPublic(r, names)),
      meta: {
        page: q.page,
        page_size: q.page_size,
        total,
        total_pages: Math.ceil(total / q.page_size),
      },
      rich_results: richCount
        ? {
            average: round(rich._avg.rating ?? 0),
            count: richCount,
            reviews: richRows.map((r) => toPublic(r, names)),
          }
        : null,
    };
  }

  /** Featured reviews first, then the newest 4★ and up, on products still for sale. */
  async featured(
    storeId: string,
    q: StorefrontFeaturedReviewsQuery,
  ): Promise<StorefrontFeaturedReview[]> {
    await this.extensions.assertInstalled(storeId, "reviews");
    const rows = await this.prisma.review.findMany({
      where: {
        store_id: storeId,
        status: "published",
        OR: [{ featured: true }, { rating: { gte: 4 } }],
        product: { status: "active", deleted_at: null },
      },
      include: WITH_PRODUCT,
      orderBy: [{ featured: "desc" }, { submitted_at: "desc" }, { id: "desc" }],
      take: q.limit,
    });
    const names = await this.nameFormat(storeId);
    return rows.map((r) => withProduct(r, names));
  }

  /**
   * The whole store's published reviews, on products still for sale: the All reviews page
   * and the store-wide widgets (carousels, photo strip, popup, badge).
   */
  async forStore(storeId: string, q: StorefrontStoreReviewsQuery): Promise<StorefrontStoreReviews> {
    await this.extensions.assertInstalled(storeId, "reviews");
    const published: Prisma.ReviewWhereInput = {
      store_id: storeId,
      status: "published",
      product: { status: "active", deleted_at: null },
    };
    const and: Prisma.ReviewWhereInput[] = [published];
    if (q.rating) and.push({ rating: q.rating });
    else if (q.min_rating) and.push({ rating: { gte: q.min_rating } });
    if (q.verified) and.push({ verified: true });
    if (q.media === "with") and.push({ media: { some: {} } });
    else if (q.media !== "any")
      and.push({
        media: {
          some: { asset: { mime_type: { startsWith: q.media === "video" ? "video/" : "image/" } } },
        },
      });
    const where: Prisma.ReviewWhereInput = { AND: and };
    const [byRating, withMedia, verified, total, rows] = await this.prisma.$transaction([
      this.prisma.review.groupBy({
        by: ["rating"],
        where: published,
        _count: { _all: true },
        orderBy: { rating: "asc" },
      }),
      this.prisma.review.count({ where: { ...published, media: { some: {} } } }),
      this.prisma.review.count({ where: { ...published, verified: true } }),
      this.prisma.review.count({ where }),
      this.prisma.review.findMany({
        where,
        include: WITH_PRODUCT,
        orderBy: ORDER[q.sort],
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
      }),
    ]);
    const names = await this.nameFormat(storeId);
    return {
      summary: { ...summarize(byRating), with_media: withMedia, verified },
      data: rows.map((r) => withProduct(r, names)),
      meta: {
        page: q.page,
        page_size: q.page_size,
        total,
        total_pages: Math.ceil(total / q.page_size),
      },
    };
  }

  /** "Helpful": once per shopper; a second press changes nothing. */
  async helpful(storeId: string, id: string, ip: string): Promise<StorefrontReviewVote> {
    const review = await this.publishedReview(storeId, id);
    await this.limits.hit(`review-vote:${storeId}:${ip}`, 60, 3600);
    const voter = this.shopperHash("vote", ip);
    return this.prisma.$transaction(async (tx) => {
      const added = await tx.reviewVote.createMany({
        data: [{ store_id: storeId, review_id: review.id, voter_hash: voter }],
        skipDuplicates: true,
      });
      if (!added.count) return { helpful_count: review.helpful_count };
      const r = await tx.review.update({
        where: { id: review.id },
        data: { helpful_count: { increment: 1 } },
        select: { helpful_count: true },
      });
      return { helpful_count: r.helpful_count };
    });
  }

  /** "Report": once per shopper; the store sees the count on the review. */
  async report(storeId: string, id: string, ip: string, reason: ReviewReportReason): Promise<void> {
    const review = await this.publishedReview(storeId, id);
    await this.limits.hit(`review-report:${storeId}:${ip}`, 20, 3600);
    const reporter = this.shopperHash("report", ip);
    await this.prisma.$transaction(async (tx) => {
      const added = await tx.reviewReport.createMany({
        data: [{ store_id: storeId, review_id: review.id, reporter_hash: reporter, reason }],
        skipDuplicates: true,
      });
      if (added.count)
        await tx.review.update({
          where: { id: review.id },
          data: { report_count: { increment: 1 } },
        });
    });
  }

  /** How reviewers' names show (Settings → Look). */
  private async nameFormat(storeId: string): Promise<ReviewNameFormat> {
    const s = (await this.extensions.settingsOf(storeId, "reviews")) as ReviewsSettings | null;
    return s?.name_format ?? "full";
  }

  private async publishedReview(storeId: string, id: string) {
    await this.extensions.assertInstalled(storeId, "reviews");
    const review = await this.prisma.review.findFirst({
      where: { id, store_id: storeId, status: "published" },
      select: { id: true, helpful_count: true },
    });
    if (!review) throw AppException.notFound("Review");
    return review;
  }

  /** A shopper, without keeping their address: salted, and different for votes and reports. */
  private shopperHash(kind: string, ip: string): string {
    if (!ip)
      throw new AppException(
        ERROR_CODES.VALIDATION_FAILED,
        "This couldn't be saved. Please try again.",
        HttpStatus.BAD_REQUEST,
      );
    return createHash("sha256")
      .update(`${this.env.SESSION_SECRET}:review-${kind}:${ip}`)
      .digest("hex");
  }
}

function withProduct(r: WithProductRow, names: ReviewNameFormat): StorefrontFeaturedReview {
  const asset = r.product.media[0]?.asset;
  const u = asset ? mediaUrls(asset) : null;
  return {
    ...toPublic(r, names),
    product: {
      handle: r.product.handle,
      title: r.product.title,
      image_url: u ? (u.medium_url ?? u.url) : null,
    },
  };
}

/** A product's review filters: stars, "With photos", "Verified buyers". */
function filters(q: StorefrontReviewsQuery): Prisma.ReviewWhereInput[] {
  const out: Prisma.ReviewWhereInput[] = [];
  if (q.rating) out.push({ rating: q.rating });
  if (q.media === "with") out.push({ media: { some: {} } });
  if (q.verified) out.push({ verified: true });
  return out;
}

function summarize(
  groups: { rating: number; _count: { _all?: number } | true | undefined }[],
): StorefrontRatingSummary {
  const by_rating: StorefrontRatingSummary["by_rating"] = [0, 0, 0, 0, 0];
  let sum = 0;
  let count = 0;
  for (const g of groups) {
    const n = typeof g._count === "object" ? (g._count._all ?? 0) : 0;
    by_rating[g.rating - 1] = n;
    sum += g.rating * n;
    count += n;
  }
  return {
    average: count ? round(sum / count) : 0,
    count,
    by_rating,
    with_media: 0,
    verified: 0,
    attributes: [],
  };
}

const round = (n: number) => Math.round(n * 100) / 100;

function toPublic(r: PublicRow, names: ReviewNameFormat): StorefrontReview {
  return {
    id: r.id,
    rating: r.rating,
    title: r.title,
    body: r.body,
    author_name: reviewerName(r.author_name, names),
    verified: r.verified,
    featured: r.featured,
    variant_title: r.variant_title,
    media: r.media.map((m) => {
      const u = mediaUrls(m.asset);
      return {
        url: u.url,
        thumbnail_url: u.thumb_url,
        alt: m.asset.alt_text,
        video_url: u.video_url,
      };
    }),
    reply:
      r.reply_body && r.replied_at
        ? { body: r.reply_body, replied_at: r.replied_at.toISOString() }
        : null,
    helpful_count: r.helpful_count,
    answers: answerViews(r.answers, { enabledOnly: true }),
    submitted_at: r.submitted_at.toISOString(),
  };
}
