import { Injectable } from "@nestjs/common";
import { Prisma } from "@cartforge/database";
import {
  POPUPS_SETUP_STEPS,
  signupFormsOnLimit,
  type PopupsDashboard,
  type PopupsMetric,
  type PopupsSetupStep,
  type SignupFormType,
} from "@cartforge/types";
import type { PopupsDashboardQuery, PopupsSettings } from "@cartforge/validation";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { PrismaService } from "@cartforge/server-kit/prisma";

const DAY_MS = 86_400_000;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);

type DayRow = { d: Date; n: bigint | number | null; m?: bigint | number | null };

/**
 * Apps → Popups → Dashboard (docs/APPS.md §7.3). The same layout as every app's
 * dashboard: Getting started, At a glance (each metric against the period before it,
 * with a value per day), the forms that are on, and the week's new subscribers.
 */
@Injectable()
export class PopupsDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly extensions: ExtensionsService,
  ) {}

  async get(storeId: string, q: PopupsDashboardQuery): Promise<PopupsDashboard> {
    const settings = (await this.extensions.settingsOf(storeId, "popups")) as PopupsSettings;
    const span = q.to.getTime() - q.from.getTime();
    const days = Math.round(span / DAY_MS);
    const prevFrom = new Date(q.from.getTime() - span);
    const today = new Date(dayKey(new Date()) + "T00:00:00Z");
    const weekFrom = new Date(today.getTime() - 6 * DAY_MS);
    const weekTo = new Date(today.getTime() + DAY_MS);

    const [store, views, signups, sales, codesGiven, onCount, first, setup] = await Promise.all([
      this.prisma.store.findUnique({
        where: { id: storeId },
        select: { plan: true, currency: true },
      }),
      this.prisma.$queryRaw<DayRow[]>`
        SELECT day AS d, SUM(views) AS n FROM "popups"."form_daily_stats"
        WHERE store_id = ${storeId}::uuid AND day >= ${prevFrom}::date AND day < ${q.to}::date
        GROUP BY day`,
      this.prisma.$queryRaw<DayRow[]>`
        SELECT (created_at AT TIME ZONE 'UTC')::date AS d, COUNT(*) AS n FROM "popups"."form_signups"
        WHERE store_id = ${storeId}::uuid
          AND created_at >= ${prevFrom < weekFrom ? prevFrom : weekFrom}
          AND created_at < ${q.to > weekTo ? q.to : weekTo}
        GROUP BY 1`,
      // Orders that used a code given by a form, by the day they were placed.
      this.prisma.$queryRaw<DayRow[]>`
        SELECT (o.placed_at AT TIME ZONE 'UTC')::date AS d, COUNT(*) AS n, SUM(o.total_minor) AS m
        FROM orders o
        WHERE o.store_id = ${storeId}::uuid
          AND o.placed_at >= ${prevFrom} AND o.placed_at < ${q.to}
          AND EXISTS (
            -- A one-time code counts whoever used it; a shared code only for the subscriber.
            SELECT 1 FROM "popups"."form_signups" s
            JOIN discounts dc ON dc.id = s.discount_id
            JOIN discount_redemptions r ON r.discount_id = dc.id AND r.order_id = o.id
            WHERE s.store_id = ${storeId}::uuid
              AND (dc.usage_limit = 1 OR r.email = s.email))
        GROUP BY 1`,
      this.prisma.formSignup.count({
        where: { store_id: storeId, code: { not: null }, created_at: { gte: q.from, lt: q.to } },
      }),
      this.prisma.signupForm.count({ where: { store_id: storeId, status: "on" } }),
      this.prisma.signupForm.findFirst({
        where: { store_id: storeId },
        orderBy: { created_at: "asc" },
        select: { created_at: true },
      }),
      this.setup(storeId, settings),
    ]);

    // Day → value maps, then a value per day of the period (and of the one before).
    const toMap = (rows: DayRow[], key: "n" | "m" = "n") =>
      new Map(rows.map((r) => [dayKey(new Date(r.d)), Number(r[key] ?? 0)]));
    const series = (m: Map<string, number>, from: Date) =>
      Array.from(
        { length: days },
        (_, i) => m.get(dayKey(new Date(from.getTime() + i * DAY_MS))) ?? 0,
      );
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    // No "before" when the store had no form yet at the start of the previous period.
    const hadPrevious = first ? first.created_at < q.from : false;
    const metric = (m: Map<string, number>): PopupsMetric => {
      const daily = series(m, q.from);
      return { value: sum(daily), previous: hadPrevious ? sum(series(m, prevFrom)) : null, daily };
    };

    const vMap = toMap(views);
    const sMap = toMap(signups);
    const v = metric(vMap);
    const s = metric(sMap);
    const rate = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);
    const vPrev = hadPrevious ? sum(series(vMap, prevFrom)) : 0;
    const sPrev = hadPrevious ? sum(series(sMap, prevFrom)) : 0;
    const signupRate: PopupsMetric = {
      value: rate(s.value, v.value),
      previous: hadPrevious ? rate(sPrev, vPrev) : null,
      daily: s.daily.map((n, i) => rate(n, v.daily[i] ?? 0)),
    };

    const week = Array.from(
      { length: 7 },
      (_, i) => sMap.get(dayKey(new Date(weekFrom.getTime() + i * DAY_MS))) ?? 0,
    );

    return {
      from: q.from.toISOString(),
      to: q.to.toISOString(),
      metrics: {
        views: v,
        signups: s,
        signup_rate: signupRate,
        codes_used: metric(toMap(sales)),
        sales_minor: metric(toMap(sales, "m")),
      },
      codes_given: codesGiven,
      currency: store?.currency ?? "USD",
      forms_on: {
        count: onCount,
        limit: signupFormsOnLimit(store?.plan),
        plan: store?.plan ?? "trial",
      },
      top_forms: await this.topForms(storeId, q),
      week,
      setup: { hidden: settings.setup_hidden, steps: setup },
    };
  }

  private async topForms(
    storeId: string,
    q: PopupsDashboardQuery,
  ): Promise<PopupsDashboard["top_forms"]> {
    const forms = await this.prisma.signupForm.findMany({
      where: { store_id: storeId, status: "on" },
      select: { id: true, name: true, type: true },
    });
    if (!forms.length) return [];
    const ids = forms.map((f) => f.id);
    const [signups, views] = await Promise.all([
      this.prisma.formSignup.groupBy({
        by: ["form_id"],
        where: { store_id: storeId, form_id: { in: ids }, created_at: { gte: q.from, lt: q.to } },
        _count: { _all: true },
      }),
      this.prisma.formDailyStat.groupBy({
        by: ["form_id"],
        where: { store_id: storeId, form_id: { in: ids }, day: { gte: q.from, lt: q.to } },
        _sum: { views: true },
      }),
    ]);
    const sBy = new Map(signups.map((r) => [r.form_id, r._count._all]));
    const vBy = new Map(views.map((r) => [r.form_id, r._sum.views ?? 0]));
    return forms
      .map((f) => {
        const n = sBy.get(f.id) ?? 0;
        const seen = vBy.get(f.id) ?? 0;
        return {
          id: f.id,
          name: f.name,
          type: f.type as SignupFormType,
          signups: n,
          signup_rate: seen > 0 ? n / seen : null,
        };
      })
      .sort((a, b) => b.signups - a.signups || a.name.localeCompare(b.name))
      .slice(0, 5);
  }

  /**
   * Getting started. Steps tick themselves from the store's forms (one made, an offer
   * set, one turned on, a footer form on); the welcome email ticks when it is saved.
   */
  private async setup(storeId: string, s: PopupsSettings): Promise<PopupsSetupStep[]> {
    const forms = await this.prisma.signupForm.findMany({
      where: { store_id: storeId },
      select: { status: true, type: true, offer: true },
    });
    const hasOffer = forms.some(
      (f) => ((f.offer as Prisma.JsonObject | null)?.type ?? "none") !== "none",
    );
    const auto: Record<string, boolean> = {
      template: forms.length > 0,
      offer: hasOffer,
      turn_on: forms.some((f) => f.status === "on"),
      footer: forms.some((f) => f.status === "on" && f.type === "embedded"),
      welcome_email: false,
    };
    return POPUPS_SETUP_STEPS.map((step) => ({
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
