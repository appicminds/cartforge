import {
  CUSTOMER_SESSIONS,
  MEDIA_UPLOADS,
  type CustomerSessions,
  type MediaUploads,
  type UploadedFile,
} from "@cartforge/server-kit/host";
import { createHash } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { ReviewStatus } from "@cartforge/database";
import { ERROR_CODES, type StorefrontReviewSubmitResult } from "@cartforge/types";
import type { ReviewsSettings, StorefrontReviewSubmitInput } from "@cartforge/validation";
import { AppException } from "@cartforge/server-kit/errors";
import { OutboxService } from "@cartforge/server-kit/outbox";
import { API_ENV, type ApiEnv } from "@cartforge/server-kit/config";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { RedisService } from "@cartforge/server-kit/redis";
import { reviewFlags } from "./review-checks";
import { reviewVideoId } from "./review-video-id";
import { checkAnswers, questionsFor, saveAnswers } from "./review-answers";
import { setReviewPhotos, uploadReviewPhotos } from "./review-photos";
import { ReviewNotificationsService } from "./review-notifications.service";
import { ReviewRewardsService } from "./review-rewards.service";
import { ReviewsService } from "./reviews.service";

/** Reviews from one address (IP hash) per product per day (docs/APPS.md §3.6). */
const PER_IP_PER_PRODUCT = 3;
const DAY = 86_400_000;
/** People take longer than this to rate and write; faster means a script. */
const MIN_FORM_MS = 3000;

export interface ReviewFormContext {
  customerToken?: string;
  ip?: string;
}

/**
 * The product page's "Write a review" form (docs/APPS.md §3.1). Open to anyone or to
 * signed-in customers, per the store's settings. A signed-in customer who bought the
 * product is a verified buyer. Spam rules: a hidden honeypot field, a minimum time on
 * the form, 3 per product per address per day, and links or bad language: anything
 * suspicious waits in Pending rather than being refused.
 */
@Injectable()
export class ReviewFormService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly extensions: ExtensionsService,
    @Inject(CUSTOMER_SESSIONS) private readonly accounts: CustomerSessions,
    @Inject(MEDIA_UPLOADS) private readonly media: MediaUploads,
    private readonly reviews: ReviewsService,
    private readonly rewards: ReviewRewardsService,
    private readonly outbox: OutboxService,
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly notifications: ReviewNotificationsService,
  ) {}

  private ipHash(ip: string | undefined): string | null {
    if (!ip) return null;
    return createHash("sha256").update(`${this.env.SESSION_SECRET}:review-ip:${ip}`).digest("hex");
  }

  async submit(
    storeId: string,
    handle: string,
    input: StorefrontReviewSubmitInput,
    files: UploadedFile[],
    ctx: ReviewFormContext,
  ): Promise<StorefrontReviewSubmitResult> {
    await this.extensions.assertInstalled(storeId, "reviews");
    const s = (await this.extensions.settingsOf(storeId, "reviews")) as ReviewsSettings | null;
    if (!s || s.storefront_form === "off") throw AppException.notFound("Review form");
    const product = await this.prisma.product.findFirst({
      where: { store_id: storeId, handle, status: "active", deleted_at: null },
      select: { id: true },
    });
    if (!product) throw AppException.notFound("Product");

    const customerId = await this.accounts.resolve(storeId, ctx.customerToken);
    if (s.storefront_form === "customers" && !customerId)
      throw new AppException(
        ERROR_CODES.UNAUTHENTICATED,
        "Sign in to write a review.",
        HttpStatus.UNAUTHORIZED,
      );
    const customer = customerId
      ? await this.prisma.customer.findFirst({
          where: { id: customerId, store_id: storeId },
          select: { id: true, email: true },
        })
      : null;
    const email = (customer?.email ?? input.author_email)?.toLowerCase();
    if (!email)
      throw AppException.validation([
        { path: "author_email", message: "Enter your email address", code: "required" },
      ]);

    const ipHash = this.ipHash(ctx.ip);
    const now = new Date();
    if (ipHash) {
      const recent = await this.prisma.review.count({
        where: {
          store_id: storeId,
          product_id: product.id,
          submitted_ip_hash: ipHash,
          submitted_at: { gte: new Date(now.getTime() - DAY) },
        },
      });
      if (recent >= PER_IP_PER_PRODUCT)
        throw new AppException(
          ERROR_CODES.RATE_LIMITED,
          "You've sent several reviews of this product today. Please try again tomorrow.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
    }

    const already = () =>
      new AppException(
        ERROR_CODES.CONFLICT,
        "You've already reviewed this product.",
        HttpStatus.CONFLICT,
      );
    const dup = await this.prisma.review.findFirst({
      where: {
        store_id: storeId,
        product_id: product.id,
        author_email: email,
        status: { not: "spam" },
      },
      select: { id: true },
    });
    if (dup) throw already();

    // A signed-in customer who bought it: verified, tied to an order not reviewed yet.
    let orderId: string | null = null;
    if (customer) {
      const orders = await this.prisma.order.findMany({
        where: {
          store_id: storeId,
          customer_id: customer.id,
          status: { notIn: ["canceled", "refunded"] },
          items: { some: { product_id: product.id } },
        },
        select: { id: true },
        orderBy: { placed_at: "desc" },
      });
      if (orders.length) {
        const reviewed = await this.prisma.review.findMany({
          where: { product_id: product.id, order_id: { in: orders.map((o) => o.id) } },
          select: { order_id: true },
        });
        const used = new Set(reviewed.map((r) => r.order_id));
        orderId = orders.find((o) => !used.has(o.id))?.id ?? null;
        if (!orderId) throw already();
      }
    }

    // Answers are checked before any photo is stored.
    const asked = await questionsFor(this.prisma, storeId, product.id);
    const answers = checkAnswers(asked, input.answers);
    const mediaIds = [
      ...(await uploadReviewPhotos(this.media, storeId, files)),
      ...(input.video_id
        ? [await reviewVideoId(this.prisma, this.redis, storeId, input.video_id, null)]
        : []),
    ];
    const bot = input.website.trim() !== "";
    const hurried = input.elapsed_ms !== undefined && input.elapsed_ms < MIN_FORM_MS;
    const flagged =
      reviewFlags([input.title, input.body, input.author_name], s.blocked_words).length > 0;
    const min = s.auto_publish_min_rating;
    const status: ReviewStatus = bot
      ? "spam"
      : !hurried && !flagged && min > 0 && input.rating >= min
        ? "published"
        : "pending";

    const row = await this.prisma.$transaction(async (tx) => {
      // Two submits at once (a double click, a retry): one review, the other gets 409.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`review-form:${storeId}:${product.id}:${email}`}, 0))`;
      const again = await tx.review.findFirst({
        where: {
          store_id: storeId,
          product_id: product.id,
          author_email: email,
          status: { not: "spam" },
        },
        select: { id: true },
      });
      if (again) throw already();
      const r = await tx.review.create({
        data: {
          store_id: storeId,
          product_id: product.id,
          order_id: orderId,
          customer_id: customer?.id ?? null,
          rating: input.rating,
          title: input.title || null,
          body: input.body,
          author_name: input.author_name,
          author_email: email,
          status,
          source: "storefront",
          verified: !!orderId,
          submitted_ip_hash: ipHash,
          submitted_at: now,
          published_at: status === "published" ? now : null,
        },
      });
      await setReviewPhotos(tx, storeId, r.id, mediaIds);
      await saveAnswers(
        tx,
        storeId,
        r.id,
        asked.map((q) => q.id),
        answers,
      );
      await this.reviews.refreshRatings(tx, [product.id]);
      const emit = (event: string) =>
        this.outbox.emit(tx, {
          store_id: storeId,
          event_type: event,
          resource_type: "review",
          resource_id: r.id,
          payload: { product_id: product.id, source: "storefront" },
        });
      await emit("review.created");
      if (status === "published") await emit("review.published");
      return r;
    });
    if (status === "published") await this.rewards.afterPublish(storeId, [row.id]);
    await this.notifications.newReview(storeId, row.id);
    // A bot sees the same answer as a person whose review waits for approval.
    return { status: status === "published" ? "published" : "pending", verified: row.verified };
  }
}
