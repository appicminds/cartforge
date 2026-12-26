import { Injectable } from "@nestjs/common";
import type { Prisma } from "@cartforge/database";
import { reviewerName, type ReviewGoogleFeedView } from "@cartforge/types";
import type { ReviewsSettings } from "@cartforge/validation";
import { AppException } from "@cartforge/server-kit/errors";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { DomainsService } from "../platform/domains.service";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { googleReviewFeed, type FeedReview } from "./review-google-feed";

/** The public feed's path on the storefront (apps/storefront/src/app/reviews/google-shopping.xml). */
export const GOOGLE_FEED_PATH = "/reviews/google-shopping.xml";
/** Newest reviews in one feed; Google reads it again every day. */
const FEED_LIMIT = 5000;
const GTIN = /^\d{8,14}$/;

/**
 * Reviews Google may show: published, with text, written by shoppers (not added by the
 * store), on products for sale.
 */
const inFeed = (storeId: string): Prisma.ReviewWhereInput => ({
  store_id: storeId,
  status: "published",
  body: { not: "" },
  source: { not: "admin" },
  product: { status: "active", deleted_at: null },
});

/** Settings → Collecting → Google Shopping (docs/APPS.md §6.14). */
@Injectable()
export class ReviewGoogleFeedService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly extensions: ExtensionsService,
    private readonly domains: DomainsService,
  ) {}

  async view(storeId: string): Promise<ReviewGoogleFeedView> {
    const s = await this.settings(storeId);
    const where = inFeed(storeId);
    const [url, count, newest] = await Promise.all([
      this.domains.storefrontLink(storeId, GOOGLE_FEED_PATH),
      this.prisma.review.count({ where }),
      this.prisma.review.aggregate({ where, _max: { updated_at: true } }),
    ]);
    return {
      url,
      enabled: s.google_feed_enabled,
      review_count: count,
      last_updated: newest._max.updated_at?.toISOString() ?? null,
    };
  }

  /** The XML Merchant Center reads. Not found while the merchant has the feed turned off. */
  async xml(storeId: string): Promise<string> {
    const s = await this.settings(storeId);
    if (!s.google_feed_enabled) throw AppException.notFound("Feed");
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: {
        name: true,
        handle: true,
        domains: { where: { is_primary: true, status: "active" } },
      },
    });
    const origin = this.domains.primaryUrl(store.domains);
    const link = (path: string) =>
      origin ? `${origin}${path}` : (this.domains.previewUrl(store.handle, path) ?? path);
    const rows = await this.prisma.review.findMany({
      where: inFeed(storeId),
      orderBy: [{ submitted_at: "desc" }, { id: "desc" }],
      take: FEED_LIMIT,
      select: {
        id: true,
        rating: true,
        title: true,
        body: true,
        author_name: true,
        submitted_at: true,
        source: true,
        product: {
          select: {
            id: true,
            handle: true,
            title: true,
            vendor: true,
            variants: { where: { deleted_at: null }, select: { sku: true, barcode: true } },
          },
        },
      },
    });
    const prefix = s.google_feed_id_prefix;
    const reviews: FeedReview[] = rows.map((r) => {
      const p = r.product;
      const url = link(`/products/${p.handle}`);
      const skus =
        s.google_feed_id_source === "sku"
          ? [...new Set(p.variants.map((v) => v.sku).filter((x): x is string => !!x))]
          : s.google_feed_id_source === "id"
            ? [p.id]
            : [];
      const gtins =
        s.google_feed_id_source === "barcode"
          ? [...new Set(p.variants.map((v) => v.barcode?.trim() ?? "").filter((x) => GTIN.test(x)))]
          : [];
      return {
        id: r.id,
        rating: r.rating,
        title: r.title,
        body: r.body,
        author_name: reviewerName(r.author_name, s.name_format),
        submitted_at: r.submitted_at,
        solicited: r.source === "email_request",
        url: `${url}#review-${r.id}`,
        product: {
          title: p.title,
          url,
          brand: p.vendor?.trim() || null,
          skus: skus.map((x) => `${prefix}${x}`),
          gtins,
        },
      };
    });
    return googleReviewFeed(store.name, reviews);
  }

  private async settings(storeId: string): Promise<ReviewsSettings> {
    await this.extensions.assertInstalled(storeId, "reviews");
    return (await this.extensions.settingsOf(storeId, "reviews")) as ReviewsSettings;
  }
}
