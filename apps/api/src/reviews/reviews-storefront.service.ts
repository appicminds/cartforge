import { Injectable } from "@nestjs/common";
import type { Prisma } from "@cartforge/database";
import type {
  StorefrontFeaturedReview,
  StorefrontProductReviews,
  StorefrontRatingSummary,
  StorefrontReview,
} from "@cartforge/types";
import type {
  ReviewsSettings,
  StorefrontFeaturedReviewsQuery,
  StorefrontReviewsQuery,
} from "@cartforge/validation";
import { AppException } from "../common/app-exception";
import { ExtensionsService } from "../extensions/extensions.service";
import { mediaUrls } from "../media/media.mapper";
import { PrismaService } from "../prisma/prisma.service";

const PUBLIC_INCLUDE = {
  media: { orderBy: { position: "asc" }, include: { asset: { include: { derivatives: true } } } },
} as const satisfies Prisma.ReviewInclude;
type PublicRow = Prisma.ReviewGetPayload<{ include: typeof PUBLIC_INCLUDE }>;

const ORDER: Record<StorefrontReviewsQuery["sort"], Prisma.ReviewOrderByWithRelationInput[]> = {
  // Featured (pinned) reviews come first in the default order only.
  newest: [{ featured: "desc" }, { submitted_at: "desc" }, { id: "desc" }],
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
    const where: Prisma.ReviewWhereInput = q.rating
      ? { ...published, rating: q.rating }
      : published;
    const notByStore: Prisma.ReviewWhereInput = { ...published, source: { not: "admin" } };

    const [byRating, total, rows, rich, richRows] = await this.prisma.$transaction([
      this.prisma.review.groupBy({
        by: ["rating"],
        where: published,
        _count: { _all: true },
        orderBy: { rating: "asc" },
      }),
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

    const richCount = rich._count;
    return {
      form: settings?.storefront_form ?? "off",
      summary: summarize(byRating),
      data: rows.map(toPublic),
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
            reviews: richRows.map(toPublic),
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
      include: {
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
      },
      orderBy: [{ featured: "desc" }, { submitted_at: "desc" }, { id: "desc" }],
      take: q.limit,
    });
    return rows.map((r) => {
      const asset = r.product.media[0]?.asset;
      const u = asset ? mediaUrls(asset) : null;
      return {
        ...toPublic(r),
        product: {
          handle: r.product.handle,
          title: r.product.title,
          image_url: u ? (u.medium_url ?? u.url) : null,
        },
      };
    });
  }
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
  return { average: count ? round(sum / count) : 0, count, by_rating };
}

const round = (n: number) => Math.round(n * 100) / 100;

function toPublic(r: PublicRow): StorefrontReview {
  return {
    id: r.id,
    rating: r.rating,
    title: r.title,
    body: r.body,
    author_name: r.author_name,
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
    submitted_at: r.submitted_at.toISOString(),
  };
}
