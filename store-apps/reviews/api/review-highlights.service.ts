import { HttpStatus, Injectable } from "@nestjs/common";
import {
  ERROR_CODES,
  REVIEW_HIGHLIGHTS_PER_REVIEW,
  reviewerName,
  type ReviewView,
  type StorefrontReviewHighlight,
} from "@cartforge/types";
import type {
  ReviewHighlightCreateInput,
  ReviewsSettings,
  StorefrontHighlightsQuery,
} from "@cartforge/validation";
import { AuditService } from "@cartforge/server-kit/audit";
import { AppException } from "@cartforge/server-kit/errors";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { ReviewsService, type ReviewActor } from "./reviews.service";

/** Spaces and line breaks don't matter when matching a highlight to its review. */
const squash = (t: string) => t.replace(/\s+/g, " ").trim();

/**
 * Highlights (docs/APPS.md §6.13): sentences the store picks from a review's own text. The
 * Review highlights block shows the newest ones of the product's published reviews. A
 * highlight whose words are no longer in the review (the reviewer rewrote it) isn't shown.
 */
@Injectable()
export class ReviewHighlightsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly extensions: ExtensionsService,
    private readonly reviews: ReviewsService,
  ) {}

  async add(
    reviewId: string,
    input: ReviewHighlightCreateInput,
    actor: ReviewActor,
  ): Promise<ReviewView> {
    const storeId = actor.store_id;
    const text = squash(input.text);
    await this.prisma.$transaction(async (tx) => {
      // One change at a time per review, so the limit holds.
      const [review] = await tx.$queryRaw<{ id: string; product_id: string; body: string }[]>`
        SELECT id, product_id, body FROM "reviews"."reviews"
        WHERE id = ${reviewId}::uuid AND store_id = ${storeId}::uuid FOR UPDATE`;
      if (!review) throw AppException.notFound("Review");
      if (!squash(review.body).includes(text))
        throw AppException.validation([
          {
            path: "text",
            message: "Choose words from the review itself",
            code: "not_in_review",
          },
        ]);
      const existing = await tx.reviewHighlight.findMany({
        where: { review_id: reviewId },
        select: { text: true },
      });
      if (existing.some((h) => h.text === text))
        throw new AppException(
          ERROR_CODES.CONFLICT,
          "This highlight is already added.",
          HttpStatus.CONFLICT,
        );
      if (existing.length >= REVIEW_HIGHLIGHTS_PER_REVIEW)
        throw new AppException(
          ERROR_CODES.CONFLICT,
          `A review can have up to ${REVIEW_HIGHLIGHTS_PER_REVIEW} highlights. Remove one first.`,
          HttpStatus.CONFLICT,
        );
      const h = await tx.reviewHighlight.create({
        data: { store_id: storeId, review_id: reviewId, product_id: review.product_id, text },
      });
      await this.audit.recordIn(tx, {
        action: "reviews.highlight_added",
        resource_type: "review",
        resource_id: reviewId,
        store_id: storeId,
        actor_user_id: actor.user_id,
        request_id: actor.request_id,
        metadata: { highlight_id: h.id },
      });
    });
    return this.reviews.get(storeId, reviewId);
  }

  async remove(reviewId: string, highlightId: string, actor: ReviewActor): Promise<ReviewView> {
    const storeId = actor.store_id;
    const h = await this.prisma.reviewHighlight.findFirst({
      where: { id: highlightId, review_id: reviewId, store_id: storeId },
      select: { id: true },
    });
    if (!h) throw AppException.notFound("Highlight");
    await this.prisma.$transaction(async (tx) => {
      await tx.reviewHighlight.delete({ where: { id: h.id } });
      await this.audit.recordIn(tx, {
        action: "reviews.highlight_removed",
        resource_type: "review",
        resource_id: reviewId,
        store_id: storeId,
        actor_user_id: actor.user_id,
        request_id: actor.request_id,
        metadata: { highlight_id: h.id },
      });
    });
    return this.reviews.get(storeId, reviewId);
  }

  /** The product page's highlights: newest first, from published reviews. Public data only. */
  async forProduct(
    storeId: string,
    handle: string,
    q: StorefrontHighlightsQuery,
  ): Promise<StorefrontReviewHighlight[]> {
    await this.extensions.assertInstalled(storeId, "reviews");
    const product = await this.prisma.product.findFirst({
      where: { store_id: storeId, handle, status: "active", deleted_at: null },
      select: { id: true },
    });
    if (!product) throw AppException.notFound("Product");
    const rows = await this.prisma.reviewHighlight.findMany({
      where: { store_id: storeId, product_id: product.id, review: { status: "published" } },
      orderBy: [{ created_at: "desc" }, { id: "desc" }],
      // A few spare, for any that no longer match their review.
      take: q.limit + 5,
      select: {
        id: true,
        text: true,
        review: { select: { body: true, author_name: true, rating: true, verified: true } },
      },
    });
    const settings = (await this.extensions.settingsOf(
      storeId,
      "reviews",
    )) as ReviewsSettings | null;
    const names = settings?.name_format ?? "full";
    return rows
      .filter((h) => squash(h.review.body).includes(h.text))
      .slice(0, q.limit)
      .map((h) => ({
        id: h.id,
        text: h.text,
        author_name: reviewerName(h.review.author_name, names),
        rating: h.review.rating,
        verified: h.review.verified,
      }));
  }
}
