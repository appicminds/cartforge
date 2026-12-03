import { Injectable, Logger } from "@nestjs/common";
import { Prisma, type PosShift } from "@cartforge/database";
import { computeTotals } from "@cartforge/checkout-engine";
import {
  PERMISSIONS,
  type PosFlagKind,
  type PosSyncEventResult,
  type PosSyncResult,
} from "@cartforge/types";
import type {
  PosReceiptSendInput,
  PosAuditInput,
  PosReturnInput,
  PosCashMovementInput,
  PosSaleInput,
  PosShiftClose,
  PosShiftOpen,
  PosStockCountInput,
  PosSyncEvent,
} from "@cartforge/validation";
import { OutboxService } from "../common/outbox.service";
import { DiscountsService } from "../commerce/discounts/discounts.service";
import { OrderActionsService } from "../commerce/order-actions.service";
import { OrderMailer } from "../commerce/order-mailer";
import { sha256 } from "../auth/tokens";
import { SmsService } from "../notify/sms.service";
import { DomainsService } from "../platform/domains.service";
import { formatMoney } from "../common/money";
import { InventoryService } from "../inventory/inventory.service";
import { PrismaService } from "../prisma/prisma.service";
import type { PosDeviceContext } from "./device.guard";
import { PosCustomersService } from "./pos-customers.service";
import { PosDeviceService } from "./pos-device.service";

type Tx = Prisma.TransactionClient;

const TX_OPTIONS = { maxWait: 10_000, timeout: 30_000 } as const;

const TENDER_LABEL = { cash: "Cash", card: "Card", wallet: "Wallet / Raast" } as const;

/** Device clocks drift; a sale is never recorded as happening in the future. */
const notAfterNow = (iso: string) => new Date(Math.min(Date.parse(iso), Date.now()));

/**
 * Receives what registers did, possibly hours later (docs/POS.md §4). Each event is
 * stored at most once (by the id the register gave it) and in its own transaction, so
 * one bad event never holds up the rest. A sale the customer already walked out with
 * is always recorded; anything odd about it becomes a sync flag for a manager.
 */
@Injectable()
export class PosSyncService {
  private readonly logger = new Logger(PosSyncService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly inventory: InventoryService,
    private readonly devices: PosDeviceService,
    private readonly outbox: OutboxService,
    private readonly customers: PosCustomersService,
    private readonly orders: OrderActionsService,
    private readonly discounts: DiscountsService,
    private readonly mailer: OrderMailer,
    private readonly sms: SmsService,
    private readonly domains: DomainsService,
  ) {}

  async sync(ctx: PosDeviceContext, events: PosSyncEvent[]): Promise<PosSyncResult> {
    const results: PosSyncEventResult[] = [];
    for (const event of events) {
      try {
        results.push(await this.apply(ctx, event));
      } catch (err) {
        if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
          // Two copies of the same event raced; the other one stored it.
          results.push({ client_id: event.data.client_id, type: event.type, status: "duplicate" });
          continue;
        }
        this.logger.error({ err, type: event.type, client_id: event.data.client_id }, "pos sync");
        throw err;
      }
    }
    return { results };
  }

  private apply(ctx: PosDeviceContext, event: PosSyncEvent): Promise<PosSyncEventResult> {
    switch (event.type) {
      case "shift_open":
        return this.openShift(ctx, event.data);
      case "sale":
        return this.sale(ctx, event.data);
      case "cash_movement":
        return this.cashMovement(ctx, event.data);
      case "shift_close":
        return this.closeShift(ctx, event.data);
      case "return":
        return this.returnSale(ctx, event.data);
      case "audit":
        return this.audit(ctx, event.data);
      case "receipt_send":
        return this.sendReceipt(ctx, event.data);
      case "stock_count":
        return this.stockCount(ctx, event.data);
    }
  }

  // ───────────── Shifts ─────────────

  private async openShift(ctx: PosDeviceContext, s: PosShiftOpen): Promise<PosSyncEventResult> {
    const result = { client_id: s.client_id, type: "shift_open" as const };
    const existing = await this.prisma.posShift.findUnique({
      where: { store_id_client_id: { store_id: ctx.store_id, client_id: s.client_id } },
    });
    if (existing) return { ...result, status: "duplicate" };
    await this.prisma.posShift.create({
      data: {
        store_id: ctx.store_id,
        register_id: ctx.register_id,
        client_id: s.client_id,
        opened_by: await this.member(ctx.store_id, s.staff_id),
        opened_at: notAfterNow(s.opened_at),
        opening_float_minor: BigInt(s.opening_float_minor),
      },
    });
    return { ...result, status: "ok" };
  }

  /** The shift a sale or cash movement belongs to; created if its "open" never arrived. */
  private async shiftFor(
    tx: Tx,
    ctx: PosDeviceContext,
    clientId: string,
    at: string,
  ): Promise<PosShift> {
    const found = await tx.posShift.findUnique({
      where: { store_id_client_id: { store_id: ctx.store_id, client_id: clientId } },
    });
    if (found) return found;
    return tx.posShift.create({
      data: {
        store_id: ctx.store_id,
        register_id: ctx.register_id,
        client_id: clientId,
        opened_at: notAfterNow(at),
        note: "Opened automatically: the register's shift start didn't arrive first.",
      },
    });
  }

  private async cashMovement(
    ctx: PosDeviceContext,
    m: PosCashMovementInput,
  ): Promise<PosSyncEventResult> {
    const result = { client_id: m.client_id, type: "cash_movement" as const };
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.posCashMovement.findUnique({
        where: { store_id_client_id: { store_id: ctx.store_id, client_id: m.client_id } },
      });
      if (existing) return { ...result, status: "duplicate" as const };
      const shift = await this.shiftFor(tx, ctx, m.shift_client_id, m.occurred_at);
      await tx.posCashMovement.create({
        data: {
          store_id: ctx.store_id,
          shift_id: shift.id,
          client_id: m.client_id,
          kind: m.kind,
          amount_minor: BigInt(m.amount_minor),
          reason: m.reason,
          staff_id: await this.member(ctx.store_id, m.staff_id, tx),
          occurred_at: notAfterNow(m.occurred_at),
        },
      });
      return { ...result, status: "ok" as const };
    }, TX_OPTIONS);
  }

  private async closeShift(ctx: PosDeviceContext, c: PosShiftClose): Promise<PosSyncEventResult> {
    const result = { client_id: c.client_id, type: "shift_close" as const };
    return this.prisma.$transaction(async (tx) => {
      const shift = await this.shiftFor(tx, ctx, c.client_id, c.closed_at);
      if (shift.status === "closed") return { ...result, status: "duplicate" as const };
      const expected = await this.expectedCash(tx, shift);
      await tx.posShift.update({
        where: { id: shift.id },
        data: {
          status: "closed",
          closed_by: await this.member(ctx.store_id, c.staff_id, tx),
          closed_at: notAfterNow(c.closed_at),
          expected_cash_minor: expected,
          counted_cash_minor: BigInt(c.counted_cash_minor),
          difference_minor: BigInt(c.counted_cash_minor) - expected,
          note: c.note ?? shift.note,
        },
      });
      return { ...result, status: "ok" as const };
    }, TX_OPTIONS);
  }

  /** Opening float + cash kept from sales − cash refunds + cash in − cash out. */
  async expectedCash(tx: Tx, shift: PosShift): Promise<bigint> {
    const [sales] = await tx.$queryRaw<{ n: bigint | null }[]>`
      SELECT SUM(p.amount_minor)::bigint AS n FROM payments p
      JOIN orders o ON o.id = p.order_id
      WHERE o.pos_shift_id = ${shift.id}::uuid AND p.provider = 'pos_cash'`;
    const refunds = await tx.refund.aggregate({
      where: { pos_shift_id: shift.id, method: "pos_cash" },
      _sum: { amount_minor: true },
    });
    const moves = await tx.posCashMovement.groupBy({
      by: ["kind"],
      where: { shift_id: shift.id },
      _sum: { amount_minor: true },
    });
    const sum = (k: "cash_in" | "cash_out") =>
      moves.find((m) => m.kind === k)?._sum.amount_minor ?? 0n;
    return (
      shift.opening_float_minor +
      (sales?.n ?? 0n) -
      (refunds._sum.amount_minor ?? 0n) +
      sum("cash_in") -
      sum("cash_out")
    );
  }

  // ───────────── Sales ─────────────

  private async sale(ctx: PosDeviceContext, s: PosSaleInput): Promise<PosSyncEventResult> {
    const result = { client_id: s.client_id, type: "sale" as const };
    const done = await this.prisma.order.findUnique({
      where: { store_id_client_id: { store_id: ctx.store_id, client_id: s.client_id } },
      select: { number: true },
    });
    if (done) return { ...result, status: "duplicate", order_number: done.number };

    const bootstrap = await this.devices.bootstrap(ctx);
    const order = await this.prisma.$transaction(async (tx) => {
      const shift = await this.shiftFor(tx, ctx, s.shift_client_id, s.sold_at);
      const staffId = await this.member(ctx.store_id, s.staff_id, tx);
      const customer = s.customer_new
        ? await this.customers.findOrCreate(tx, ctx.store_id, s.customer_new)
        : s.customer_id
          ? await tx.customer.findFirst({ where: { id: s.customer_id, store_id: ctx.store_id } })
          : null;
      const register = await tx.posRegister.findUniqueOrThrow({ where: { id: ctx.register_id } });
      const variants = await tx.productVariant.findMany({
        where: { store_id: ctx.store_id, id: { in: s.lines.map((l) => l.variant_id) } },
        include: {
          product: { select: { id: true, title: true, product_type: true } },
          option_values: { include: { option_value: { include: { option: true } } } },
        },
      });
      const byId = new Map(variants.map((v) => [v.id, v]));
      const flags: { kind: PosFlagKind; details: Record<string, unknown> }[] = [];

      // What the register charged is what the customer paid; the server's own sum, at
      // the prices the register used, only checks the arithmetic and tax settings.
      const check = computeTotals({
        lines: s.lines.map((l, i) => ({
          key: String(i),
          unit_price_minor: l.unit_price_minor,
          quantity: l.quantity,
          requires_shipping: false,
        })),
        line_discounts: s.lines.map((l) => l.discount_minor),
        discount_minor: s.cart_discount_minor,
        shipping_minor: 0,
        tax: {
          rate_bps: bootstrap.tax.rate_bps,
          prices_include_tax: bootstrap.tax.prices_include_tax,
          tax_shipping: false,
        },
      });
      if (check.total_minor !== s.total_minor || check.tax_minor !== s.tax_minor) {
        flags.push({
          kind: "total_mismatch",
          details: {
            register: { total_minor: s.total_minor, tax_minor: s.tax_minor },
            server: { total_minor: check.total_minor, tax_minor: check.tax_minor },
          },
        });
      }
      s.lines.forEach((l) => {
        const v = byId.get(l.variant_id);
        if (!v) flags.push({ kind: "unknown_item", details: { title: l.product_title } });
        else if (v.price_minor !== null && Number(v.price_minor) !== l.unit_price_minor)
          flags.push({
            kind: "price_changed",
            details: {
              title: l.product_title,
              charged_minor: l.unit_price_minor,
              current_minor: Number(v.price_minor),
            },
          });
      });

      const number = await this.nextOrderNumber(tx, ctx.store_id);
      const soldAt = notAfterNow(s.sold_at);
      // Store discounts the register applied (named, counted) plus any manual discount.
      const known = s.applied_discounts.length
        ? await tx.discount.findMany({
            where: { store_id: ctx.store_id, id: { in: s.applied_discounts.map((a) => a.id) } },
            select: { id: true, title: true, code: true, kind: true },
          })
        : [];
      const applied = s.applied_discounts.flatMap((a) => {
        const d = known.find((k) => k.id === a.id);
        return d
          ? [{ id: d.id, title: d.title, code: d.code, kind: d.kind, amount_minor: a.amount_minor }]
          : [];
      });
      const manualMinor = s.discount_minor - applied.reduce((n, a) => n + a.amount_minor, 0);
      const manual = [
        ...applied,
        ...(manualMinor > 0
          ? [
              {
                id: "manual",
                title: "Discount at the register",
                code: null,
                kind: "manual",
                amount_minor: manualMinor,
              },
            ]
          : []),
      ];
      const order = await tx.order.create({
        data: {
          store_id: ctx.store_id,
          number,
          currency: bootstrap.store.currency,
          status: "completed",
          payment_status: "paid",
          fulfillment_status: "fulfilled",
          payment_method: s.tenders.length > 1 ? "pos_split" : `pos_${s.tenders[0]!.kind}`,
          payment_method_label:
            s.tenders.length > 1 ? "Split payment" : TENDER_LABEL[s.tenders[0]!.kind],
          subtotal_minor: BigInt(s.subtotal_minor),
          discount_minor: BigInt(s.discount_minor),
          shipping_minor: 0n,
          tax_minor: BigInt(s.tax_minor),
          total_minor: BigInt(s.total_minor),
          prices_include_tax: bootstrap.tax.prices_include_tax,
          tax_rate_bps: bootstrap.tax.rate_bps,
          tax_label: bootstrap.tax.label,
          fx_rate: new Prisma.Decimal(1),
          store_currency: bootstrap.store.currency,
          store_total_minor: BigInt(s.total_minor),
          discounts: manual as unknown as Prisma.InputJsonValue,
          source: "pos",
          customer_id: customer?.id ?? null,
          email: customer?.email ?? null,
          phone: customer?.phone ?? null,
          placed_at: soldAt,
          sold_at: new Date(s.sold_at),
          location_id: ctx.location_id,
          pos_register_id: ctx.register_id,
          pos_shift_id: shift.id,
          staff_id: staffId,
          client_id: s.client_id,
          receipt_number: s.receipt_number,
          access_key_hash: s.receipt_key ? sha256(s.receipt_key) : null,
        },
      });

      const lineTotals = check.lines;
      const items = [];
      for (const [i, l] of s.lines.entries()) {
        const v = byId.get(l.variant_id);
        items.push(
          await tx.orderItem.create({
            data: {
              store_id: ctx.store_id,
              order_id: order.id,
              product_id: v?.product.id ?? null,
              variant_id: v?.id ?? null,
              product_title: l.product_title,
              variant_title: l.variant_title,
              sku: l.sku ?? null,
              option_values: v
                ? [...v.option_values]
                    .sort((a, b) => a.option_value.option.position - b.option_value.option.position)
                    .map((ov) => ({
                      option: ov.option_value.option.name,
                      value: ov.option_value.value,
                    }))
                : [],
              properties: [],
              quantity: l.quantity,
              unit_price_minor: BigInt(l.unit_price_minor),
              tax_minor: BigInt(lineTotals[i]!.tax_minor),
              discount_minor: BigInt(lineTotals[i]!.discount_minor),
              currency: bootstrap.store.currency,
            },
          }),
        );
      }

      const overLimit = await this.discounts.redeemForPos(
        tx,
        order.id,
        customer?.email ?? null,
        applied.map((a) => ({ id: a.id, amount_minor: a.amount_minor })),
      );
      for (const id of overLimit)
        flags.push({
          kind: "discount_over_limit",
          details: {
            title: applied.find((a) => a.id === id)?.title,
            code: applied.find((a) => a.id === id)?.code,
          },
        });

      // Handed over at the counter.
      await tx.fulfillment.create({
        data: {
          store_id: ctx.store_id,
          order_id: order.id,
          shipped_at: soldAt,
          delivered_at: soldAt,
          created_by: staffId,
          items: { create: items.map((it) => ({ order_item_id: it.id, quantity: it.quantity })) },
        },
      });

      // Stock leaves the shop's location, even below zero (the goods are already gone).
      for (const l of s.lines) {
        const v = byId.get(l.variant_id);
        if (!v || !v.inventory_tracking) continue;
        const moved = await this.inventory.applyInTx(tx, {
          store_id: ctx.store_id,
          variant_id: v.id,
          location_id: ctx.location_id,
          mode: "delta",
          quantity: -l.quantity,
          type: "sale",
          reason: `Order ${number} (receipt ${s.receipt_number})`,
          reference: { type: "order", id: order.id },
          actor_id: staffId,
        });
        if (moved.after < 0)
          flags.push({
            kind: "negative_stock",
            details: { title: l.product_title, on_hand_after: moved.after },
          });
      }

      for (const t of s.tenders) {
        // Paid by the register's QR (POS-4): the wallet must have confirmed it to the server.
        const intent = t.pay_intent_id
          ? await tx.posPayIntent.findFirst({
              where: { id: t.pay_intent_id, store_id: ctx.store_id },
            })
          : null;
        if (t.pay_intent_id) {
          const problem = !intent
            ? "no such payment"
            : intent.status !== "paid"
              ? `the payment is ${intent.status}`
              : Number(intent.amount_minor) !== t.amount_minor
                ? `the wallet was paid ${Number(intent.amount_minor)}`
                : intent.order_id && intent.order_id !== order.id
                  ? "the payment was already used by another sale"
                  : null;
          if (problem)
            flags.push({
              kind: "pay_unverified",
              details: {
                provider: intent?.provider ?? "wallet",
                amount_minor: t.amount_minor,
                pay_intent_id: t.pay_intent_id,
                problem,
              },
            });
          else
            await tx.posPayIntent.update({
              where: { id: intent!.id },
              data: { order_id: order.id },
            });
        }
        const verified = intent?.status === "paid" ? intent : null;
        await tx.payment.create({
          data: {
            store_id: ctx.store_id,
            order_id: order.id,
            provider: `pos_${t.kind}`,
            status: "paid",
            amount_minor: BigInt(t.amount_minor),
            change_minor: BigInt(
              t.tendered_minor !== undefined ? t.tendered_minor - t.amount_minor : 0,
            ),
            currency: bootstrap.store.currency,
            provider_reference: t.reference ?? verified?.charge_id ?? null,
            provider_charge_id: verified?.charge_id ?? null,
            mode: verified?.mode ?? null,
            paid_at: soldAt,
          },
        });
      }

      const staffName = bootstrap.staff.find((x) => x.id === s.staff_id)?.name;
      const count = s.lines.reduce((n, l) => n + l.quantity, 0);
      await tx.orderEvent.createMany({
        data: [
          {
            store_id: ctx.store_id,
            order_id: order.id,
            type: "order.placed",
            message: `Sold at ${register.name}${staffName ? ` by ${staffName}` : ""} (receipt ${s.receipt_number}, ${count} ${count === 1 ? "item" : "items"}).`,
            actor_id: staffId,
          },
          {
            store_id: ctx.store_id,
            order_id: order.id,
            type: "payment.paid",
            message: `Paid at the register: ${s.tenders.map((t) => TENDER_LABEL[t.kind]).join(" + ")}.`,
            actor_id: staffId,
          },
          ...(s.note
            ? [
                {
                  store_id: ctx.store_id,
                  order_id: order.id,
                  type: "note",
                  message: s.note,
                  actor_id: staffId,
                },
              ]
            : []),
        ],
      });
      if (flags.length) {
        await tx.posSyncFlag.createMany({
          data: flags.map((f) => ({
            store_id: ctx.store_id,
            order_id: order.id,
            shift_id: shift.id,
            kind: f.kind,
            details: f.details as Prisma.InputJsonValue,
          })),
        });
      }
      await this.outbox.emit(tx, {
        store_id: ctx.store_id,
        event_type: "order.created",
        resource_type: "order",
        resource_id: order.id,
      });
      return order;
    }, TX_OPTIONS);
    return { ...result, status: "ok", order_number: order.number };
  }

  // ───────────── Voids and approvals (POS-2) ─────────────

  /** Kept in the store's audit log; the register's id for it makes it stored once. */
  private async audit(ctx: PosDeviceContext, a: PosAuditInput): Promise<PosSyncEventResult> {
    const result = { client_id: a.client_id, type: "audit" as const };
    const requestId = `pos:${a.client_id}`;
    const seen = await this.prisma.auditLog.count({
      where: { store_id: ctx.store_id, request_id: requestId },
    });
    if (seen) return { ...result, status: "duplicate" };
    await this.prisma.auditLog.create({
      data: {
        store_id: ctx.store_id,
        actor_user_id: await this.member(ctx.store_id, a.staff_id),
        action: `pos.${a.action}`,
        resource_type: "pos_register",
        resource_id: ctx.register_id,
        request_id: requestId,
        created_at: notAfterNow(a.occurred_at),
        metadata: {
          device_id: ctx.device_id,
          approved_by: a.approved_by ? await this.member(ctx.store_id, a.approved_by) : null,
          reason: a.reason ?? null,
          amount_minor: a.amount_minor ?? null,
          receipt_number: a.receipt_number ?? null,
          items: a.items ?? null,
        },
      },
    });
    return { ...result, status: "ok" };
  }

  // ───────────── Receipts by email and text (POS-2) ─────────────

  /**
   * Sends a sale's receipt once the sale is on the server (a request made offline waits in
   * the register's outbox). Sent at most once per request; not set up = nothing sent.
   */
  private async sendReceipt(
    ctx: PosDeviceContext,
    r: PosReceiptSendInput,
  ): Promise<PosSyncEventResult> {
    const result = { client_id: r.client_id, type: "receipt_send" as const };
    const requestId = `pos-receipt:${r.client_id}`;
    if (
      await this.prisma.auditLog.count({ where: { store_id: ctx.store_id, request_id: requestId } })
    )
      return { ...result, status: "duplicate" };
    const o = await this.prisma.order.findFirst({
      where: { store_id: ctx.store_id, client_id: r.order_client_id },
      select: { id: true, total_minor: true, currency: true, receipt_number: true, number: true },
    });
    if (!o) return { ...result, status: "rejected", error: "The sale isn't on the server yet." };
    // The receipt link needs the key, which only the register knows: it's in the request.
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: ctx.store_id },
      select: { name: true, locale: true },
    });
    // Only this store's own receipt address for this sale goes into the message.
    const template = await this.domains.storefrontLink(ctx.store_id, "/receipt/__ID__?key=__KEY__");
    const prefix = template?.replace("__ID__", r.order_client_id).split("__KEY__")[0];
    const link = prefix && r.link?.startsWith(prefix) ? r.link : null;
    let sent = true;
    if (r.channel === "email") {
      await this.mailer.posReceipt(ctx.store_id, o.id, r.to, link);
    } else {
      const money = formatMoney(o.total_minor, o.currency, store.locale);
      const body = `${store.name}: thank you! Receipt ${o.receipt_number ?? o.number}, total ${money}.${link ? ` ${link}` : ""}`;
      sent = await this.sms.send(ctx.store_id, r.to, body);
      await this.prisma.orderEvent.create({
        data: {
          store_id: ctx.store_id,
          order_id: o.id,
          type: "sms",
          message: sent ? `Receipt texted to ${r.to}` : "Receipt text not sent (SMS isn't set up)",
          data: { to: r.to, sent },
        },
      });
    }
    await this.prisma.auditLog.create({
      data: {
        store_id: ctx.store_id,
        action: `pos.receipt_${r.channel}`,
        resource_type: "order",
        resource_id: o.id,
        request_id: requestId,
        metadata: { channel: r.channel, sent },
      },
    });
    return { ...result, status: "ok" };
  }

  // ───────────── Returns (POS-2) ─────────────

  /**
   * Goods back at the till and money handed back. Recorded like an admin refund (so the
   * order's status and totals follow), restocked at this shop, and paid from this shift's
   * drawer when in cash. Never rejected for being too large: what's left is refunded and
   * the rest is flagged, because the customer already has their money.
   */
  private async returnSale(ctx: PosDeviceContext, r: PosReturnInput): Promise<PosSyncEventResult> {
    const result = { client_id: r.client_id, type: "return" as const };
    const done = await this.prisma.refund.findUnique({
      where: { store_id_client_id: { store_id: ctx.store_id, client_id: r.client_id } },
      select: { id: true },
    });
    if (done) return { ...result, status: "duplicate" };
    const order = await this.prisma.order.findFirst({
      where: {
        store_id: ctx.store_id,
        ...(r.order_client_id ? { client_id: r.order_client_id } : { id: r.order_id }),
      },
      select: { id: true },
    });
    // The sale may not have synced yet (it's earlier in the same outbox, or on its way).
    if (!order)
      return { ...result, status: "rejected", error: "The original sale isn't on the server yet." };

    await this.prisma.$transaction(async (tx) => {
      // One refund at a time per order.
      await tx.$queryRaw`SELECT id FROM orders WHERE id = ${order.id}::uuid FOR UPDATE`;
      const o = await tx.order.findUniqueOrThrow({
        where: { id: order.id },
        include: {
          items: { orderBy: { created_at: "asc" } },
          refunds: { include: { items: true } },
        },
      });
      const shift = await this.shiftFor(tx, ctx, r.shift_client_id, r.returned_at);
      const staffId = await this.member(ctx.store_id, r.staff_id, tx);
      const register = await tx.posRegister.findUniqueOrThrow({ where: { id: ctx.register_id } });
      const returned = new Map<string, number>();
      for (const ref of o.refunds)
        for (const x of ref.items)
          returned.set(x.order_item_id, (returned.get(x.order_item_id) ?? 0) + x.quantity);

      // Match returned products to the order's lines, using up what's left on each.
      const flags: { kind: PosFlagKind; details: Record<string, unknown> }[] = [];
      const take: { order_item_id: string; quantity: number; restock: boolean }[] = [];
      for (const line of r.lines) {
        let want = line.quantity;
        for (const item of o.items) {
          if (want === 0) break;
          const same = line.variant_id
            ? item.variant_id === line.variant_id
            : item.product_title === line.product_title;
          if (!same) continue;
          const left = item.quantity - (returned.get(item.id) ?? 0);
          const n = Math.min(left, want);
          if (n <= 0) continue;
          take.push({ order_item_id: item.id, quantity: n, restock: line.restock });
          returned.set(item.id, (returned.get(item.id) ?? 0) + n);
          want -= n;
        }
        if (want > 0)
          flags.push({
            kind: "return_over_limit",
            details: { title: line.product_title, not_on_sale: want },
          });
      }
      const refundable = Number(o.total_minor - o.refunded_minor);
      const amount = Math.min(r.refund.amount_minor, refundable);
      if (amount < r.refund.amount_minor)
        flags.push({
          kind: "return_over_limit",
          details: { refunded_minor: r.refund.amount_minor, left_minor: refundable },
        });

      const refund = await tx.refund.create({
        data: {
          store_id: ctx.store_id,
          order_id: o.id,
          amount_minor: BigInt(amount),
          currency: o.currency,
          reason: r.reason ?? null,
          method: `pos_${r.refund.kind}`,
          provider_reference: r.refund.reference ?? null,
          created_by: staffId,
          client_id: r.client_id,
          location_id: ctx.location_id,
          pos_register_id: ctx.register_id,
          pos_shift_id: shift.id,
          items: {
            create: take.map((t) => ({
              order_item_id: t.order_item_id,
              quantity: t.quantity,
              restocked: t.restock,
            })),
          },
        },
      });
      for (const t of take) {
        if (!t.restock) continue;
        const item = o.items.find((i) => i.id === t.order_item_id)!;
        if (!item.variant_id) continue;
        const v = await tx.productVariant.findFirst({
          where: {
            id: item.variant_id,
            store_id: ctx.store_id,
            deleted_at: null,
            inventory_tracking: true,
          },
          select: { id: true },
        });
        if (!v) continue;
        await this.inventory.applyInTx(tx, {
          store_id: ctx.store_id,
          variant_id: v.id,
          location_id: ctx.location_id,
          mode: "delta",
          quantity: t.quantity,
          type: "returned",
          reason: `Return ${r.receipt_number}: order ${o.number}`,
          reference: { type: "order", id: o.id },
          actor_id: staffId,
        });
      }
      if (amount > 0)
        await tx.order.update({
          where: { id: o.id },
          data: { refunded_minor: o.refunded_minor + BigInt(amount) },
        });
      await this.orders.settle(tx, o.id);
      const staffName = (await this.devices.bootstrap(ctx)).staff.find(
        (x) => x.id === r.staff_id,
      )?.name;
      const count = take.reduce((n, t) => n + t.quantity, 0);
      await tx.orderEvent.create({
        data: {
          store_id: ctx.store_id,
          order_id: o.id,
          type: "refunded",
          message:
            `Returned at ${register.name}${staffName ? ` by ${staffName}` : ""}: ${count} ${count === 1 ? "item" : "items"}, ${TENDER_LABEL[r.refund.kind].toLowerCase()} refund (receipt ${r.receipt_number})${r.reason ? ` — ${r.reason}` : ""}.`.slice(
              0,
              500,
            ),
          data: { refund_id: refund.id, amount_minor: amount, method: `pos_${r.refund.kind}` },
          actor_id: staffId,
        },
      });
      if (flags.length)
        await tx.posSyncFlag.createMany({
          data: flags.map((f) => ({
            store_id: ctx.store_id,
            order_id: o.id,
            shift_id: shift.id,
            kind: f.kind,
            details: f.details as Prisma.InputJsonValue,
          })),
        });
    }, TX_OPTIONS);
    return { ...result, status: "ok" };
  }

  // ───────────── Helpers ─────────────

  /** The staff member's user id if they are (or were) on the store's team, else null. */
  // ───────────── Stock counts (POS-3) ─────────────

  /**
   * Sets the shop's stock to what was counted. Anything that moved there after the count
   * (sales synced later, transfers) is kept on top, so a count made offline stays right.
   */
  private async stockCount(
    ctx: PosDeviceContext,
    c: PosStockCountInput,
  ): Promise<PosSyncEventResult> {
    const result = { client_id: c.client_id, type: "stock_count" as const };
    const done = await this.prisma.posStockCount.findUnique({
      where: { store_id_client_id: { store_id: ctx.store_id, client_id: c.client_id } },
      select: { id: true },
    });
    if (done) return { ...result, status: "duplicate" };
    const member = await this.prisma.storeMembership.findUnique({
      where: { store_id_user_id: { store_id: ctx.store_id, user_id: c.staff_id } },
      select: { status: true, role: { select: { permissions: true } } },
    });
    if (
      member?.status !== "active" ||
      !member.role.permissions.includes(PERMISSIONS.INVENTORY_ADJUST)
    )
      return { ...result, status: "rejected", error: "This person may not change stock." };
    const variants = await this.prisma.productVariant.findMany({
      where: { store_id: ctx.store_id, id: { in: c.lines.map((l) => l.variant_id) } },
      select: { id: true, inventory_tracking: true },
    });
    const tracked = new Set(variants.filter((v) => v.inventory_tracking).map((v) => v.id));
    const countedAt = notAfterNow(c.counted_at);
    const register = await this.prisma.posRegister.findUniqueOrThrow({
      where: { id: ctx.register_id },
      select: { name: true },
    });
    await this.prisma.$transaction(async (tx) => {
      const count = await tx.posStockCount.create({
        data: {
          store_id: ctx.store_id,
          client_id: c.client_id,
          register_id: ctx.register_id,
          location_id: ctx.location_id,
          staff_id: c.staff_id,
          counted_at: countedAt,
          note: c.note ?? null,
        },
      });
      const lines: { variant_id: string; counted: number; before: number; delta: number }[] = [];
      for (const line of c.lines) {
        if (!tracked.has(line.variant_id)) continue;
        const level = await this.inventory.lockLevel(
          tx,
          ctx.store_id,
          line.variant_id,
          ctx.location_id,
        );
        const [moved] = await tx.$queryRaw<{ delta: bigint | null }[]>`
          SELECT SUM(quantity_delta) AS delta FROM stock_movements
          WHERE variant_id = ${line.variant_id}::uuid AND location_id = ${ctx.location_id}::uuid
            AND created_at > ${countedAt}`;
        const since = Number(moved?.delta ?? 0);
        const before = level.on_hand - since;
        const delta = line.counted - before;
        lines.push({ variant_id: line.variant_id, counted: line.counted, before, delta });
        if (delta === 0) continue;
        await this.inventory.applyInTx(tx, {
          store_id: ctx.store_id,
          variant_id: line.variant_id,
          location_id: ctx.location_id,
          mode: "delta",
          quantity: delta,
          type: "correction",
          reason: `Stock count on ${register.name}${c.note ? `: ${c.note}` : ""}`,
          reference: { type: "pos_stock_count", id: count.id },
          actor_id: c.staff_id,
        });
      }
      await tx.posStockCount.update({ where: { id: count.id }, data: { lines } });
    });
    return { ...result, status: "ok" };
  }

  private async member(
    storeId: string,
    userId: string,
    client: Pick<Tx, "storeMembership"> = this.prisma,
  ): Promise<string | null> {
    const m = await client.storeMembership.findUnique({
      where: { store_id_user_id: { store_id: storeId, user_id: userId } },
      select: { user_id: true },
    });
    return m?.user_id ?? null;
  }

  private async nextOrderNumber(tx: Tx, storeId: string): Promise<string> {
    const rows = await tx.$queryRaw<{ value: number }[]>`
      INSERT INTO store_sequences (store_id, name, value) VALUES (${storeId}::uuid, 'order', 1001)
      ON CONFLICT (store_id, name) DO UPDATE SET value = store_sequences.value + 1
      RETURNING value`;
    return String(rows[0]!.value);
  }
}
