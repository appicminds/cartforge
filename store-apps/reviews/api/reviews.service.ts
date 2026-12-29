import { Injectable } from "@nestjs/common";
import { Prisma } from "@cartforge/database";
import type {
  PaginationMeta,
  ReviewBulkResult,
  ReviewStats,
  ReviewStatus,
  ReviewView,
} from "@cartforge/types";
import type {
  ReviewBulkInput,
  ReviewCreateInput,
  ReviewListQuery,
  ReviewUpdateInput,
} from "@cartforge/validation";
import { addReviewsToTheme, type ThemeData } from "@cartforge/theme-engine";
import { AuditService } from "@cartforge/server-kit/audit";
import { AppException } from "@cartforge/server-kit/errors";
import { OutboxService } from "@cartforge/server-kit/outbox";
import { mediaUrls } from "@cartforge/server-kit/media-mapper";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { ANSWERS_INCLUDE, answerViews } from "./review-answers";
import { exportReviews } from "./review-export";
import { ReviewNotificationsService } from "./review-notifications.service";
import { ReviewRewardsService } from "./review-rewards.service";

export interface ReviewActor {
  store_id: string;
  user_id: string;
  request_id?: string;
}

type Tx = Prisma.TransactionClient;

const REVIEW_INCLUDE = {
  product: {
    select: {
      id: true,
      title: true,
      handle: true,
      media: {
        orderBy: [{ is_primary: "desc" }, { position: "asc" }],
        take: 1,
        include: { asset: { include: { derivatives: true } } },
      },
    },
  },
  media: {
    orderBy: { position: "asc" },
    include: { asset: { include: { derivatives: true } } },
  },
  ...ANSWERS_INCLUDE,
  highlights: {
    orderBy: { created_at: "asc" },
    select: { id: true, text: true, created_at: true },
  },
} as const satisfies Prisma.ReviewInclude;

type ReviewRow = Prisma.ReviewGetPayload<{ include: typeof REVIEW_INCLUDE }>;

const ORDER_BY: Record<ReviewListQuery["sort"], Prisma.ReviewOrderByWithRelationInput[]> = {
  newest: [{ submitted_at: "desc" }, { id: "desc" }],
  oldest: [{ submitted_at: "asc" }, { id: "asc" }],
  highest: [{ rating: "desc" }, { submitted_at: "desc" }, { id: "desc" }],
  lowest: [{ rating: "asc" }, { submitted_at: "desc" }, { id: "desc" }],
};

/**
 * Reviews app, admin side (docs/APPS.md §3.1 "Moderate"). Every change that can
 * alter what shoppers see recomputes the product's star average in the same
 * transaction, so `products.rating_avg/rating_count` are never stale.
 */
@Injectable()
export class ReviewsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
    private readonly rewards: ReviewRewardsService,
    private readonly notifications: ReviewNotificationsService,
  ) {}

  async list(
    storeId: string,
    q: ReviewListQuery,
  ): Promise<{ data: ReviewView[]; meta: PaginationMeta }> {
    const where: Prisma.ReviewWhereInput = { store_id: storeId };
    if (q.status !== "all") where.status = q.status;
    if (q.rating) where.rating = q.rating;
    if (q.product_id) where.product_id = q.product_id;
    if (q.verified !== undefined) where.verified = q.verified;
    if (q.featured !== undefined) where.featured = q.featured;
    if (q.has_media !== undefined) where.media = q.has_media ? { some: {} } : { none: {} };
    if (q.reported !== undefined) where.report_count = q.reported ? { gt: 0 } : 0;
    if (q.from) where.submitted_at = { gte: new Date(`${q.from}T00:00:00Z`) };
    if (q.q) {
      const contains = { contains: q.q, mode: "insensitive" as const };
      where.OR = [
        { author_name: contains },
        { author_email: contains },
        { title: contains },
        { body: contains },
        { product: { title: contains } },
      ];
    }
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.review.count({ where }),
      this.prisma.review.findMany({
        where,
        include: REVIEW_INCLUDE,
        orderBy: ORDER_BY[q.sort],
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
      }),
    ]);
    return {
      data: rows.map(view),
      meta: {
        page: q.page,
        page_size: q.page_size,
        total,
        total_pages: Math.max(1, Math.ceil(total / q.page_size)),
      },
    };
  }

  async stats(storeId: string, productId?: string): Promise<ReviewStats> {
    const scope: Prisma.ReviewWhereInput = { store_id: storeId };
    if (productId) scope.product_id = productId;
    const [byStatus, byRating] = await this.prisma.$transaction([
      this.prisma.review.groupBy({
        by: ["status"],
        where: scope,
        _count: { _all: true },
        orderBy: { status: "asc" },
      }),
      this.prisma.review.groupBy({
        by: ["rating"],
        where: { ...scope, status: "published" },
        _count: { _all: true },
        orderBy: { rating: "asc" },
      }),
    ]);
    const counts: Record<ReviewStatus, number> = { pending: 0, published: 0, hidden: 0, spam: 0 };
    for (const g of byStatus) counts[g.status] = countOf(g._count);
    const by_rating: ReviewStats["by_rating"] = [0, 0, 0, 0, 0];
    let sum = 0;
    for (const g of byRating) {
      const n = countOf(g._count);
      by_rating[g.rating - 1] = n;
      sum += g.rating * n;
    }
    const published = counts.published;
    return {
      average: published ? Math.round((sum / published) * 100) / 100 : 0,
      published,
      by_rating,
      counts,
    };
  }

  async get(storeId: string, id: string): Promise<ReviewView> {
    const row = await this.prisma.review.findFirst({
      where: { id, store_id: storeId },
      include: REVIEW_INCLUDE,
    });
    if (!row) throw AppException.notFound("Review");
    return view(row);
  }

  /** Added by the store: never verified, and kept out of Google rich results (§3.6). */
  async create(input: ReviewCreateInput, actor: ReviewActor): Promise<ReviewView> {
    const id = await this.prisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: { id: input.product_id, store_id: actor.store_id, deleted_at: null },
        select: { id: true },
      });
      if (!product)
        throw AppException.validation([{ path: "product_id", message: "Choose a product" }]);
      const now = new Date();
      const row = await tx.review.create({
        data: {
          store_id: actor.store_id,
          product_id: product.id,
          rating: input.rating,
          title: input.title,
          body: input.body,
          author_name: input.author_name,
          author_email: input.author_email,
          status: input.status,
          source: "admin",
          verified: false,
          submitted_at: input.submitted_at ?? now,
          published_at: input.status === "published" ? now : null,
        },
      });
      await this.refreshRatings(tx, [product.id]);
      await this.emit(tx, actor.store_id, "review.created", row.id, row.product_id);
      if (row.status === "published")
        await this.emit(tx, actor.store_id, "review.published", row.id, row.product_id);
      return row.id;
    });
    return this.get(actor.store_id, id);
  }

  async update(id: string, input: ReviewUpdateInput, actor: ReviewActor): Promise<ReviewView> {
    const firstReply = await this.prisma.$transaction(async (tx) => {
      const before = await tx.review.findFirst({ where: { id, store_id: actor.store_id } });
      if (!before) throw AppException.notFound("Review");
      const data: Prisma.ReviewUpdateInput = {};
      if (input.status && input.status !== before.status) {
        data.status = input.status;
        if (input.status === "published" && !before.published_at) data.published_at = new Date();
      }
      if (input.featured !== undefined) data.featured = input.featured;
      if (input.reply !== undefined) {
        data.reply_body = input.reply || null;
        data.replied_at = input.reply ? new Date() : null;
        data.replied_by = input.reply ? actor.user_id : null;
      }
      await tx.review.update({ where: { id }, data });
      if (data.status) {
        await this.refreshRatings(tx, [before.product_id]);
        if (data.status === "published")
          await this.emit(tx, actor.store_id, "review.published", id, before.product_id);
      }
      return Boolean(input.reply) && !before.reply_body;
    });
    if (input.status === "published") await this.rewards.afterPublish(actor.store_id, [id]);
    // The first public reply is emailed to the reviewer; edits aren't.
    if (firstReply) await this.notifications.replied(actor.store_id, id);
    return this.get(actor.store_id, id);
  }

  async remove(id: string, actor: ReviewActor): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      const row = await tx.review.findFirst({ where: { id, store_id: actor.store_id } });
      if (!row) throw AppException.notFound("Review");
      await this.deleteRows(tx, actor, [row]);
    });
  }

  /** One action on many reviews of this store; ids from other stores are ignored. */
  async bulk(input: ReviewBulkInput, actor: ReviewActor): Promise<ReviewBulkResult> {
    const result = await this.applyBulk(input, actor);
    if (input.action === "publish") await this.rewards.afterPublish(actor.store_id, input.ids);
    return result;
  }

  private applyBulk(input: ReviewBulkInput, actor: ReviewActor): Promise<ReviewBulkResult> {
    return this.prisma.$transaction(async (tx) => {
      const rows = await tx.review.findMany({
        where: { id: { in: input.ids }, store_id: actor.store_id },
        select: { id: true, product_id: true, status: true, published_at: true },
      });
      if (!rows.length) return { updated: 0 };
      const ids = rows.map((r) => r.id);
      const products = [...new Set(rows.map((r) => r.product_id))];
      if (input.action === "delete") {
        await this.deleteRows(tx, actor, rows);
        return { updated: rows.length };
      }
      if (input.action === "feature" || input.action === "unfeature") {
        const { count } = await tx.review.updateMany({
          where: { id: { in: ids } },
          data: { featured: input.action === "feature" },
        });
        return { updated: count };
      }
      const status: ReviewStatus =
        input.action === "publish"
          ? "published"
          : input.action === "hide"
            ? "hidden"
            : input.action === "spam"
              ? "spam"
              : "pending";
      const now = new Date();
      if (status === "published")
        await tx.review.updateMany({
          where: { id: { in: ids }, published_at: null },
          data: { published_at: now },
        });
      const { count } = await tx.review.updateMany({
        where: { id: { in: ids } },
        data: { status },
      });
      await this.refreshRatings(tx, products);
      if (status === "published")
        for (const r of rows.filter((r) => r.status !== "published"))
          await this.emit(tx, actor.store_id, "review.published", r.id, r.product_id);
      return { updated: count };
    });
  }

  /** Recomputes the star average and count of published reviews for these products. */
  /** Apps → Reviews → Export. */
  exportCsv(storeId: string): Promise<string> {
    return exportReviews(this.prisma, storeId);
  }

  async refreshRatings(tx: Tx, productIds: string[]): Promise<void> {
    if (!productIds.length) return;
    await tx.$executeRaw`
      UPDATE "products" p
      SET "rating_count" = s.n, "rating_avg" = s.avg
      FROM (
        SELECT p2."id",
               COUNT(r."id")::int AS n,
               COALESCE(ROUND(AVG(r."rating")::numeric, 2), 0) AS avg
        FROM "products" p2
        LEFT JOIN "reviews"."reviews" r ON r."product_id" = p2."id" AND r."status" = 'published'
        WHERE p2."id" = ANY(${productIds}::uuid[])
        GROUP BY p2."id"
      ) s
      WHERE p."id" = s."id"`;
  }

  /** Puts the review blocks into each theme's draft and published version (Reviews app setup). */
  async addToThemes(tx: Tx, storeId: string): Promise<void> {
    const themes = await tx.theme.findMany({ where: { store_id: storeId } });
    for (const t of themes) {
      const data = addReviewsToTheme(t.data as unknown as ThemeData);
      const live = t.live_data ? addReviewsToTheme(t.live_data as unknown as ThemeData) : null;
      if (!data && !live) continue;
      await tx.theme.update({
        where: { id: t.id },
        data: {
          ...(data && { data: data as unknown as Prisma.InputJsonValue }),
          ...(live && { live_data: live as unknown as Prisma.InputJsonValue }),
        },
      });
    }
  }

  /** Uninstall + 30 days: every review of the store goes, and the star averages reset. */
  async purgeStore(tx: Tx, storeId: string): Promise<void> {
    const ids = (
      await tx.review.findMany({ where: { store_id: storeId }, select: { id: true } })
    ).map((r) => r.id);
    if (ids.length)
      await tx.mediaReference.deleteMany({
        where: { store_id: storeId, resource_type: "review", resource_id: { in: ids } },
      });
    await tx.review.deleteMany({ where: { store_id: storeId } });
    // Review requests go too; unsubscribes stay, so a reinstall still respects them.
    await tx.reviewRequest.deleteMany({ where: { store_id: storeId } });
    await tx.product.updateMany({
      where: { store_id: storeId, rating_count: { gt: 0 } },
      data: { rating_avg: 0, rating_count: 0 },
    });
  }

  private async deleteRows(
    tx: Tx,
    actor: ReviewActor,
    rows: { id: string; product_id: string }[],
  ): Promise<void> {
    const ids = rows.map((r) => r.id);
    await tx.mediaReference.deleteMany({
      where: { store_id: actor.store_id, resource_type: "review", resource_id: { in: ids } },
    });
    await tx.review.deleteMany({ where: { id: { in: ids } } });
    await this.refreshRatings(tx, [...new Set(rows.map((r) => r.product_id))]);
    for (const r of rows) {
      await this.audit.recordIn(tx, {
        action: "review.deleted",
        resource_type: "review",
        resource_id: r.id,
        store_id: actor.store_id,
        actor_user_id: actor.user_id,
        metadata: { product_id: r.product_id },
        request_id: actor.request_id,
      });
      await this.emit(tx, actor.store_id, "review.deleted", r.id, r.product_id);
    }
  }

  private emit(tx: Tx, storeId: string, event: string, id: string, productId: string) {
    return this.outbox.emit(tx, {
      store_id: storeId,
      event_type: event,
      resource_type: "review",
      resource_id: id,
      payload: { product_id: productId },
    });
  }
}

const countOf = (c: unknown) =>
  typeof c === "object" && c && "_all" in c ? Number((c as { _all: number })._all) : 0;

function view(r: ReviewRow): ReviewView {
  const image = r.product.media[0]?.asset;
  return {
    id: r.id,
    product: {
      id: r.product.id,
      title: r.product.title,
      handle: r.product.handle,
      image_url: image ? (mediaUrls(image).thumb_url ?? mediaUrls(image).url) : null,
    },
    variant_title: r.variant_title,
    rating: r.rating,
    title: r.title,
    body: r.body,
    author_name: r.author_name,
    author_email: r.author_email,
    author_country: r.author_country,
    status: r.status,
    source: r.source,
    verified: r.verified,
    featured: r.featured,
    order_id: r.order_id,
    reply:
      r.reply_body && r.replied_at
        ? { body: r.reply_body, replied_at: r.replied_at.toISOString() }
        : null,
    private_replied_at: r.private_replied_at?.toISOString() ?? null,
    helpful_count: r.helpful_count,
    report_count: r.report_count,
    answers: answerViews(r.answers, { enabledOnly: false }),
    highlights: r.highlights.map((h) => ({
      id: h.id,
      text: h.text,
      created_at: h.created_at.toISOString(),
    })),
    media: r.media.map((m) => {
      const u = mediaUrls(m.asset);
      return {
        id: m.id,
        url: u.url,
        thumbnail_url: u.thumb_url,
        alt: m.asset.alt_text,
        video_url: u.video_url,
      };
    }),
    submitted_at: r.submitted_at.toISOString(),
    published_at: r.published_at?.toISOString() ?? null,
  };
}
