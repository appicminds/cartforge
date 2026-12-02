import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma, storeScoped } from "@cartforge/database";
import type {
  PosChannelReport,
  PosLocationStock,
  PosReorderRow,
  PosSalesReport,
  PosSalesRow,
  PosShiftRow,
  PosTaxReport,
} from "@cartforge/types";
import type { PosReportQuery } from "@cartforge/validation";
import { AppException } from "../common/app-exception";
import { PrismaService } from "../prisma/prisma.service";

const TENDER_LABEL: Record<string, string> = {
  cash: "Cash",
  card: "Card",
  wallet: "Wallet / QR",
  split: "Split",
  other: "Other",
};

const n = (v: bigint | number | null | undefined) => Number(v ?? 0);

type Bucket = Omit<PosSalesRow, "label" | "split_label" | "net_minor">;

/**
 * Point of Sale reports (docs/POS.md, POS-3). Days are the store's own calendar days (its
 * time zone); amounts are in the store currency (register sales are always in it). Sales
 * count on the day the register made them; returns on the day they were made, at the shop,
 * register and cashier that took them.
 */
@Injectable()
export class PosReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async sales(storeId: string, q: PosReportQuery): Promise<PosSalesReport> {
    const store = await this.store(storeId);
    const tz = store.timezone;
    const range = { from: q.from, to: q.to, tz };
    const buckets = new Map<string, Bucket>();
    const bucket = (key: string, split: string | null): Bucket => {
      const id = `${key}|${split ?? ""}`;
      let b = buckets.get(id);
      if (!b) {
        b = {
          key,
          ...(q.split && { split_key: split }),
          orders: 0,
          items: 0,
          sales_minor: 0,
          discount_minor: 0,
          tax_minor: 0,
          refunds_minor: 0,
          returned_items: 0,
        };
        buckets.set(id, b);
      }
      return b;
    };
    const splitCol = (o: string) =>
      q.split === "location"
        ? Prisma.sql`${Prisma.raw(o)}.location_id::text`
        : q.split === "register"
          ? Prisma.sql`${Prisma.raw(o)}.pos_register_id::text`
          : q.split === "staff"
            ? Prisma.sql`${Prisma.raw(o)}.staff_id::text`
            : Prisma.sql`NULL::text`;

    const saleWhere = this.saleWhere(storeId, q, range);
    const refundWhere = this.refundWhere(storeId, q, range);

    // ── Sales ──
    if (q.group === "product") {
      const rows = await this.prisma.$queryRaw<
        {
          key: string;
          title: string;
          variant_title: string;
          sku: string | null;
          orders: bigint;
          items: bigint;
          sales: bigint;
          discount: bigint;
          tax: bigint;
        }[]
      >`
        SELECT COALESCE(i.variant_id::text, i.product_title) AS key,
               MAX(i.product_title) AS title, MAX(i.variant_title) AS variant_title,
               MAX(i.sku) AS sku, COUNT(DISTINCT o.id) AS orders, SUM(i.quantity) AS items,
               SUM(i.unit_price_minor * i.quantity - i.discount_minor
                   + CASE WHEN o.prices_include_tax THEN 0 ELSE i.tax_minor END) AS sales,
               SUM(i.discount_minor) AS discount, SUM(i.tax_minor) AS tax
        FROM order_items i JOIN orders o ON o.id = i.order_id
        WHERE ${saleWhere}
        GROUP BY 1`;
      const labels = new Map<string, { label: string; sku: string | null }>();
      for (const r of rows) {
        const b = bucket(r.key, null);
        b.orders += n(r.orders);
        b.items += n(r.items);
        b.sales_minor += n(r.sales);
        b.discount_minor += n(r.discount);
        b.tax_minor += n(r.tax);
        labels.set(r.key, {
          label: r.variant_title ? `${r.title} – ${r.variant_title}` : r.title,
          sku: r.sku,
        });
      }
      const returned = await this.prisma.$queryRaw<
        { key: string; title: string; variant_title: string; sku: string | null; items: bigint }[]
      >`
        SELECT COALESCE(i.variant_id::text, i.product_title) AS key,
               MAX(i.product_title) AS title, MAX(i.variant_title) AS variant_title,
               MAX(i.sku) AS sku, SUM(ri.quantity) AS items
        FROM refund_items ri
        JOIN refunds r ON r.id = ri.refund_id
        JOIN order_items i ON i.id = ri.order_item_id
        JOIN orders o ON o.id = r.order_id
        WHERE ${refundWhere}
        GROUP BY 1`;
      for (const r of returned) {
        bucket(r.key, null).returned_items += n(r.items);
        if (!labels.has(r.key))
          labels.set(r.key, {
            label: r.variant_title ? `${r.title} – ${r.variant_title}` : r.title,
            sku: r.sku,
          });
      }
      const summary = await this.summary(saleWhere, refundWhere);
      const out = [...buckets.values()]
        .map((b) => ({
          ...b,
          label: labels.get(b.key)?.label ?? b.key,
          sku: labels.get(b.key)?.sku ?? null,
          net_minor: b.sales_minor,
        }))
        .sort((a, b) => b.sales_minor - a.sales_minor || a.label.localeCompare(b.label))
        .slice(0, 500);
      return this.report(store, q, summary, out);
    }

    if (q.group === "tender") {
      const paid = await this.prisma.$queryRaw<{ key: string; orders: bigint; amount: bigint }[]>`
        SELECT regexp_replace(p.provider, '^pos_', '') AS key, COUNT(DISTINCT o.id) AS orders,
               SUM(p.amount_minor) AS amount
        FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE ${saleWhere} AND p.provider LIKE 'pos_%'
        GROUP BY 1`;
      for (const r of paid) {
        const b = bucket(r.key, null);
        b.orders += n(r.orders);
        b.sales_minor += n(r.amount);
      }
      const back = await this.prisma.$queryRaw<{ key: string; amount: bigint; items: bigint }[]>`
        SELECT CASE WHEN r.method LIKE 'pos_%' THEN regexp_replace(r.method, '^pos_', '')
                    ELSE 'other' END AS key,
               SUM(r.amount_minor) AS amount,
               COALESCE(SUM((SELECT SUM(quantity) FROM refund_items WHERE refund_id = r.id)), 0) AS items
        FROM refunds r JOIN orders o ON o.id = r.order_id
        WHERE ${refundWhere}
        GROUP BY 1`;
      for (const r of back) {
        const b = bucket(r.key, null);
        b.refunds_minor += n(r.amount);
        b.returned_items += n(r.items);
      }
      const summary = await this.summary(saleWhere, refundWhere);
      const order = ["cash", "card", "wallet", "other"];
      const out = [...buckets.values()]
        .map((b) => ({
          ...b,
          label: TENDER_LABEL[b.key] ?? b.key,
          net_minor: b.sales_minor - b.refunds_minor,
        }))
        .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
      return this.report(store, q, summary, out);
    }

    const saleKey =
      q.group === "day"
        ? Prisma.sql`to_char((COALESCE(o.sold_at, o.placed_at) AT TIME ZONE ${tz})::date, 'YYYY-MM-DD')`
        : q.group === "location"
          ? Prisma.sql`o.location_id::text`
          : q.group === "register"
            ? Prisma.sql`o.pos_register_id::text`
            : Prisma.sql`o.staff_id::text`;
    const sold = await this.prisma.$queryRaw<
      {
        key: string | null;
        split: string | null;
        orders: bigint;
        sales: bigint;
        discount: bigint;
        tax: bigint;
        items: bigint;
      }[]
    >`
      SELECT ${saleKey} AS key, ${splitCol("o")} AS split, COUNT(*) AS orders,
             SUM(o.total_minor) AS sales, SUM(o.discount_minor) AS discount, SUM(o.tax_minor) AS tax,
             SUM((SELECT SUM(quantity) FROM order_items WHERE order_id = o.id)) AS items
      FROM orders o
      WHERE ${saleWhere}
      GROUP BY 1, 2`;
    for (const r of sold) {
      const b = bucket(r.key ?? "", r.split);
      b.orders += n(r.orders);
      b.items += n(r.items);
      b.sales_minor += n(r.sales);
      b.discount_minor += n(r.discount);
      b.tax_minor += n(r.tax);
    }
    const refundKey =
      q.group === "day"
        ? Prisma.sql`to_char((r.created_at AT TIME ZONE ${tz})::date, 'YYYY-MM-DD')`
        : q.group === "location"
          ? Prisma.sql`COALESCE(r.location_id, o.location_id)::text`
          : q.group === "register"
            ? Prisma.sql`COALESCE(r.pos_register_id, o.pos_register_id)::text`
            : Prisma.sql`r.created_by::text`;
    const refundSplit =
      q.split === "location"
        ? Prisma.sql`COALESCE(r.location_id, o.location_id)::text`
        : q.split === "register"
          ? Prisma.sql`COALESCE(r.pos_register_id, o.pos_register_id)::text`
          : q.split === "staff"
            ? Prisma.sql`r.created_by::text`
            : Prisma.sql`NULL::text`;
    const back = await this.prisma.$queryRaw<
      { key: string | null; split: string | null; amount: bigint; items: bigint }[]
    >`
      SELECT ${refundKey} AS key, ${refundSplit} AS split, SUM(r.amount_minor) AS amount,
             COALESCE(SUM((SELECT SUM(quantity) FROM refund_items WHERE refund_id = r.id)), 0) AS items
      FROM refunds r JOIN orders o ON o.id = r.order_id
      WHERE ${refundWhere}
      GROUP BY 1, 2`;
    for (const r of back) {
      const b = bucket(r.key ?? "", r.split);
      b.refunds_minor += n(r.amount);
      b.returned_items += n(r.items);
    }

    // Every day of the range shows, even without sales (unless split, where it'd be noise).
    if (q.group === "day" && !q.split)
      for (const day of daysBetween(q.from, q.to)) bucket(day, null);

    const names = await this.names(storeId);
    const label = (group: string, key: string | null | undefined) => {
      if (!key) return group === "staff" ? "Unknown" : "—";
      if (group === "day") return key;
      if (group === "location") return names.locations.get(key) ?? "Removed shop";
      if (group === "register") return names.registers.get(key) ?? "Removed register";
      return names.users.get(key) ?? "Former staff";
    };
    const out = [...buckets.values()]
      .map((b) => ({
        ...b,
        label: label(q.group, b.key),
        ...(q.split && { split_label: label(q.split, b.split_key) }),
        net_minor: b.sales_minor - b.refunds_minor,
      }))
      .sort((a, b) =>
        q.group === "day"
          ? a.key.localeCompare(b.key) || (a.split_label ?? "").localeCompare(b.split_label ?? "")
          : b.sales_minor - a.sales_minor || a.label.localeCompare(b.label),
      );
    const summary = await this.summary(saleWhere, refundWhere);
    return this.report(store, q, summary, out);
  }

  /** Online orders next to in-store sales per day, in the store currency. */
  async channels(storeId: string, q: Pick<PosReportQuery, "from" | "to">) {
    const store = await this.store(storeId);
    const tz = store.timezone;
    const rows = await this.prisma.$queryRaw<
      { day: string; channel: string; orders: bigint; amount: Prisma.Decimal | bigint }[]
    >`
      SELECT to_char((COALESCE(o.sold_at, o.placed_at) AT TIME ZONE ${tz})::date, 'YYYY-MM-DD') AS day,
             CASE WHEN o.source = 'pos' THEN 'in_store' ELSE 'online' END AS channel,
             COUNT(*) AS orders, SUM(COALESCE(o.store_total_minor, o.total_minor)) AS amount
      FROM orders o
      WHERE o.store_id = ${storeId}::uuid AND o.status <> 'canceled'
        AND (COALESCE(o.sold_at, o.placed_at) AT TIME ZONE ${tz})::date
            BETWEEN ${q.from}::date AND ${q.to}::date
      GROUP BY 1, 2`;
    const days = new Map(
      daysBetween(q.from, q.to).map((day) => [
        day,
        { day, online_orders: 0, online_minor: 0, in_store_orders: 0, in_store_minor: 0 },
      ]),
    );
    const totals = { online_orders: 0, online_minor: 0, in_store_orders: 0, in_store_minor: 0 };
    for (const r of rows) {
      const d = days.get(r.day);
      if (!d) continue;
      const k = r.channel === "in_store" ? "in_store" : "online";
      d[`${k}_orders`] += n(r.orders);
      d[`${k}_minor`] += Number(r.amount ?? 0);
      totals[`${k}_orders`] += n(r.orders);
      totals[`${k}_minor`] += Number(r.amount ?? 0);
    }
    return {
      from: q.from,
      to: q.to,
      currency: store.currency,
      rows: [...days.values()],
      totals,
    } satisfies PosChannelReport;
  }

  /** Tax collected by rate, online and in store (store currency). */
  async tax(storeId: string, q: Pick<PosReportQuery, "from" | "to" | "location_id">) {
    const store = await this.store(storeId);
    const tz = store.timezone;
    const loc = q.location_id
      ? Prisma.sql`AND o.location_id = ${q.location_id}::uuid`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<
      {
        label: string | null;
        rate: number;
        channel: string;
        inclusive: boolean;
        orders: bigint;
        taxable: Prisma.Decimal;
        tax: Prisma.Decimal;
      }[]
    >`
      SELECT o.tax_label AS label, o.tax_rate_bps AS rate,
             CASE WHEN o.source = 'pos' THEN 'in_store' ELSE 'online' END AS channel,
             o.prices_include_tax AS inclusive, COUNT(*) AS orders,
             ROUND(SUM((o.subtotal_minor - o.discount_minor
                        - CASE WHEN o.prices_include_tax THEN o.tax_minor ELSE 0 END)
                       * COALESCE(o.fx_rate, 1))) AS taxable,
             ROUND(SUM(o.tax_minor * COALESCE(o.fx_rate, 1))) AS tax
      FROM orders o
      WHERE o.store_id = ${storeId}::uuid AND o.status <> 'canceled'
        AND (COALESCE(o.sold_at, o.placed_at) AT TIME ZONE ${tz})::date
            BETWEEN ${q.from}::date AND ${q.to}::date ${loc}
      GROUP BY 1, 2, 3, 4
      ORDER BY 3, 2 DESC`;
    return {
      from: q.from,
      to: q.to,
      currency: store.currency,
      rows: rows.map((r) => ({
        label: r.label ?? (r.rate ? "Tax" : "No tax"),
        rate_bps: r.rate,
        channel: r.channel === "in_store" ? ("in_store" as const) : ("online" as const),
        prices_include_tax: r.inclusive,
        orders: n(r.orders),
        taxable_minor: Number(r.taxable ?? 0),
        tax_minor: Number(r.tax ?? 0),
      })),
    } satisfies PosTaxReport;
  }

  /** Shifts opened in the range, newest first, with their cash difference. */
  async shifts(
    storeId: string,
    q: Pick<PosReportQuery, "from" | "to" | "location_id" | "register_id" | "staff_id">,
  ): Promise<PosShiftRow[]> {
    const store = await this.store(storeId);
    const ids = await this.prisma.$queryRaw<{ id: string }[]>`
      SELECT s.id FROM pos_shifts s JOIN pos_registers g ON g.id = s.register_id
      WHERE s.store_id = ${storeId}::uuid
        AND (s.opened_at AT TIME ZONE ${store.timezone})::date
            BETWEEN ${q.from}::date AND ${q.to}::date
        ${q.location_id ? Prisma.sql`AND g.location_id = ${q.location_id}::uuid` : Prisma.empty}
        ${q.register_id ? Prisma.sql`AND s.register_id = ${q.register_id}::uuid` : Prisma.empty}
        ${
          q.staff_id
            ? Prisma.sql`AND (s.opened_by = ${q.staff_id}::uuid OR s.closed_by = ${q.staff_id}::uuid)`
            : Prisma.empty
        }
      ORDER BY s.opened_at DESC
      LIMIT 500`;
    if (!ids.length) return [];
    const shifts = await this.prisma.posShift.findMany({
      where: { id: { in: ids.map((r) => r.id) } },
      include: {
        register: {
          select: {
            id: true,
            name: true,
            code: true,
            location: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: { opened_at: "desc" },
    });
    const shiftIds = shifts.map((s) => s.id);
    const [sales, cash, refunds, names] = await Promise.all([
      this.prisma.order.groupBy({
        by: ["pos_shift_id"],
        where: { store_id: storeId, pos_shift_id: { in: shiftIds }, status: { not: "canceled" } },
        _count: true,
        _sum: { total_minor: true },
      }),
      this.prisma.$queryRaw<{ shift: string; amount: bigint }[]>`
        SELECT o.pos_shift_id::text AS shift, SUM(p.amount_minor) AS amount
        FROM payments p JOIN orders o ON o.id = p.order_id
        WHERE o.pos_shift_id = ANY(${shiftIds}::uuid[]) AND p.provider = 'pos_cash'
          AND o.status <> 'canceled'
        GROUP BY 1`,
      this.prisma.refund.groupBy({
        by: ["pos_shift_id"],
        where: { store_id: storeId, pos_shift_id: { in: shiftIds }, method: "pos_cash" },
        _sum: { amount_minor: true },
      }),
      this.names(storeId),
    ]);
    const salesBy = new Map(sales.map((s) => [s.pos_shift_id, s]));
    const cashBy = new Map(cash.map((c) => [c.shift, n(c.amount)]));
    const refundBy = new Map(refunds.map((r) => [r.pos_shift_id, n(r._sum.amount_minor)]));
    const user = (id: string | null) => (id ? (names.users.get(id) ?? "Former staff") : null);
    return shifts.map((s) => ({
      id: s.id,
      register: { id: s.register.id, name: s.register.name, code: s.register.code },
      location: s.register.location,
      status: s.status,
      opened_at: s.opened_at.toISOString(),
      closed_at: s.closed_at?.toISOString() ?? null,
      opened_by: user(s.opened_by),
      closed_by: user(s.closed_by),
      sales_count: salesBy.get(s.id)?._count ?? 0,
      sales_minor: n(salesBy.get(s.id)?._sum.total_minor),
      cash_sales_minor: cashBy.get(s.id) ?? 0,
      cash_refunds_minor: refundBy.get(s.id) ?? 0,
      opening_float_minor: n(s.opening_float_minor),
      expected_cash_minor: s.expected_cash_minor === null ? null : n(s.expected_cash_minor),
      counted_cash_minor: s.counted_cash_minor === null ? null : n(s.counted_cash_minor),
      difference_minor: s.difference_minor === null ? null : n(s.difference_minor),
      note: s.note,
    }));
  }

  /**
   * What to reorder at a shop: tracked items at or below their low-stock alert there, or
   * sold out after selling in the last 30 days. Suggested: the last 30 days' sales there,
   * plus enough to get back above the alert level.
   */
  async reorder(storeId: string, locationId: string): Promise<PosReorderRow[]> {
    await this.location(storeId, locationId);
    const rows = await this.prisma.$queryRaw<
      {
        variant_id: string;
        product_id: string;
        product_title: string;
        variant_title: string;
        sku: string | null;
        barcode: string | null;
        available: number;
        threshold: number | null;
        sold: bigint | null;
      }[]
    >`
      WITH sold AS (
        SELECT m.variant_id, -SUM(m.quantity_delta) AS sold
        FROM stock_movements m
        WHERE m.store_id = ${storeId}::uuid AND m.location_id = ${locationId}::uuid
          AND m.movement_type = 'sale' AND m.created_at > now() - interval '30 days'
        GROUP BY 1
      )
      SELECT v.id AS variant_id, p.id AS product_id, p.title AS product_title,
             v.title AS variant_title, v.sku, v.barcode,
             (COALESCE(l.on_hand, 0) - COALESCE(l.reserved, 0))::int AS available,
             l.low_stock_threshold AS threshold, s.sold
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      LEFT JOIN inventory_levels l ON l.variant_id = v.id AND l.location_id = ${locationId}::uuid
      LEFT JOIN sold s ON s.variant_id = v.id
      WHERE v.store_id = ${storeId}::uuid AND v.inventory_tracking AND p.status <> 'archived'
        AND (
          (l.low_stock_threshold IS NOT NULL
             AND COALESCE(l.on_hand, 0) - COALESCE(l.reserved, 0) <= l.low_stock_threshold)
          OR (COALESCE(l.on_hand, 0) - COALESCE(l.reserved, 0) <= 0 AND COALESCE(s.sold, 0) > 0)
        )
      ORDER BY (COALESCE(l.on_hand, 0) - COALESCE(l.reserved, 0)) ASC, p.title, v.position
      LIMIT 1000`;
    return rows.map((r) => {
      const sold = n(r.sold);
      const floor = (r.threshold ?? 0) + 1;
      return {
        variant_id: r.variant_id,
        product_id: r.product_id,
        product_title: r.product_title,
        variant_title: r.variant_title,
        sku: r.sku,
        barcode: r.barcode,
        available: r.available,
        low_stock_threshold: r.threshold,
        sold_30d: sold,
        suggested: Math.max(sold + floor - r.available, 0),
      };
    });
  }

  /** Low and sold-out items per active shop (tracked items only). */
  async stockByLocation(storeId: string): Promise<PosLocationStock[]> {
    const rows = await this.prisma.$queryRaw<
      { id: string; name: string; low: bigint; out: bigint }[]
    >`
      SELECT loc.id, loc.name,
        COUNT(*) FILTER (WHERE l.low_stock_threshold IS NOT NULL
          AND l.on_hand - l.reserved > 0 AND l.on_hand - l.reserved <= l.low_stock_threshold) AS low,
        COUNT(*) FILTER (WHERE l.id IS NOT NULL AND l.on_hand - l.reserved <= 0) AS out
      FROM inventory_locations loc
      LEFT JOIN inventory_levels l ON l.location_id = loc.id
        AND EXISTS (SELECT 1 FROM product_variants v JOIN products p ON p.id = v.product_id
                    WHERE v.id = l.variant_id AND v.inventory_tracking AND p.status <> 'archived')
      WHERE loc.store_id = ${storeId}::uuid AND loc.status = 'active'
      GROUP BY loc.id, loc.name
      ORDER BY loc.is_default DESC, loc.name`;
    return rows.map((r) => ({
      location: { id: r.id, name: r.name },
      low: n(r.low),
      out: n(r.out),
    }));
  }

  // ───────────── Helpers ─────────────

  private saleWhere(
    storeId: string,
    q: PosReportQuery,
    r: { from: string; to: string; tz: string },
  ) {
    return Prisma.sql`o.store_id = ${storeId}::uuid AND o.source = 'pos' AND o.status <> 'canceled'
      AND (COALESCE(o.sold_at, o.placed_at) AT TIME ZONE ${r.tz})::date
          BETWEEN ${r.from}::date AND ${r.to}::date
      ${q.location_id ? Prisma.sql`AND o.location_id = ${q.location_id}::uuid` : Prisma.empty}
      ${q.register_id ? Prisma.sql`AND o.pos_register_id = ${q.register_id}::uuid` : Prisma.empty}
      ${q.staff_id ? Prisma.sql`AND o.staff_id = ${q.staff_id}::uuid` : Prisma.empty}`;
  }

  /** Money given back on in-store sales, or at a register, in the range. */
  private refundWhere(
    storeId: string,
    q: PosReportQuery,
    r: { from: string; to: string; tz: string },
  ) {
    return Prisma.sql`r.store_id = ${storeId}::uuid
      AND (o.source = 'pos' OR r.pos_register_id IS NOT NULL)
      AND (r.created_at AT TIME ZONE ${r.tz})::date BETWEEN ${r.from}::date AND ${r.to}::date
      ${
        q.location_id
          ? Prisma.sql`AND COALESCE(r.location_id, o.location_id) = ${q.location_id}::uuid`
          : Prisma.empty
      }
      ${
        q.register_id
          ? Prisma.sql`AND COALESCE(r.pos_register_id, o.pos_register_id) = ${q.register_id}::uuid`
          : Prisma.empty
      }
      ${q.staff_id ? Prisma.sql`AND r.created_by = ${q.staff_id}::uuid` : Prisma.empty}`;
  }

  private async summary(saleWhere: Prisma.Sql, refundWhere: Prisma.Sql) {
    const [[s], [r]] = await Promise.all([
      this.prisma.$queryRaw<
        { orders: bigint; sales: bigint; discount: bigint; tax: bigint; items: bigint }[]
      >`
        SELECT COUNT(*) AS orders, COALESCE(SUM(o.total_minor), 0) AS sales,
               COALESCE(SUM(o.discount_minor), 0) AS discount, COALESCE(SUM(o.tax_minor), 0) AS tax,
               COALESCE(SUM((SELECT SUM(quantity) FROM order_items WHERE order_id = o.id)), 0) AS items
        FROM orders o WHERE ${saleWhere}`,
      this.prisma.$queryRaw<{ amount: bigint }[]>`
        SELECT COALESCE(SUM(r.amount_minor), 0) AS amount
        FROM refunds r JOIN orders o ON o.id = r.order_id WHERE ${refundWhere}`,
    ]);
    const orders = n(s?.orders);
    const sales = n(s?.sales);
    const refunds = n(r?.amount);
    return {
      orders,
      items: n(s?.items),
      sales_minor: sales,
      discount_minor: n(s?.discount),
      tax_minor: n(s?.tax),
      refunds_minor: refunds,
      net_minor: sales - refunds,
      average_sale_minor: orders ? Math.round(sales / orders) : 0,
    };
  }

  private report(
    store: { timezone: string; currency: string },
    q: PosReportQuery,
    summary: PosSalesReport["summary"],
    rows: PosSalesRow[],
  ): PosSalesReport {
    return {
      from: q.from,
      to: q.to,
      timezone: store.timezone,
      currency: store.currency,
      group: q.group,
      split: q.split ?? null,
      summary,
      rows,
    };
  }

  private async store(storeId: string) {
    return this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { timezone: true, currency: true },
    });
  }

  private async location(storeId: string, id: string) {
    const loc = await this.prisma.inventoryLocation.findFirst({
      where: storeScoped(storeId, { id }),
      select: { id: true },
    });
    if (!loc)
      throw new AppException("LOCATION_NOT_FOUND", "Location not found.", HttpStatus.NOT_FOUND);
  }

  /** Names for shops, registers and staff (including archived and former ones). */
  private async names(storeId: string) {
    const [locations, registers, users] = await Promise.all([
      this.prisma.inventoryLocation.findMany({
        where: { store_id: storeId },
        select: { id: true, name: true },
      }),
      this.prisma.posRegister.findMany({
        where: { store_id: storeId },
        select: { id: true, name: true, location: { select: { name: true } } },
      }),
      this.prisma.$queryRaw<{ id: string; name: string }[]>`
        SELECT DISTINCT u.id::text, u.name FROM users u
        WHERE u.id IN (
          SELECT staff_id FROM orders WHERE store_id = ${storeId}::uuid AND staff_id IS NOT NULL
          UNION SELECT created_by FROM refunds WHERE store_id = ${storeId}::uuid AND created_by IS NOT NULL
          UNION SELECT opened_by FROM pos_shifts WHERE store_id = ${storeId}::uuid AND opened_by IS NOT NULL
          UNION SELECT closed_by FROM pos_shifts WHERE store_id = ${storeId}::uuid AND closed_by IS NOT NULL
          UNION SELECT user_id FROM pos_staff WHERE store_id = ${storeId}::uuid
        )`,
    ]);
    return {
      locations: new Map(locations.map((l) => [l.id, l.name])),
      registers: new Map(registers.map((r) => [r.id, `${r.name} (${r.location.name})`])),
      users: new Map(users.map((u) => [u.id, u.name])),
    };
  }
}

/** Every calendar day from `from` to `to` ("YYYY-MM-DD"), both included. */
export function daysBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const end = Date.parse(`${to}T00:00:00Z`);
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= end; t += 86_400_000)
    out.push(new Date(t).toISOString().slice(0, 10));
  return out;
}
