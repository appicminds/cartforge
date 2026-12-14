import { Injectable } from "@nestjs/common";
import {
  REVIEWS_SETUP_STEPS,
  type ReviewsDashboard,
  type ReviewsSetupStep,
} from "@cartforge/types";
import type { ReviewsDashboardQuery, ReviewsSettings } from "@cartforge/validation";
import { ExtensionsService } from "../extensions/extensions.service";
import { PrismaService } from "../prisma/prisma.service";
import { ReviewsService } from "./reviews.service";

type Section = { type?: string; disabled?: boolean };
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
        SELECT count(DISTINCT (request_id, email))::bigint AS n FROM review_email_events
        WHERE store_id = ${storeId}::uuid AND kind = 'opened'
          AND created_at >= ${q.from} AND created_at < ${q.to}`,
      this.prisma.$queryRaw<[{ n: bigint }]>`
        SELECT count(DISTINCT (request_id, email))::bigint AS n FROM review_email_events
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
            SELECT 1 FROM review_email_events e
            JOIN review_requests r ON r.id = e.request_id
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
