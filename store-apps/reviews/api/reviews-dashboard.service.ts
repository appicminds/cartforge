import { Injectable } from "@nestjs/common";
import {
  REVIEWS_SETUP_STEPS,
  type DashboardMetric,
  type ReviewsDashboard,
  type ReviewsSetupStep,
} from "@cartforge/types";
import type { ReviewsDashboardQuery, ReviewsSettings } from "@cartforge/validation";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { ReviewsService } from "./reviews.service";

type Section = { type?: string; disabled?: boolean };
type DayRow = { d: Date; n: bigint | number | null; m?: bigint | number | null };

const DAY_MS = 86_400_000;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
type ThemeShape = { templates?: { product?: Section[] } } | null;

/** Apps → Reviews → Dashboard (docs/APPS.md §6, step 8). */
@Injectable()
export class ReviewsDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly extensions: ExtensionsService,
    private readonly reviews: ReviewsService,
  ) {}

  async get(storeId: string, q: ReviewsDashboardQuery): Promise<ReviewsDashboard> {
    const settings = (await this.extensions.settingsOf(storeId, "reviews")) as ReviewsSettings;
    const period = { gte: q.from, lt: q.to };
    // Collected = written or added here in the period; imported reviews aren't counted.
    const inPeriod = {
      store_id: storeId,
      created_at: period,
      source: { not: "import" as const },
    };
    const [
      sent,
      reminders,
      completed,
      scheduled,
      collected,
      withMedia,
      verified,
      stats,
      setup,
      emails,
    ] = await Promise.all([
      this.prisma.reviewRequest.count({ where: { store_id: storeId, sent_at: period } }),
      this.prisma.reviewRequest.count({
        where: { store_id: storeId, reminder_sent_at: period },
      }),
      this.prisma.reviewRequest.count({ where: { store_id: storeId, completed_at: period } }),
      this.prisma.reviewRequest.count({ where: { store_id: storeId, status: "scheduled" } }),
      this.prisma.review.count({ where: inPeriod }),
      this.prisma.review.count({ where: { ...inPeriod, media: { some: {} } } }),
      this.prisma.review.count({ where: { ...inPeriod, verified: true } }),
      this.reviews.stats(storeId),
      this.setup(storeId, settings),
      this.emails(storeId, q),
    ]);
    const { metrics, week } = await this.glance(storeId, q);
    return {
      from: q.from.toISOString(),
      to: q.to.toISOString(),
      requests: {
        sent,
        reminders,
        completed,
        response_rate: sent ? Math.min(1, completed / sent) : null,
        scheduled,
      },
      reviews: { collected, with_media: withMedia, text_only: collected - withMedia, verified },
      emails: {
        ...emails,
        open_rate: sent + reminders ? Math.min(1, emails.opened / (sent + reminders)) : null,
        click_rate: sent + reminders ? Math.min(1, emails.clicked / (sent + reminders)) : null,
      },
      stats,
      setup: { hidden: settings.setup_hidden, steps: setup },
      metrics,
      week,
    };
  }

  /**
   * At a glance: requests sent, response rate, reviews collected, with photos or video and
   * sales from review emails, each per day of the period and of the period just before,
   * counted the same way as the totals above. Also the last 7 days of reviews collected.
   */
  private async glance(storeId: string, q: ReviewsDashboardQuery) {
    const span = q.to.getTime() - q.from.getTime();
    const days = Math.round(span / DAY_MS);
    const prevFrom = new Date(q.from.getTime() - span);
    const today = new Date(dayKey(new Date()) + "T00:00:00Z");
    const weekFrom = new Date(today.getTime() - 6 * DAY_MS);
    const weekTo = new Date(today.getTime() + DAY_MS);
    const rFrom = prevFrom < weekFrom ? prevFrom : weekFrom;
    const rTo = q.to > weekTo ? q.to : weekTo;
    const [sent, completed, collected, media, sales, firstReq, firstReview] = await Promise.all([
      this.prisma.$queryRaw<DayRow[]>`
        SELECT (sent_at AT TIME ZONE 'UTC')::date AS d, COUNT(*) AS n FROM "reviews"."review_requests"
        WHERE store_id = ${storeId}::uuid AND sent_at >= ${prevFrom} AND sent_at < ${q.to}
        GROUP BY 1`,
      this.prisma.$queryRaw<DayRow[]>`
        SELECT (completed_at AT TIME ZONE 'UTC')::date AS d, COUNT(*) AS n FROM "reviews"."review_requests"
        WHERE store_id = ${storeId}::uuid
          AND completed_at >= ${prevFrom} AND completed_at < ${q.to}
        GROUP BY 1`,
      this.prisma.$queryRaw<DayRow[]>`
        SELECT (created_at AT TIME ZONE 'UTC')::date AS d, COUNT(*) AS n FROM "reviews"."reviews"
        WHERE store_id = ${storeId}::uuid AND source <> 'import'
          AND created_at >= ${rFrom} AND created_at < ${rTo}
        GROUP BY 1`,
      this.prisma.$queryRaw<DayRow[]>`
        SELECT (r.created_at AT TIME ZONE 'UTC')::date AS d, COUNT(*) AS n FROM "reviews"."reviews" r
        WHERE r.store_id = ${storeId}::uuid AND r.source <> 'import'
          AND r.created_at >= ${prevFrom} AND r.created_at < ${q.to}
          AND EXISTS (SELECT 1 FROM "reviews"."review_media" m WHERE m.review_id = r.id)
        GROUP BY 1`,
      this.prisma.$queryRaw<DayRow[]>`
        SELECT (o.placed_at AT TIME ZONE 'UTC')::date AS d, COUNT(*) AS n,
          sum(GREATEST(COALESCE(o.store_total_minor, o.total_minor) - o.refunded_minor
            * COALESCE(o.fx_rate, 1), 0))::bigint AS m
        FROM orders o
        WHERE o.store_id = ${storeId}::uuid
          AND o.placed_at >= ${prevFrom} AND o.placed_at < ${q.to}
          AND o.status NOT IN ('canceled', 'refunded')
          AND o.email IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM "reviews"."review_email_events" e
            JOIN "reviews"."review_requests" r ON r.id = e.request_id
            WHERE e.store_id = ${storeId}::uuid AND e.kind = 'clicked'
              AND r.email = lower(o.email)
              AND e.created_at <= o.placed_at
              AND e.created_at > o.placed_at - interval '7 days')
        GROUP BY 1`,
      this.prisma.reviewRequest.findFirst({
        where: { store_id: storeId },
        orderBy: { created_at: "asc" },
        select: { created_at: true },
      }),
      this.prisma.review.findFirst({
        where: { store_id: storeId, source: { not: "import" } },
        orderBy: { created_at: "asc" },
        select: { created_at: true },
      }),
    ]);
    const toMap = (rows: DayRow[], key: "n" | "m" = "n") =>
      new Map(rows.map((r) => [dayKey(new Date(r.d)), Number(r[key] ?? 0)]));
    const series = (m: Map<string, number>, from: Date, length = days) =>
      Array.from({ length }, (_, i) => m.get(dayKey(new Date(from.getTime() + i * DAY_MS))) ?? 0);
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    // No "before" when the store had no requests or reviews yet when the period began.
    const first = [firstReq?.created_at, firstReview?.created_at]
      .filter((d): d is Date => d !== undefined)
      .sort((a, b) => a.getTime() - b.getTime())[0];
    const hadPrevious = first ? first < q.from : false;
    const metric = (m: Map<string, number>): DashboardMetric => {
      const daily = series(m, q.from);
      return { value: sum(daily), previous: hadPrevious ? sum(series(m, prevFrom)) : null, daily };
    };
    const rate = (num: number, den: number) =>
      den > 0 ? Math.round(Math.min(1, num / den) * 1000) / 10 : 0;
    const sentMap = toMap(sent);
    const doneMap = toMap(completed);
    const collectedMap = toMap(collected);
    const s = metric(sentMap);
    const c = metric(doneMap);
    return {
      metrics: {
        requests_sent: s,
        response_rate: {
          value: rate(c.value, s.value),
          previous: hadPrevious
            ? rate(sum(series(doneMap, prevFrom)), sum(series(sentMap, prevFrom)))
            : null,
          daily: c.daily.map((n, i) => rate(n, s.daily[i] ?? 0)),
        },
        collected: metric(collectedMap),
        with_media: metric(toMap(media)),
        sales_minor: metric(toMap(sales, "m")),
      },
      week: series(collectedMap, weekFrom, 7),
    };
  }

  /**
   * Opens and clicks of request and reminder emails in the period (one per email), and
   * "Sales from review emails": orders placed in the period by a customer who clicked a
   * review email in the 7 days before, in the store's currency. Canceled orders and
   * refunds are left out.
   */
  private async emails(storeId: string, q: ReviewsDashboardQuery) {
    const [opens, clicks, sales, store] = await Promise.all([
      this.prisma.$queryRaw<[{ n: bigint }]>`
        SELECT count(DISTINCT (request_id, email))::bigint AS n FROM "reviews"."review_email_events"
        WHERE store_id = ${storeId}::uuid AND kind = 'opened'
          AND created_at >= ${q.from} AND created_at < ${q.to}`,
      this.prisma.$queryRaw<[{ n: bigint }]>`
        SELECT count(DISTINCT (request_id, email))::bigint AS n FROM "reviews"."review_email_events"
        WHERE store_id = ${storeId}::uuid AND kind = 'clicked'
          AND created_at >= ${q.from} AND created_at < ${q.to}`,
      this.prisma.$queryRaw<[{ orders: bigint; amount: bigint | null }]>`
        SELECT count(*)::bigint AS orders,
          sum(GREATEST(COALESCE(o.store_total_minor, o.total_minor) - o.refunded_minor
            * COALESCE(o.fx_rate, 1), 0))::bigint AS amount
        FROM orders o
        WHERE o.store_id = ${storeId}::uuid
          AND o.placed_at >= ${q.from} AND o.placed_at < ${q.to}
          AND o.status NOT IN ('canceled', 'refunded')
          AND o.email IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM "reviews"."review_email_events" e
            JOIN "reviews"."review_requests" r ON r.id = e.request_id
            WHERE e.store_id = ${storeId}::uuid AND e.kind = 'clicked'
              AND r.email = lower(o.email)
              AND e.created_at <= o.placed_at
              AND e.created_at > o.placed_at - interval '7 days')`,
      this.prisma.store.findUnique({ where: { id: storeId }, select: { currency: true } }),
    ]);
    return {
      opened: Number(opens[0].n),
      clicked: Number(clicks[0].n),
      sales: {
        orders: Number(sales[0].orders),
        amount_minor: Number(sales[0].amount ?? 0),
        currency: store?.currency ?? "USD",
      },
    };
  }

  /**
   * The getting-started checklist. Steps tick themselves where the store's data shows
   * them done (a colour chosen, the reviews section in the live theme, a discount on,
   * reviews imported); the rest tick when the merchant saves that screen.
   */
  private async setup(storeId: string, s: ReviewsSettings): Promise<ReviewsSetupStep[]> {
    const [theme, imported] = await Promise.all([
      this.prisma.theme.findFirst({
        where: { store_id: storeId, role: "live" },
        select: { live_data: true, data: true },
      }),
      this.prisma.review.count({ where: { store_id: storeId, source: "import" }, take: 1 }),
    ]);
    const data = (theme?.live_data ?? theme?.data) as ThemeShape;
    const onProductPage = (data?.templates?.product ?? []).some(
      (x) => x.type === "product_reviews" && !x.disabled,
    );
    const auto: Record<string, boolean> = {
      branding: s.star_color !== null || s.brand_color !== null,
      product_page: onProductPage,
      photo_discount: s.thank_you_enabled,
      import: imported > 0,
    };
    return REVIEWS_SETUP_STEPS.map((step) => ({
      key: step.key,
      label: step.label,
      optional: step.optional,
      state:
        auto[step.key] || s.setup_done.includes(step.key)
          ? "done"
          : step.optional && s.setup_skipped.includes(step.key)
            ? "skipped"
            : "todo",
    }));
  }
}
