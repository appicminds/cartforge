import { readOrderProperties } from "./cart.service";
import { HttpStatus, Injectable } from "@nestjs/common";
import type { Prisma } from "@cartforge/database";
import {
  type AppliedDiscount,
  COMMERCE_ERROR_CODES,
  type CommerceAddress,
  type ListResponse,
  type OrderConfirmation,
  type OrderDetail,
  type OrderListItem,
  PAYMENT_PROOF_MAX,
} from "@cartforge/types";
import type { OrderListQuery } from "@cartforge/validation";
import { safeEqual, sha256 } from "../auth/tokens";
import { AppException } from "../common/app-exception";
import { PrismaService } from "../prisma/prisma.service";
import { acceptsPaymentProof } from "./payments/payment-proof-rules";
import { isOnlineProvider } from "./payments/registry";

const DETAIL_INCLUDE = {
  items: { orderBy: { created_at: "asc" } },
  events: { orderBy: { created_at: "asc" } },
  payments: { orderBy: { created_at: "asc" } },
  fulfillments: { orderBy: { shipped_at: "asc" }, include: { items: true } },
  refunds: { orderBy: { created_at: "asc" }, include: { items: true } },
  payment_proofs: { orderBy: { created_at: "asc" } },
} as const satisfies Prisma.OrderInclude;
type Row = Prisma.OrderGetPayload<{ include: typeof DETAIL_INCLUDE }>;

const notFound = () =>
  new AppException(COMMERCE_ERROR_CODES.ORDER_NOT_FOUND, "Order not found.", HttpStatus.NOT_FOUND);
const addr = (v: Prisma.JsonValue | null) => (v ? (v as unknown as CommerceAddress) : null);
const n = (v: bigint) => Number(v);
const itemTitle = (i: { product_title: string; variant_title: string }) =>
  i.variant_title && i.variant_title !== "Default"
    ? `${i.product_title} — ${i.variant_title}`
    : i.product_title;

@Injectable()
export class OrdersService {
  constructor(private readonly prisma: PrismaService) {}

  async list(
    storeId: string,
    q: OrderListQuery,
  ): Promise<Omit<ListResponse<OrderListItem>, "request_id">> {
    const term = q.q?.replace(/^#/, "");
    const where: Prisma.OrderWhereInput = {
      store_id: storeId,
      ...(q.status && { status: q.status }),
      ...(q.payment_status && { payment_status: q.payment_status }),
      ...(q.customer_id && { customer_id: q.customer_id }),
      ...(q.to_ship && {
        fulfillment_status: { in: ["unfulfilled", "partially_fulfilled"] },
        canceled_at: null,
      }),
      ...(term && {
        OR: [
          { number: term.replace(/^#/, "") },
          { name: { equals: term, mode: "insensitive" as const } },
          { email: { contains: term, mode: "insensitive" as const } },
          { items: { some: { product_title: { contains: term, mode: "insensitive" as const } } } },
        ],
      }),
    };
    const [total, rows] = await Promise.all([
      this.prisma.order.count({ where }),
      this.prisma.order.findMany({
        where,
        orderBy: [{ placed_at: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
        include: { items: { select: { quantity: true } } },
      }),
    ]);
    return {
      data: rows.map((o) => {
        const a = addr(o.shipping_address) ?? addr(o.billing_address);
        return {
          id: o.id,
          number: o.number,
          name: o.name,
          placed_at: o.placed_at.toISOString(),
          email: o.email,
          customer_name: a ? [a.first_name, a.last_name].filter(Boolean).join(" ") : null,
          status: o.status,
          payment_status: o.payment_status,
          fulfillment_status: o.fulfillment_status,
          item_count: o.items.reduce((s, i) => s + i.quantity, 0),
          total_minor: n(o.total_minor),
          currency: o.currency,
        };
      }),
      meta: {
        page: q.page,
        page_size: q.page_size,
        total,
        total_pages: Math.ceil(total / q.page_size),
      },
    };
  }

  async detail(storeId: string, id: string): Promise<OrderDetail> {
    const o = await this.prisma.order.findFirst({
      where: { id, store_id: storeId },
      include: DETAIL_INCLUDE,
    });
    if (!o) throw notFound();
    const actorIds = [
      ...o.events.map((e) => e.actor_id),
      ...o.refunds.map((r) => r.created_by),
    ].filter((x): x is string => !!x);
    const names = new Map(
      (
        await this.prisma.user.findMany({
          where: { id: { in: [...new Set(actorIds)] } },
          select: { id: true, name: true },
        })
      ).map((u) => [u.id, u.name]),
    );
    const title = new Map(o.items.map((i) => [i.id, itemTitle(i)]));
    const sumBy = (rows: { order_item_id: string; quantity: number }[]) => {
      const m = new Map<string, number>();
      for (const r of rows) m.set(r.order_item_id, (m.get(r.order_item_id) ?? 0) + r.quantity);
      return m;
    };
    const fulfilled = sumBy(o.fulfillments.flatMap((f) => f.items));
    const refunded = sumBy(o.refunds.flatMap((r) => r.items));
    return {
      ...(await this.confirmation(storeId, o)),
      cancel_reason: o.cancel_reason,
      store_value:
        o.store_currency &&
        o.store_currency.trim() !== o.currency.trim() &&
        o.store_total_minor !== null
          ? {
              currency: o.store_currency.trim(),
              total_minor: Number(o.store_total_minor),
              rate: Number(o.fx_rate ?? 1),
            }
          : null,
      line_progress: o.items.map((i) => ({
        order_item_id: i.id,
        fulfilled: fulfilled.get(i.id) ?? 0,
        refunded: refunded.get(i.id) ?? 0,
      })),
      refunds: o.refunds.map((r) => ({
        id: r.id,
        amount_minor: n(r.amount_minor),
        reason: r.reason,
        created_at: r.created_at.toISOString(),
        created_by: r.created_by ? (names.get(r.created_by) ?? null) : null,
        items: r.items.map((x) => ({
          order_item_id: x.order_item_id,
          title: title.get(x.order_item_id) ?? "Item",
          quantity: x.quantity,
          restocked: x.restocked,
        })),
      })),
      phone: o.phone,
      custom_fields: Array.isArray(o.custom_fields)
        ? (o.custom_fields as { key: string; label: string; value: string | boolean }[])
        : [],
      terms_accepted_at: o.terms_accepted_at?.toISOString() ?? null,
      source: o.source,
      events: o.events.map((e) => ({
        id: e.id,
        type: e.type,
        message: e.message,
        at: e.created_at.toISOString(),
        actor: e.actor_id ? (names.get(e.actor_id) ?? null) : null,
      })),
      payment_proofs: o.payment_proofs.map((p) => ({
        id: p.id,
        reference: p.reference,
        width: p.width,
        height: p.height,
        size_bytes: p.size_bytes,
        created_at: p.created_at.toISOString(),
      })),
      payments: o.payments.map((p) => ({
        id: p.id,
        provider: p.provider,
        status: p.status,
        amount_minor: n(p.amount_minor),
        created_at: p.created_at.toISOString(),
        mode: p.mode,
        provider_reference: p.provider_reference,
        failure_reason: p.failure_reason,
      })),
    };
  }

  /** Next 7: a signed-in customer's own order (no link key needed). */
  async forAccount(storeId: string, id: string, customerId: string): Promise<OrderConfirmation> {
    const o = await this.prisma.order.findFirst({
      where: { id, store_id: storeId, customer_id: customerId },
      include: DETAIL_INCLUDE,
    });
    if (!o) throw notFound();
    return this.confirmation(storeId, o);
  }

  /** Customer view: the secret from the confirmation link is required; wrong keys look like missing orders. */
  async forCustomer(
    storeId: string,
    id: string,
    key: string | undefined,
  ): Promise<OrderConfirmation> {
    if (!key || key.length > 100) throw notFound();
    const o = await this.prisma.order.findFirst({
      where: { id, store_id: storeId },
      include: DETAIL_INCLUDE,
    });
    if (!o?.access_key_hash || !safeEqual(o.access_key_hash, sha256(key))) throw notFound();
    return this.confirmation(storeId, o);
  }

  /** Each variant's current thumbnail: its own picture, else the product's first. */
  private async lineImages(
    storeId: string,
    variantIds: string[],
  ): Promise<Map<string, { url: string; alt: string | null }>> {
    const out = new Map<string, { url: string; alt: string | null }>();
    if (!variantIds.length) return out;
    const variants = await this.prisma.productVariant.findMany({
      where: { id: { in: variantIds }, product: { store_id: storeId } },
      select: {
        id: true,
        media_asset_id: true,
        product: {
          select: {
            media: {
              orderBy: [{ is_primary: "desc" }, { position: "asc" }],
              include: { asset: { include: { derivatives: true } } },
            },
          },
        },
      },
    });
    for (const v of variants) {
      const media =
        v.product.media.find((m) => m.media_asset_id === v.media_asset_id) ?? v.product.media[0];
      const asset = media?.asset;
      if (!asset) continue;
      const url = asset.derivatives.find((d) => d.name === "thumb")?.url ?? asset.url;
      out.set(v.id, { url, alt: media?.alt_text ?? asset.alt_text ?? null });
    }
    return out;
  }

  private async confirmation(storeId: string, o: Row): Promise<OrderConfirmation> {
    const payment = o.payments[0];
    const shipping = o.shipping_method as {
      name: string;
      price_minor: number;
      estimate?: { min_days: number | null; max_days: number | null } | null;
    } | null;
    const images = await this.lineImages(storeId, [
      ...new Set(o.items.map((i) => i.variant_id).filter((v): v is string => !!v)),
    ]);
    return {
      id: o.id,
      number: o.number,
      name: o.name,
      placed_at: o.placed_at.toISOString(),
      currency: o.currency,
      status: o.status,
      payment_status: o.payment_status,
      fulfillment_status: o.fulfillment_status,
      discounts: Array.isArray(o.discounts) ? (o.discounts as unknown as AppliedDiscount[]) : [],
      email: o.email,
      shipping_address: addr(o.shipping_address),
      billing_address: addr(o.billing_address),
      shipping_method: shipping
        ? {
            name: shipping.name,
            price_minor: shipping.price_minor,
            estimate: shipping.estimate ?? null,
          }
        : null,
      payment: o.payment_method
        ? {
            method: o.payment_method,
            label: o.payment_method_label ?? o.payment_method,
            instructions: payment?.instructions ?? null,
            online: isOnlineProvider(o.payment_method),
            can_pay:
              isOnlineProvider(o.payment_method) && !o.canceled_at && payment?.status === "pending",
            failure_reason: payment?.status === "pending" ? (payment.failure_reason ?? null) : null,
            proof: {
              can_upload: acceptsPaymentProof(o) && o.payment_proofs.length < PAYMENT_PROOF_MAX,
              submitted: o.payment_proofs.length,
              last_submitted_at: o.payment_proofs.at(-1)?.created_at.toISOString() ?? null,
            },
          }
        : null,
      lines: o.items.map((i) => ({
        id: i.id,
        product_id: i.product_id,
        variant_id: i.variant_id,
        product_title: i.product_title,
        variant_title: i.variant_title,
        sku: i.sku,
        options: (i.option_values ?? []) as { option: string; value: string }[],
        properties: readOrderProperties(i.properties),
        parent_item_id: i.parent_item_id,
        quantity: i.quantity,
        unit_price_minor: n(i.unit_price_minor),
        discount_minor: n(i.discount_minor),
        tax_minor: n(i.tax_minor),
        line_total_minor: n(i.unit_price_minor) * i.quantity,
        image: (i.variant_id && images.get(i.variant_id)) || null,
      })),
      fulfillments: o.fulfillments.map((f) => ({
        id: f.id,
        tracking_company: f.tracking_company,
        tracking_number: f.tracking_number,
        tracking_url: f.tracking_url,
        shipped_at: f.shipped_at.toISOString(),
        delivered_at: f.delivered_at?.toISOString() ?? null,
        items: f.items.map((x) => {
          const item = o.items.find((i) => i.id === x.order_item_id);
          return {
            order_item_id: x.order_item_id,
            title: item ? itemTitle(item) : "Item",
            quantity: x.quantity,
          };
        }),
      })),
      canceled_at: o.canceled_at?.toISOString() ?? null,
      refunded_minor: n(o.refunded_minor),
      totals: {
        subtotal_minor: n(o.subtotal_minor),
        discount_minor: n(o.discount_minor),
        shipping_minor: n(o.shipping_minor),
        tax_minor: n(o.tax_minor),
        total_minor: n(o.total_minor),
        prices_include_tax: o.prices_include_tax,
        tax_label: o.tax_label ?? "Tax",
      },
    };
  }
}
