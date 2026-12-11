import { Inject, Injectable, Logger } from "@nestjs/common";
import { Prisma, type ReviewStatus } from "@cartforge/database";
import {
  REVIEW_MAX_PHOTOS,
  type ReviewRequestOwnReview,
  type ReviewRequestProduct,
  type ReviewRequestView,
} from "@cartforge/types";
import {
  readAppSettings,
  type ReviewRequestSubmitInput,
  type ReviewsSettings,
} from "@cartforge/validation";
import { AppException } from "../common/app-exception";
import { OutboxService } from "../common/outbox.service";
import { API_ENV, type ApiEnv } from "../config/env";
import { renderEmail } from "../mail/layout";
import { Mailer } from "../mail/mailer";
import { StoreBrand } from "../mail/store-brand";
import { mediaUrls } from "../media/media.mapper";
import { MediaService, type UploadedFile } from "../media/media.service";
import { DomainsService } from "../platform/domains.service";
import { PrismaService } from "../prisma/prisma.service";
import { readReviewRequestToken, reviewRequestToken } from "./review-token";
import { ReviewsService } from "./reviews.service";

/** Products listed in one email and on the write-a-review page. */
const MAX_PRODUCTS = 5;
/** Rows handled per run, per kind (requests, reminders). */
const BATCH = 100;
/** How long the link in the email works. */
const LINK_DAYS = 90;
/** Orders shipped before this many days ago are never asked about (e.g. on install). */
const LOOKBACK_DAYS = 60;
const DAY = 86_400_000;

type Tx = Prisma.TransactionClient;

export interface ReviewCronResult {
  scheduled: number;
  sent: number;
  reminded: number;
  skipped: number;
}

const ORDER_SELECT = {
  id: true,
  name: true,
  email: true,
  status: true,
  customer_id: true,
  shipping_address: true,
  billing_address: true,
  items: {
    orderBy: { created_at: "asc" },
    select: {
      id: true,
      product_id: true,
      variant_id: true,
      product_title: true,
      variant_title: true,
      quantity: true,
    },
  },
} as const satisfies Prisma.OrderSelect;
type OrderRow = Prisma.OrderGetPayload<{ select: typeof ORDER_SELECT }>;

const OWN_INCLUDE = {
  media: { orderBy: { position: "asc" }, include: { asset: { include: { derivatives: true } } } },
} as const satisfies Prisma.ReviewInclude;
type OwnRow = Prisma.ReviewGetPayload<{ include: typeof OWN_INCLUDE }>;

/** "Ayesha" and "Ayesha K." from the order's address. */
function names(o: Pick<OrderRow, "shipping_address" | "billing_address">): {
  first: string | null;
  shown: string;
} {
  const pick = (a: unknown, k: string) => {
    const v = a && typeof a === "object" ? (a as Record<string, unknown>)[k] : null;
    return typeof v === "string" && v.trim() ? v.trim() : null;
  };
  const first =
    pick(o.shipping_address, "first_name") ?? pick(o.billing_address, "first_name") ?? null;
  const last = pick(o.shipping_address, "last_name") ?? pick(o.billing_address, "last_name");
  const shown = first
    ? `${first}${last ? ` ${[...last][0]!.toUpperCase()}.` : ""}`
    : last
      ? `${last}`
      : "A customer";
  return { first, shown: shown.slice(0, 80) };
}

/** Distinct products of the order, in order, at most five. */
function reviewableItems(o: OrderRow) {
  const seen = new Set<string>();
  const out: (OrderRow["items"][number] & { product_id: string })[] = [];
  for (const i of o.items) {
    if (!i.product_id || seen.has(i.product_id)) continue;
    seen.add(i.product_id);
    out.push(i as OrderRow["items"][number] & { product_id: string });
    if (out.length === MAX_PRODUCTS) break;
  }
  return out;
}

const variantLabel = (v: string) => (v && v !== "Default" ? v : null);

function ownReview(r: OwnRow): ReviewRequestOwnReview {
  return {
    id: r.id,
    rating: r.rating,
    title: r.title,
    body: r.body,
    author_name: r.author_name,
    status: r.status === "published" ? "published" : r.status === "pending" ? "pending" : "hidden",
    media: r.media.map((m) => {
      const u = mediaUrls(m.asset);
      return { id: m.media_asset_id, url: u.large_url ?? u.url, thumbnail_url: u.thumb_url };
    }),
  };
}

/**
 * Reviews app, collecting reviews (docs/APPS.md §3.3): one review-request email
 * per order some days after delivery (or shipping, for stores that don't mark
 * deliveries), one reminder, and the write-a-review page its signed link opens.
 */
@Injectable()
export class ReviewRequestsService {
  private readonly logger = new Logger(ReviewRequestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly brands: StoreBrand,
    private readonly domains: DomainsService,
    private readonly media: MediaService,
    private readonly reviews: ReviewsService,
    private readonly outbox: OutboxService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  // ───────────────────────────── Cron ─────────────────────────────

  /** One pass: schedule new orders, send due requests, then due reminders (tests pass one store). */
  async run(now = new Date(), onlyStoreId?: string): Promise<ReviewCronResult> {
    const result: ReviewCronResult = { scheduled: 0, sent: 0, reminded: 0, skipped: 0 };
    const apps = await this.prisma.storeApp.findMany({
      where: {
        app_key: "reviews",
        status: "installed",
        ...(onlyStoreId && { store_id: onlyStoreId }),
      },
      select: { store_id: true, settings: true, installed_at: true },
    });
    const settings = new Map<string, ReviewsSettings>();
    for (const a of apps) {
      const s = readAppSettings("reviews", a.settings) as ReviewsSettings;
      settings.set(a.store_id, s);
      const since = new Date(
        Math.max(a.installed_at.getTime(), now.getTime() - LOOKBACK_DAYS * DAY),
      );
      result.scheduled += await this.schedule(a.store_id, s, since, now);
    }
    if (!settings.size) return result;
    const stores = [...settings.keys()];

    const due = await this.prisma.reviewRequest.findMany({
      where: { status: "scheduled", due_at: { lte: now }, store_id: { in: stores } },
      orderBy: { due_at: "asc" },
      take: BATCH,
    });
    for (const r of due) {
      const outcome = await this.sendRequest(r, settings.get(r.store_id)!, now);
      if (outcome === "sent") result.sent++;
      else if (outcome === "skipped") result.skipped++;
    }

    const reminders = await this.prisma.reviewRequest.findMany({
      where: {
        status: "sent",
        reminder_sent_at: null,
        reminder_due_at: { lte: now },
        expires_at: { gt: now },
        store_id: { in: stores },
      },
      orderBy: { reminder_due_at: "asc" },
      take: BATCH,
    });
    for (const r of reminders) {
      if (await this.sendReminder(r, settings.get(r.store_id)!, now)) result.reminded++;
    }
    return result;
  }

  /**
   * Creates a request for each order shipped since `since` that has none, and
   * (re)computes the send date of requests not yet sent: N days after the latest
   * delivery, or after the latest shipment when nothing was marked delivered.
   */
  private async schedule(
    storeId: string,
    s: ReviewsSettings,
    since: Date,
    now: Date,
  ): Promise<number> {
    const created = await this.prisma.$executeRaw`
      INSERT INTO "review_requests"
        ("id", "store_id", "order_id", "email", "status", "trigger", "due_at", "created_at", "updated_at")
      SELECT gen_random_uuid(), o."store_id", o."id", lower(o."email"), 'scheduled',
             CASE WHEN f.delivered IS NULL THEN 'shipped' ELSE 'delivered' END,
             CASE WHEN f.delivered IS NULL
                  THEN f.shipped + make_interval(days => ${s.request_after_shipped_days}::int)
                  ELSE f.delivered + make_interval(days => ${s.request_delay_days}::int) END,
             ${now}, ${now}
      FROM "orders" o
      JOIN (
        SELECT "order_id", max("shipped_at") AS shipped, min("shipped_at") AS first_shipped,
               max("delivered_at") AS delivered
        FROM "fulfillments" WHERE "store_id" = ${storeId}::uuid
        GROUP BY "order_id"
      ) f ON f."order_id" = o."id"
      WHERE o."store_id" = ${storeId}::uuid
        AND o."email" IS NOT NULL AND o."email" <> ''
        AND o."status" NOT IN ('canceled', 'refunded')
        AND f.first_shipped >= ${since}
        AND NOT EXISTS (SELECT 1 FROM "review_requests" r WHERE r."order_id" = o."id")
      ON CONFLICT ("order_id") DO NOTHING`;
    await this.prisma.$executeRaw`
      UPDATE "review_requests" r
      SET "trigger" = CASE WHEN f.delivered IS NULL THEN 'shipped' ELSE 'delivered' END,
          "due_at" = CASE WHEN f.delivered IS NULL
                          THEN f.shipped + make_interval(days => ${s.request_after_shipped_days}::int)
                          ELSE f.delivered + make_interval(days => ${s.request_delay_days}::int) END,
          "updated_at" = ${now}
      FROM (
        SELECT "order_id", max("shipped_at") AS shipped, max("delivered_at") AS delivered
        FROM "fulfillments" WHERE "store_id" = ${storeId}::uuid
        GROUP BY "order_id"
      ) f
      WHERE r."order_id" = f."order_id" AND r."store_id" = ${storeId}::uuid
        AND r."status" = 'scheduled'`;
    return created;
  }

  private async isUnsubscribed(storeId: string, email: string): Promise<boolean> {
    return !!(await this.prisma.reviewUnsubscribe.findUnique({
      where: { store_id_email: { store_id: storeId, email } },
      select: { id: true },
    }));
  }

  private async skip(id: string, reason: string, now: Date) {
    await this.prisma.reviewRequest.updateMany({
      where: { id, status: "scheduled" },
      data: { status: "skipped", skip_reason: reason, updated_at: now },
    });
  }

  private async sendRequest(
    r: { id: string; store_id: string; order_id: string; email: string },
    s: ReviewsSettings,
    now: Date,
  ): Promise<"sent" | "skipped" | "raced"> {
    const order = await this.prisma.order.findFirst({
      where: { id: r.order_id, store_id: r.store_id },
      select: ORDER_SELECT,
    });
    if (!order || order.status === "canceled" || order.status === "refunded") {
      await this.skip(r.id, "order_canceled", now);
      return "skipped";
    }
    if (await this.isUnsubscribed(r.store_id, r.email)) {
      await this.skip(r.id, "unsubscribed", now);
      return "skipped";
    }
    const items = await this.openItems(r.store_id, order);
    if (!items.length) {
      await this.skip(r.id, "nothing_to_review", now);
      return "skipped";
    }
    // Claim the row first, so two overlapping runs never send twice.
    const claimed = await this.prisma.reviewRequest.updateMany({
      where: { id: r.id, status: "scheduled" },
      data: {
        status: "sent",
        sent_at: now,
        expires_at: new Date(now.getTime() + LINK_DAYS * DAY),
        reminder_due_at: s.reminder_enabled
          ? new Date(now.getTime() + s.reminder_delay_days * DAY)
          : null,
      },
    });
    if (!claimed.count) return "raced";
    await this.email(r, order, items, "request");
    return "sent";
  }

  private async sendReminder(
    r: { id: string; store_id: string; order_id: string; email: string },
    s: ReviewsSettings,
    now: Date,
  ): Promise<boolean> {
    const claimed = await this.prisma.reviewRequest.updateMany({
      where: { id: r.id, status: "sent", reminder_sent_at: null },
      data: { reminder_sent_at: now },
    });
    if (!claimed.count || !s.reminder_enabled) return false;
    if (await this.isUnsubscribed(r.store_id, r.email)) return false;
    const order = await this.prisma.order.findFirst({
      where: { id: r.order_id, store_id: r.store_id },
      select: ORDER_SELECT,
    });
    if (!order || order.status === "canceled" || order.status === "refunded") return false;
    const items = await this.openItems(r.store_id, order);
    if (!items.length) return false;
    await this.email(r, order, items, "reminder");
    return true;
  }

  /** The order's products still on sale (not deleted) that have no review from this order. */
  private async openItems(storeId: string, order: OrderRow) {
    const items = reviewableItems(order);
    if (!items.length) return [];
    const [live, reviewed] = await Promise.all([
      this.prisma.product.findMany({
        where: { store_id: storeId, id: { in: items.map((i) => i.product_id) }, deleted_at: null },
        select: { id: true },
      }),
      this.prisma.review.findMany({
        where: { store_id: storeId, order_id: order.id },
        select: { product_id: true },
      }),
    ]);
    const ok = new Set(live.map((p) => p.id));
    const done = new Set(reviewed.map((x) => x.product_id));
    return items.filter((i) => ok.has(i.product_id) && !done.has(i.product_id));
  }

  private async email(
    r: { id: string; store_id: string; order_id: string; email: string },
    order: OrderRow,
    items: ReturnType<typeof reviewableItems>,
    kind: "request" | "reminder",
  ): Promise<void> {
    try {
      const store = await this.prisma.store.findUnique({
        where: { id: r.store_id },
        select: { name: true, contact_email: true },
      });
      if (!store) return;
      const token = reviewRequestToken(this.env.SESSION_SECRET, r.id);
      const [write, unsubscribe, pics, brand] = await Promise.all([
        this.domains.storefrontLink(r.store_id, `/reviews/write/${token}`),
        this.domains.storefrontLink(r.store_id, `/reviews/unsubscribe/${token}`),
        this.brands.itemImages(r.store_id, items),
        this.brands.of(r.store_id, store.name),
      ]);
      if (!write || !unsubscribe) return;
      const { first } = names(order);
      const hi = first ? `Hi ${first}, ` : "";
      const one = items.length === 1;
      const content =
        kind === "request"
          ? {
              preheader: `Tell other shoppers what you think of your order ${order.name}.`,
              heading: "How did we do?",
              paragraphs: [
                `${hi}thank you for ordering from ${store.name}. We'd love to hear what you think of ${one ? "your purchase" : "what you bought"}. It only takes a minute, and it helps other shoppers choose.`,
              ],
            }
          : {
              preheader: `There's still time to review your order ${order.name}.`,
              heading: "Still time to leave a review",
              paragraphs: [
                `${hi}a quick reminder: you can still tell other shoppers what you think of ${one ? "your purchase" : "your order"} from ${store.name}.`,
              ],
            };
      const sent = await this.mailer.send({
        to: r.email,
        fromName: store.name,
        replyTo: store.contact_email ?? undefined,
        subject:
          kind === "request"
            ? `How was your order from ${store.name}?`
            : `A quick reminder from ${store.name}`,
        headers: { "List-Unsubscribe": `<${unsubscribe}>` },
        ...renderEmail({
          brand,
          ...content,
          items: items.map((i) => ({
            title: i.product_title,
            detail: variantLabel(i.variant_title) ?? undefined,
            quantity: i.quantity,
            image: pics.get(i.id),
          })),
          button: { label: one ? "Write a review" : "Write your reviews", url: write },
          after: ["You can add up to 5 photos to each review."],
          footer: `You're getting this email because you ordered from ${store.name}.`,
          footerLink: { label: "Unsubscribe from review emails", url: unsubscribe },
        }),
      });
      await this.prisma.orderEvent.create({
        data: {
          store_id: r.store_id,
          order_id: r.order_id,
          type: "email",
          message: sent
            ? `Review ${kind} email sent to ${r.email}`
            : `Review ${kind} email not sent (email isn't set up)`,
          data: { email: `review_${kind}`, to: r.email, sent },
        },
      });
    } catch (err) {
      this.logger.error(`Review ${kind} email failed: ${(err as Error).message}`);
    }
  }

  // ───────────────────────────── Write-a-review page ─────────────────────────────

  /** The request behind a link, or 404: forged, not sent yet, expired, or app removed. */
  private async resolve(storeId: string, token: string, now = new Date()) {
    const id = readReviewRequestToken(this.env.SESSION_SECRET, token);
    const r = id
      ? await this.prisma.reviewRequest.findFirst({
          where: {
            id,
            store_id: storeId,
            status: { in: ["sent", "completed"] },
            expires_at: { gt: now },
          },
        })
      : null;
    const installed =
      r &&
      (await this.prisma.storeApp.findFirst({
        where: { store_id: storeId, app_key: "reviews", status: "installed" },
        select: { settings: true },
      }));
    if (!r || !installed) throw AppException.notFound("Review request");
    const order = await this.prisma.order.findFirst({
      where: { id: r.order_id, store_id: storeId },
      select: ORDER_SELECT,
    });
    if (!order) throw AppException.notFound("Review request");
    return {
      r,
      order,
      settings: readAppSettings("reviews", installed.settings) as ReviewsSettings,
    };
  }

  async view(storeId: string, token: string): Promise<ReviewRequestView> {
    const { r, order } = await this.resolve(storeId, token);
    const items = reviewableItems(order);
    const ids = items.map((i) => i.product_id);
    const [products, own, unsubscribed] = await Promise.all([
      this.prisma.product.findMany({
        where: { store_id: storeId, id: { in: ids }, deleted_at: null },
        select: {
          id: true,
          handle: true,
          title: true,
          media: {
            orderBy: [{ is_primary: "desc" }, { position: "asc" }],
            take: 1,
            include: { asset: { include: { derivatives: true } } },
          },
        },
      }),
      this.prisma.review.findMany({
        where: { store_id: storeId, order_id: order.id },
        include: OWN_INCLUDE,
        orderBy: { updated_at: "desc" },
      }),
      this.isUnsubscribed(storeId, r.email),
    ]);
    const byId = new Map(products.map((p) => [p.id, p]));
    const ownBy = new Map(own.map((x) => [x.product_id, x]));
    const list: ReviewRequestProduct[] = [];
    for (const i of items) {
      const p = byId.get(i.product_id);
      if (!p) continue;
      const img = p.media[0] ? mediaUrls(p.media[0].asset) : null;
      const mine = ownBy.get(p.id);
      list.push({
        product_id: p.id,
        handle: p.handle,
        title: p.title,
        variant_title: variantLabel(i.variant_title),
        image_url: img ? (img.medium_url ?? img.url) : null,
        review: mine ? ownReview(mine) : null,
      });
    }
    const n = names(order);
    return {
      order_name: order.name,
      first_name: n.first,
      author_name: own[0]?.author_name ?? n.shown,
      expires_at: r.expires_at!.toISOString(),
      unsubscribed,
      products: list,
    };
  }

  /**
   * Writes (or, through the same link, rewrites) the review of one product from
   * the order. Verified buyer; published at once from the store's auto-publish
   * rating up, otherwise waits for approval. A review the store hid stays hidden.
   */
  async submit(
    storeId: string,
    token: string,
    input: ReviewRequestSubmitInput,
    files: UploadedFile[],
  ): Promise<ReviewRequestOwnReview> {
    const { r, order, settings } = await this.resolve(storeId, token);
    const item = reviewableItems(order).find((i) => i.product_id === input.product_id);
    const product =
      item &&
      (await this.prisma.product.findFirst({
        where: { id: item.product_id, store_id: storeId, deleted_at: null },
        select: { id: true },
      }));
    if (!item || !product)
      throw AppException.validation([
        { path: "product_id", message: "This product isn't part of your order" },
      ]);

    const existing = await this.prisma.review.findUnique({
      where: { order_id_product_id: { order_id: order.id, product_id: product.id } },
      include: { media: { orderBy: { position: "asc" } } },
    });
    const kept = (existing?.media ?? [])
      .map((m) => m.media_asset_id)
      .filter((id) => input.keep_media_ids.includes(id));
    if (kept.length + files.length > REVIEW_MAX_PHOTOS)
      throw AppException.validation([
        { path: "photos", message: `Add up to ${REVIEW_MAX_PHOTOS} photos`, code: "too_many" },
      ]);

    // Photos go through the media pipeline first (checked, resized, stored).
    const uploaded: string[] = [];
    for (const f of files) {
      const a = await this.media.upload(f, null, { store_id: storeId, user_id: null }, "review");
      if (!kept.includes(a.id) && !uploaded.includes(a.id)) uploaded.push(a.id);
    }
    const mediaIds = [...kept, ...uploaded].slice(0, REVIEW_MAX_PHOTOS);

    const min = settings.auto_publish_min_rating;
    const auto = min > 0 && input.rating >= min;
    const now = new Date();
    const id = await this.prisma.$transaction(async (tx) => {
      const locked =
        existing && (existing.status === "hidden" || existing.status === "spam")
          ? existing.status
          : null;
      const status: ReviewStatus = locked ?? (auto ? "published" : "pending");
      const fields = {
        rating: input.rating,
        title: input.title || null,
        body: input.body,
        author_name: input.author_name,
        status,
        published_at:
          status === "published"
            ? (existing?.published_at ?? now)
            : (existing?.published_at ?? null),
      };
      const row = existing
        ? await tx.review.update({ where: { id: existing.id }, data: fields })
        : await tx.review.create({
            data: {
              ...fields,
              store_id: storeId,
              product_id: product.id,
              order_id: order.id,
              customer_id: order.customer_id,
              variant_title: variantLabel(item.variant_title),
              author_email: r.email,
              source: "email_request",
              verified: true,
              submitted_at: now,
            },
          });
      await this.setPhotos(tx, storeId, row.id, mediaIds);
      await this.reviews.refreshRatings(tx, [product.id]);
      if (r.status !== "completed")
        await tx.reviewRequest.update({
          where: { id: r.id },
          data: { status: "completed", completed_at: now },
        });
      await this.emit(tx, storeId, existing ? "review.updated" : "review.created", row);
      if (status === "published" && existing?.status !== "published")
        await this.emit(tx, storeId, "review.published", row);
      return row.id;
    });
    const saved = await this.prisma.review.findUniqueOrThrow({
      where: { id },
      include: OWN_INCLUDE,
    });
    return ownReview(saved);
  }

  private async setPhotos(tx: Tx, storeId: string, reviewId: string, ids: string[]) {
    await tx.reviewMedia.deleteMany({ where: { review_id: reviewId } });
    await tx.mediaReference.deleteMany({
      where: { store_id: storeId, resource_type: "review", resource_id: reviewId },
    });
    if (!ids.length) return;
    await tx.reviewMedia.createMany({
      data: ids.map((media_asset_id, position) => ({
        store_id: storeId,
        review_id: reviewId,
        media_asset_id,
        position,
      })),
    });
    await tx.mediaReference.createMany({
      data: ids.map((media_asset_id) => ({
        store_id: storeId,
        media_asset_id,
        resource_type: "review",
        resource_id: reviewId,
      })),
      skipDuplicates: true,
    });
  }

  private emit(tx: Tx, storeId: string, event: string, row: { id: string; product_id: string }) {
    return this.outbox.emit(tx, {
      store_id: storeId,
      event_type: event,
      resource_type: "review",
      resource_id: row.id,
      payload: { product_id: row.product_id, source: "email_request" },
    });
  }

  /** No more review emails to this address from this store (the link keeps working). */
  async unsubscribe(storeId: string, token: string): Promise<void> {
    const { r } = await this.resolve(storeId, token);
    await this.prisma.reviewUnsubscribe.upsert({
      where: { store_id_email: { store_id: storeId, email: r.email } },
      create: { store_id: storeId, email: r.email },
      update: {},
    });
    // Nothing else goes out to them: pending requests are skipped, reminders cancelled.
    await this.prisma.reviewRequest.updateMany({
      where: { store_id: storeId, email: r.email, status: "scheduled" },
      data: { status: "skipped", skip_reason: "unsubscribed" },
    });
    await this.prisma.reviewRequest.updateMany({
      where: { store_id: storeId, email: r.email, status: "sent", reminder_sent_at: null },
      data: { reminder_due_at: null },
    });
  }
}
