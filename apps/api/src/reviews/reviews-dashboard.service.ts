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
    const [sent, reminders, completed, scheduled, collected, withMedia, verified, stats, setup] =
      await Promise.all([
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
      stats,
      setup: { hidden: settings.setup_hidden, steps: setup },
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
