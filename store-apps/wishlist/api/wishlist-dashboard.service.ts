import { Injectable } from "@nestjs/common";
import {
  WISHLIST_SETUP_STEPS,
  wishlistEmailAllowance,
  type DashboardMetric,
  type WishlistDashboard,
  type WishlistEmailUsage,
  type WishlistSetupStep,
} from "@cartforge/types";
import type { WishlistDashboardQuery, WishlistSettings } from "@cartforge/validation";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { WISHLIST_ATTRIBUTION_DAYS, WishlistService } from "./wishlist.service";

const DAY_MS = 86_400_000;
const dayKey = (d: Date) => d.toISOString().slice(0, 10);
type DayRow = { d: Date; n: bigint | number | null; m?: bigint | number | null };

/**
 * Apps → Wishlist → Dashboard (docs/APPS.md §8.3): the same layout as every app's
 * dashboard (Getting started, At a glance, a list, the week's card).
 */
@Injectable()
export class WishlistDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly wishlist: WishlistService,
  ) {}

  async get(storeId: string, q: WishlistDashboardQuery): Promise<WishlistDashboard> {
    const settings = await this.wishlist.settings(storeId);
    const span = q.to.getTime() - q.from.getTime();
    const days = Math.round(span / DAY_MS);
    const prevFrom = new Date(q.from.getTime() - span);
    const today = new Date(dayKey(new Date()) + "T00:00:00Z");
    const weekFrom = new Date(today.getTime() - 6 * DAY_MS);
    const weekTo = new Date(today.getTime() + DAY_MS);
    const savesFrom = prevFrom < weekFrom ? prevFrom : weekFrom;
    const savesTo = q.to > weekTo ? q.to : weekTo;

    const [store, saves, requests, emails, sales, first, usage, wanted, setup] = await Promise.all([
      this.prisma.store.findUnique({ where: { id: storeId }, select: { currency: true } }),
      this.prisma.$queryRaw<DayRow[]>`
        SELECT (created_at AT TIME ZONE 'UTC')::date AS d, COUNT(*) AS n FROM "wishlist"."wishlist_items"
        WHERE store_id = ${storeId}::uuid AND created_at >= ${savesFrom} AND created_at < ${savesTo}
        GROUP BY 1`,
      this.prisma.$queryRaw<DayRow[]>`
        SELECT (created_at AT TIME ZONE 'UTC')::date AS d, COUNT(*) AS n FROM stock_alerts
        WHERE store_id = ${storeId}::uuid AND created_at >= ${prevFrom} AND created_at < ${q.to}
        GROUP BY 1`,
      // n = sent, m = clicked, o = opened (by the day sent).
      this.prisma.$queryRaw<(DayRow & { o: bigint | number | null })[]>`
        SELECT (sent_at AT TIME ZONE 'UTC')::date AS d, COUNT(*) AS n,
               COUNT(clicked_at) AS m, COUNT(opened_at) AS o
        FROM "wishlist"."wishlist_emails"
        WHERE store_id = ${storeId}::uuid AND sent_at >= ${prevFrom} AND sent_at < ${q.to}
        GROUP BY 1`,
      // Orders with a product from a clicked email, placed within 7 days of the click.
      this.prisma.$queryRaw<DayRow[]>`
        SELECT (o.placed_at AT TIME ZONE 'UTC')::date AS d, COUNT(*) AS n, SUM(o.total_minor) AS m
        FROM orders o
        WHERE o.store_id = ${storeId}::uuid AND o.placed_at >= ${prevFrom} AND o.placed_at < ${q.to}
          AND o.email IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM "wishlist"."wishlist_emails" e JOIN order_items i ON i.order_id = o.id
            WHERE e.store_id = ${storeId}::uuid AND e.clicked_at IS NOT NULL
              AND e.email = lower(o.email) AND e.product_id = i.product_id
              AND o.placed_at >= e.clicked_at
              AND o.placed_at < e.clicked_at + make_interval(days => ${WISHLIST_ATTRIBUTION_DAYS}::int))
        GROUP BY 1`,
      this.prisma.$queryRaw<{ first: Date | null }[]>`
        SELECT LEAST(
          (SELECT MIN(created_at) FROM "wishlist"."wishlist_items" WHERE store_id = ${storeId}::uuid),
          (SELECT MIN(created_at) FROM stock_alerts WHERE store_id = ${storeId}::uuid)) AS first`,
      this.usage(storeId),
      this.wishlist.mostWanted(storeId, { filter: "all" }, 5),
      this.setup(storeId, settings),
    ]);

    const toMap = (rows: DayRow[], key: "n" | "m" = "n") =>
      new Map(rows.map((r) => [dayKey(new Date(r.d)), Number(r[key] ?? 0)]));
    const series = (m: Map<string, number>, from: Date) =>
      Array.from(
        { length: days },
        (_, i) => m.get(dayKey(new Date(from.getTime() + i * DAY_MS))) ?? 0,
      );
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    const firstAt = first[0]?.first ? new Date(first[0].first) : null;
    const hadPrevious = firstAt ? firstAt < q.from : false;
    const metric = (m: Map<string, number>): DashboardMetric => {
      const daily = series(m, q.from);
      return { value: sum(daily), previous: hadPrevious ? sum(series(m, prevFrom)) : null, daily };
    };
    const rate = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 0);

    const sMap = toMap(saves);
    const sentMap = toMap(emails);
    const clickMap = toMap(emails, "m");
    const sent = metric(sentMap);
    const clicked = metric(clickMap);
    const opened = sum(emails.filter((e) => new Date(e.d) >= q.from).map((e) => Number(e.o ?? 0)));
    const clickRate: DashboardMetric = {
      value: rate(clicked.value, sent.value),
      previous:
        hadPrevious && sent.previous !== null && clicked.previous !== null
          ? rate(clicked.previous, sent.previous)
          : null,
      daily: clicked.daily.map((n, i) => rate(n, sent.daily[i] ?? 0)),
    };

    return {
      from: q.from.toISOString(),
      to: q.to.toISOString(),
      metrics: {
        saves: metric(sMap),
        requests: metric(toMap(requests)),
        emails_sent: sent,
        click_rate: clickRate,
        sales_minor: metric(toMap(sales, "m")),
      },
      currency: store?.currency ?? "USD",
      open_rate: rate(opened, sent.value),
      usage,
      most_wanted: wanted,
      week: Array.from(
        { length: 7 },
        (_, i) => sMap.get(dayKey(new Date(weekFrom.getTime() + i * DAY_MS))) ?? 0,
      ),
      setup: { hidden: settings.setup_hidden, steps: setup },
    };
  }

  /** Price-drop, low-stock and reminder emails this month against the plan's allowance. */
  async usage(storeId: string, now = new Date()): Promise<WishlistEmailUsage> {
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
    const [store, used] = await Promise.all([
      this.prisma.store.findUnique({ where: { id: storeId }, select: { plan: true } }),
      this.prisma.wishlistEmail.count({
        where: {
          store_id: storeId,
          kind: { not: "back_in_stock" },
          sent_at: { gte: start, lt: next },
        },
      }),
    ]);
    return {
      used,
      allowance: wishlistEmailAllowance(store?.plan),
      plan: store?.plan ?? "trial",
      resets_at: next.toISOString(),
    };
  }

  /** Getting started: the heart and the emails tick themselves; the rest the merchant ticks. */
  private async setup(storeId: string, s: WishlistSettings): Promise<WishlistSetupStep[]> {
    const saved = await this.prisma.wishlistItem.count({ where: { store_id: storeId }, take: 1 });
    const auto: Record<string, boolean> = {
      heart: (s.card_heart || s.product_heart) && saved > 0,
      look: false,
      emails: false,
      test_email: false,
    };
    return WISHLIST_SETUP_STEPS.map((step) => ({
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
