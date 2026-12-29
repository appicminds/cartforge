import {
  MEDIA_UPLOADS,
  STOREFRONT_LINKS,
  type MediaUploads,
  type StorefrontLinks,
  type UploadedFile,
} from "@cartforge/server-kit/host";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { Prisma, type ReviewStatus } from "@cartforge/database";
import {
  reviewRequestAllowance,
  type OrderReviewRequest,
  type ReviewRequestOwnReview,
  type ReviewRequestSummary,
  type ReviewRequestProduct,
  type ReviewExcludedProduct,
  type ReviewRequestUsage,
  type ReviewRequestView,
} from "@cartforge/types";
import {
  readAppSettings,
  type ReviewRequestSendInput,
  type ReviewRequestSubmitInput,
  type ReviewsSettings,
} from "@cartforge/validation";
import { AppException } from "@cartforge/server-kit/errors";
import { OutboxService } from "@cartforge/server-kit/outbox";
import { API_ENV, type ApiEnv } from "@cartforge/server-kit/config";
import { Mailer } from "@cartforge/server-kit/mail/mailer";
import { StoreBrand } from "@cartforge/server-kit/mail/store-brand";
import { reviewEmailBrand } from "./review-brand";
import { emailTrackToken } from "./review-email-tracking";
import { requestEmail, rewardLine } from "./review-emails";
import { mediaUrls } from "@cartforge/server-kit/media-mapper";
import { ExtensionsService, type ExtensionActor } from "@cartforge/server-kit/extensions";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { RedisService } from "@cartforge/server-kit/redis";
import { allowanceLevel, allowanceMonth, allowanceResetsAt } from "./review-allowance";
import { reviewFlags } from "./review-checks";
import { reviewVideoId } from "./review-video-id";
import {
  ANSWERS_INCLUDE,
  checkAnswers,
  formAnswers,
  questionsFor,
  questionsForMany,
  saveAnswers,
} from "./review-answers";
import { setReviewPhotos, uploadReviewPhotos } from "./review-photos";
import { ReviewNotificationsService } from "./review-notifications.service";
import { ReviewRewardsService } from "./review-rewards.service";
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
type RequestRow = Prisma.ReviewRequestGetPayload<object>;

export interface ReviewCronResult {
  /** Weekly summary emails sent to stores. */
  summaries?: number;
  scheduled: number;
  sent: number;
  reminded: number;
  skipped: number;
  /** Due requests held because the store used this month's allowance. */
  waiting: number;
  /** Review photos nothing used any more, removed from storage. */
  photos_removed: number;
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
  ...ANSWERS_INCLUDE,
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

/** Distinct products of the order (or only those named), in order, at most five. */
function reviewableItems(o: OrderRow, only: string[] = []) {
  const seen = new Set<string>();
  const out: (OrderRow["items"][number] & { product_id: string })[] = [];
  for (const i of o.items) {
    if (!i.product_id || seen.has(i.product_id)) continue;
    if (only.length && !only.includes(i.product_id)) continue;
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
    answers: formAnswers(r.answers),
    media: r.media.map((m) => {
      const u = mediaUrls(m.asset);
      return {
        id: m.media_asset_id,
        url: u.video_url ? u.url : (u.large_url ?? u.url),
        thumbnail_url: u.thumb_url,
        video_url: u.video_url,
      };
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
    private readonly redis: RedisService,
    private readonly mailer: Mailer,
    private readonly brands: StoreBrand,
    @Inject(STOREFRONT_LINKS) private readonly domains: StorefrontLinks,
    @Inject(MEDIA_UPLOADS) private readonly media: MediaUploads,
    private readonly reviews: ReviewsService,
    private readonly outbox: OutboxService,
    private readonly rewards: ReviewRewardsService,
    private readonly extensions: ExtensionsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly notifications: ReviewNotificationsService,
  ) {}

  // ───────────────────────────── Cron ─────────────────────────────

  /** One pass: schedule new orders, send due requests, then due reminders (tests pass one store). */
  async run(now = new Date(), onlyStoreId?: string): Promise<ReviewCronResult> {
    const result: ReviewCronResult = {
      scheduled: 0,
      sent: 0,
      reminded: 0,
      skipped: 0,
      waiting: 0,
      photos_removed: 0,
    };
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
    if (!settings.size) return this.sweep(result, now);
    const stores = [...settings.keys()];

    // Requests left in this month's allowance, per store. A store with none left holds
    // its due requests as "waiting"; they go out first once the month resets or it upgrades.
    const quota = new Map<string, { month: string; left: number }>();
    for (const st of await this.prisma.store.findMany({
      where: { id: { in: stores } },
      select: { id: true, plan: true, timezone: true },
    })) {
      const month = allowanceMonth(now, st.timezone);
      const used = await this.prisma.reviewRequest.count({
        where: { store_id: st.id, counted_month: month },
      });
      quota.set(st.id, { month, left: reviewRequestAllowance(st.plan) - used });
    }
    const hold = async (storeId: string) => {
      const held = await this.prisma.reviewRequest.updateMany({
        where: { store_id: storeId, status: "scheduled", due_at: { lte: now } },
        data: { status: "waiting", updated_at: now },
      });
      result.waiting += held.count;
    };
    const open: string[] = [];
    for (const id of stores) {
      if ((quota.get(id)?.left ?? 0) > 0) open.push(id);
      else await hold(id);
    }

    const due = await this.prisma.reviewRequest.findMany({
      where: {
        status: { in: ["waiting", "scheduled"] },
        due_at: { lte: now },
        store_id: { in: open },
      },
      orderBy: { due_at: "asc" },
      take: BATCH,
    });
    for (const r of due) {
      const q = quota.get(r.store_id)!;
      if (q.left <= 0) continue;
      const outcome = await this.sendRequest(r, settings.get(r.store_id)!, now, q.month);
      if (outcome === "sent") {
        result.sent++;
        if (--q.left <= 0) await hold(r.store_id);
      } else if (outcome === "skipped") result.skipped++;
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
    return this.sweep(result, now);
  }

  /**
   * Every store, installed or not: photos of deleted or edited reviews, and of submits
   * that failed, once a day has passed (so a review being written keeps its photos).
   */
  private async sweep(result: ReviewCronResult, now: Date): Promise<ReviewCronResult> {
    result.photos_removed = await this.media.sweepUnusedReviewPhotos(new Date(now.getTime() - DAY));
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
      INSERT INTO "reviews"."review_requests"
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
        AND NOT EXISTS (SELECT 1 FROM "reviews"."review_requests" r WHERE r."order_id" = o."id")
      ON CONFLICT ("order_id") DO NOTHING`;
    await this.prisma.$executeRaw`
      UPDATE "reviews"."review_requests" r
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
        AND r."status" = 'scheduled' AND r."trigger" IN ('delivered', 'shipped')`;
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
      where: { id, status: { in: ["scheduled", "waiting"] } },
      data: { status: "skipped", skip_reason: reason, updated_at: now },
    });
  }

  private async sendRequest(
    r: Pick<RequestRow, "id" | "store_id" | "order_id" | "email" | "product_ids">,
    s: ReviewsSettings,
    now: Date,
    month: string,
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
    const items = await this.openItems(r.store_id, order, r.product_ids, s);
    if (!items.length) {
      await this.skip(r.id, "nothing_to_review", now);
      return "skipped";
    }
    // Claim the row first, so two overlapping runs never send twice.
    const claimed = await this.prisma.reviewRequest.updateMany({
      where: { id: r.id, status: { in: ["scheduled", "waiting"] } },
      data: {
        status: "sent",
        sent_at: now,
        counted_month: month,
        expires_at: new Date(now.getTime() + LINK_DAYS * DAY),
        reminder_due_at: s.reminder_enabled
          ? new Date(now.getTime() + s.reminder_delay_days * DAY)
          : null,
      },
    });
    if (!claimed.count) return "raced";
    await this.email(r, order, items, "request", s);
    return "sent";
  }

  private async sendReminder(
    r: Pick<RequestRow, "id" | "store_id" | "order_id" | "email" | "product_ids">,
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
    const items = await this.openItems(r.store_id, order, r.product_ids, s);
    if (!items.length) return false;
    await this.email(r, order, items, "reminder", s);
    return true;
  }

  /**
   * The order's products still on sale (not deleted) that have no review from this order;
   * for a manual request that named products, only those. Automatic requests leave out the
   * products excluded under Settings → Collecting → More options.
   */
  private async openItems(
    storeId: string,
    order: OrderRow,
    only: string[] = [],
    s?: Pick<ReviewsSettings, "request_excluded_product_ids">,
  ) {
    const excluded = new Set(only.length ? [] : (s?.request_excluded_product_ids ?? []));
    const items = reviewableItems(order, only).filter((i) => !excluded.has(i.product_id));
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
    s: ReviewsSettings,
  ): Promise<void> {
    try {
      const store = await this.prisma.store.findUnique({
        where: { id: r.store_id },
        select: { name: true, contact_email: true, currency: true },
      });
      if (!store) return;
      const token = reviewRequestToken(this.env.SESSION_SECRET, r.id);
      const track = emailTrackToken(this.env.SESSION_SECRET, r.id, kind);
      const [write, unsubscribe, click, pixel, pics, brand] = await Promise.all([
        this.domains.storefrontLink(r.store_id, `/reviews/write/${token}`),
        this.domains.storefrontLink(r.store_id, `/reviews/unsubscribe/${token}`),
        this.domains.storefrontLink(r.store_id, `/e/c/${track}`),
        this.domains.storefrontLink(r.store_id, `/e/o/${track}`),
        this.brands.itemImages(r.store_id, items),
        this.brands.of(r.store_id, store.name),
      ]);
      if (!write || !unsubscribe) return;
      const mail = requestEmail(kind, s, reviewEmailBrand(brand, s), {
        storeName: store.name,
        firstName: names(order).first ?? null,
        orderNumber: order.name,
        items: items.map((i) => ({
          title: i.product_title,
          detail: variantLabel(i.variant_title) ?? undefined,
          quantity: i.quantity,
          image: pics.get(i.id),
        })),
        rewardLine: rewardLine(s, store.currency),
        write: click ?? write,
        unsubscribe,
        pixel: pixel ?? undefined,
      });
      const sent = await this.mailer.send({
        to: r.email,
        fromName: store.name,
        storeId: r.store_id,
        replyTo: store.contact_email ?? undefined,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
        headers: { "List-Unsubscribe": `<${unsubscribe}>` },
      });
      if (sent)
        await this.prisma.reviewEmailEvent.create({
          data: { store_id: r.store_id, request_id: r.id, email: kind, kind: "delivered" },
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

  // ───────────────────────────── Order page ─────────────────────────────

  private summary(r: RequestRow): ReviewRequestSummary {
    return {
      id: r.id,
      status: r.status,
      manual: r.manual,
      due_at: r.due_at.toISOString(),
      sent_at: r.sent_at?.toISOString() ?? null,
      reminder_due_at: r.reminder_due_at?.toISOString() ?? null,
      reminder_sent_at: r.reminder_sent_at?.toISOString() ?? null,
      completed_at: r.completed_at?.toISOString() ?? null,
      skip_reason: r.skip_reason,
      product_ids: r.product_ids,
    };
  }

  /** The "Review request" card on an order: its request, products and whether Send works. */
  async forOrder(storeId: string, orderId: string): Promise<OrderReviewRequest> {
    const order = await this.prisma.order.findFirst({
      where: { id: orderId, store_id: storeId },
      select: ORDER_SELECT,
    });
    if (!order) throw AppException.notFound("Order");
    const items = reviewableItems(order);
    const [r, live, reviewed, usage] = await Promise.all([
      this.prisma.reviewRequest.findUnique({ where: { order_id: order.id } }),
      this.prisma.product.findMany({
        where: { store_id: storeId, id: { in: items.map((i) => i.product_id) }, deleted_at: null },
        select: { id: true },
      }),
      this.prisma.review.findMany({
        where: { store_id: storeId, order_id: order.id },
        select: { product_id: true },
      }),
      this.usage(storeId),
    ]);
    const ok = new Set(live.map((p) => p.id));
    const done = new Set(reviewed.map((x) => x.product_id));
    const products = items
      .filter((i) => ok.has(i.product_id))
      .map((i) => ({
        product_id: i.product_id,
        title: i.product_title,
        reviewed: done.has(i.product_id),
      }));
    const email = order.email?.trim().toLowerCase();
    let blocked: OrderReviewRequest["blocked"] = null;
    if (!email) blocked = "no_email";
    else if (order.status === "canceled" || order.status === "refunded") blocked = "order_canceled";
    else if (r && (r.status === "sent" || r.status === "completed")) blocked = "already_sent";
    else if (!products.some((p) => !p.reviewed)) blocked = "all_reviewed";
    else if (await this.isUnsubscribed(storeId, email)) blocked = "unsubscribed";
    return { request: r ? this.summary(r) : null, products, blocked, usage };
  }

  /**
   * Send request / Send now: sends the order's request straight away (creating it if the
   * schedule hasn't), or holds it as "waiting" when the month's allowance is used.
   * Counts against the allowance like any request.
   */
  async sendNow(storeId: string, input: ReviewRequestSendInput): Promise<OrderReviewRequest> {
    const card = await this.forOrder(storeId, input.order_id);
    if (card.blocked)
      throw AppException.conflict(
        {
          no_email: "This order has no email address.",
          order_canceled: "This order was canceled or refunded.",
          already_sent: "A review request was already sent for this order.",
          all_reviewed: "Every product in this order has a review.",
          unsubscribed: "This customer unsubscribed from review emails.",
        }[card.blocked],
      );
    const allowed = new Set(card.products.map((p) => p.product_id));
    if (input.product_ids.some((id) => !allowed.has(id)))
      throw AppException.validation([
        { path: "product_ids", message: "Choose products from this order" },
      ]);
    const order = await this.prisma.order.findFirstOrThrow({
      where: { id: input.order_id, store_id: storeId },
      select: { email: true },
    });
    const now = new Date();
    const fields = {
      status: "scheduled" as const,
      due_at: now,
      manual: true,
      product_ids: input.product_ids,
      skip_reason: null,
      email: order.email!.trim().toLowerCase(),
      updated_at: now,
    };
    const r = await this.prisma.reviewRequest.upsert({
      where: { order_id: input.order_id },
      create: { ...fields, store_id: storeId, order_id: input.order_id, trigger: "manual" },
      update: fields,
    });
    const installed = await this.prisma.storeApp.findFirstOrThrow({
      where: { store_id: storeId, app_key: "reviews", status: "installed" },
      select: { settings: true },
    });
    const usage = card.usage;
    if (usage.used >= usage.limit) {
      await this.prisma.reviewRequest.update({
        where: { id: r.id },
        data: { status: "waiting" },
      });
    } else {
      const outcome = await this.sendRequest(
        r,
        readAppSettings("reviews", installed.settings) as ReviewsSettings,
        now,
        usage.month,
      );
      if (outcome === "skipped") {
        const after = await this.prisma.reviewRequest.findUniqueOrThrow({ where: { id: r.id } });
        throw AppException.conflict(
          after.skip_reason === "unsubscribed"
            ? "This customer unsubscribed from review emails."
            : "There's nothing left to review in this order.",
        );
      }
    }
    return this.forOrder(storeId, input.order_id);
  }

  /** Cancel: a request not sent yet won't go out; a sent one won't send its reminder. */
  async cancel(storeId: string, requestId: string): Promise<OrderReviewRequest> {
    const r = await this.prisma.reviewRequest.findFirst({
      where: { id: requestId, store_id: storeId },
    });
    if (!r) throw AppException.notFound("Review request");
    if (r.status === "scheduled" || r.status === "waiting")
      await this.prisma.reviewRequest.updateMany({
        where: { id: r.id, status: { in: ["scheduled", "waiting"] } },
        data: { status: "skipped", skip_reason: "canceled" },
      });
    else if (r.status === "sent" && !r.reminder_sent_at && r.reminder_due_at)
      await this.prisma.reviewRequest.update({
        where: { id: r.id },
        data: { reminder_due_at: null },
      });
    else throw AppException.conflict("There's nothing left to cancel on this request.");
    return this.forOrder(storeId, r.order_id);
  }

  /**
   * Ask past customers (once): a request for every order shipped in the last `days` days
   * that has none, due now. They go out with the next run, within the month's allowance;
   * the rest wait for next month.
   */
  async askPastOrders(days: number, actor: ExtensionActor): Promise<{ scheduled: number }> {
    const storeId = actor.store_id;
    const s = (await this.extensions.settingsOf(storeId, "reviews")) as ReviewsSettings | null;
    if (!s) throw AppException.notFound("App");
    if (s.past_orders_asked_at)
      throw AppException.conflict("You've already asked your past customers for reviews.");
    const now = new Date();
    const since = new Date(now.getTime() - days * DAY);
    const scheduled = await this.prisma.$executeRaw`
      INSERT INTO "reviews"."review_requests"
        ("id", "store_id", "order_id", "email", "status", "trigger", "due_at", "created_at", "updated_at")
      SELECT gen_random_uuid(), o."store_id", o."id", lower(o."email"), 'scheduled', 'past_order',
             ${now}, ${now}, ${now}
      FROM "orders" o
      JOIN (
        SELECT "order_id", min("shipped_at") AS first_shipped
        FROM "fulfillments" WHERE "store_id" = ${storeId}::uuid
        GROUP BY "order_id"
      ) f ON f."order_id" = o."id"
      WHERE o."store_id" = ${storeId}::uuid
        AND o."email" IS NOT NULL AND o."email" <> ''
        AND o."status" NOT IN ('canceled', 'refunded')
        AND f.first_shipped >= ${since}
        AND NOT EXISTS (SELECT 1 FROM "reviews"."review_requests" r WHERE r."order_id" = o."id")
      ON CONFLICT ("order_id") DO NOTHING`;
    await this.extensions.updateSettings(
      "reviews",
      { past_orders_asked_at: now.toISOString() },
      actor,
    );
    return { scheduled };
  }

  // ───────────────────────────── Allowance ─────────────────────────────

  /** Settings → Collecting → More options: the excluded products, by title (gone ones left out). */
  async excludedProducts(storeId: string): Promise<ReviewExcludedProduct[]> {
    const s = (await this.extensions.settingsOf(storeId, "reviews")) as ReviewsSettings | null;
    const ids = s?.request_excluded_product_ids ?? [];
    if (!ids.length) return [];
    const rows = await this.prisma.product.findMany({
      where: { store_id: storeId, id: { in: ids }, deleted_at: null },
      select: {
        id: true,
        title: true,
        media: {
          orderBy: { position: "asc" },
          take: 1,
          include: { asset: { include: { derivatives: true } } },
        },
      },
    });
    const byId = new Map(rows.map((p) => [p.id, p]));
    return ids.flatMap((id) => {
      const p = byId.get(id);
      if (!p) return [];
      const a = p.media[0]?.asset;
      const u = a ? mediaUrls(a) : null;
      return [{ id: p.id, title: p.title, thumbnail_url: u ? (u.thumb_url ?? u.url) : null }];
    });
  }

  /** This month's use of the store's review-request allowance (docs/APPS.md §6.3). */
  async usage(storeId: string, now = new Date()): Promise<ReviewRequestUsage> {
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { plan: true, timezone: true },
    });
    const month = allowanceMonth(now, store.timezone);
    const limit = reviewRequestAllowance(store.plan);
    const [used, waiting] = await Promise.all([
      this.prisma.reviewRequest.count({ where: { store_id: storeId, counted_month: month } }),
      this.prisma.reviewRequest.count({ where: { store_id: storeId, status: "waiting" } }),
    ]);
    return {
      month,
      plan: store.plan,
      limit,
      used,
      waiting,
      resets_at: allowanceResetsAt(now, store.timezone).toISOString(),
      level: allowanceLevel(used, limit),
    };
  }

  // ───────────────────────────── Write-a-review page ─────────────────────────────

  /** 404 unless the link works (for uploads that come before the review). */
  async assertLink(storeId: string, token: string): Promise<void> {
    await this.resolve(storeId, token);
  }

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
    const items = reviewableItems(order, r.product_ids);
    const ids = items.map((i) => i.product_id);
    const [products, own, unsubscribed, questions] = await Promise.all([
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
      questionsForMany(this.prisma, storeId, ids),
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
        questions: questions.get(p.id) ?? [],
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
    const item = reviewableItems(order, r.product_ids).find(
      (i) => i.product_id === input.product_id,
    );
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
      include: {
        media: {
          orderBy: { position: "asc" },
          include: { asset: { select: { mime_type: true } } },
        },
      },
    });
    // Answers are checked before any photo is stored.
    const asked = await questionsFor(this.prisma, storeId, product.id);
    const answers = checkAnswers(asked, input.answers);
    const keptMedia = (existing?.media ?? []).filter((m) =>
      input.keep_media_ids.includes(m.media_asset_id),
    );
    const isVid = (m: (typeof keptMedia)[number]) => m.asset.mime_type.startsWith("video/");
    const kept = keptMedia.filter((m) => !isVid(m)).map((m) => m.media_asset_id);
    // One video: a new one replaces the one kept.
    const video = input.video_id
      ? await reviewVideoId(this.prisma, this.redis, storeId, input.video_id, existing?.id ?? null)
      : (keptMedia.find(isVid)?.media_asset_id ?? null);
    const mediaIds = [
      ...(await uploadReviewPhotos(this.media, storeId, files, kept)),
      ...(video ? [video] : []),
    ];

    const min = settings.auto_publish_min_rating;
    // Links and bad language always wait for the store, whatever the rating.
    const auto =
      min > 0 &&
      input.rating >= min &&
      !reviewFlags([input.title, input.body], settings.blocked_words).length;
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
      await setReviewPhotos(tx, storeId, row.id, mediaIds);
      await saveAnswers(
        tx,
        storeId,
        row.id,
        asked.map((q) => q.id),
        answers,
      );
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
    await this.rewards.afterPublish(storeId, [id]);
    if (!existing) await this.notifications.newReview(storeId, id);
    const saved = await this.prisma.review.findUniqueOrThrow({
      where: { id },
      include: OWN_INCLUDE,
    });
    return ownReview(saved);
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
      where: { store_id: storeId, email: r.email, status: { in: ["scheduled", "waiting"] } },
      data: { status: "skipped", skip_reason: "unsubscribed" },
    });
    await this.prisma.reviewRequest.updateMany({
      where: { store_id: storeId, email: r.email, status: "sent", reminder_sent_at: null },
      data: { reminder_due_at: null },
    });
  }
}
