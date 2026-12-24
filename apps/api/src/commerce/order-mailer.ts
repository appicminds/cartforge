import { readOrderProperties } from "./cart.service";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { API_ENV, type ApiEnv } from "../config/env";
import { formatMoney } from "../common/money";
import { renderEmail, type EmailContent } from "../mail/layout";
import { Mailer } from "../mail/mailer";
import { StoreBrand } from "../mail/store-brand";
import { DomainsService } from "../platform/domains.service";
import { PrismaService } from "../prisma/prisma.service";

const itemTitle = (i: { product_title: string; variant_title: string }) =>
  i.variant_title && i.variant_title !== "Default"
    ? `${i.product_title} — ${i.variant_title}`
    : i.product_title;

/** "Sheila: Standard · Note: …", from the shopper's choices on the line. */
const itemDetail = (i: { properties?: unknown }) =>
  readOrderProperties(i.properties)
    .map((p) => `${p.name}: ${p.value}`)
    .join(" · ") || undefined;

interface Message {
  to: string;
  subject: string;
  replyTo?: string;
  /** Inbox sender name; customer emails come from the store. */
  fromName?: string;
  content: EmailContent;
}

/**
 * Customer and store emails about orders (Next 6). Sending never fails the action
 * that triggered it: problems are logged, and the order timeline notes what went out.
 */
@Injectable()
export class OrderMailer {
  private readonly logger = new Logger(OrderMailer.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly domains: DomainsService,
    private readonly brands: StoreBrand,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  private get adminUrl(): string {
    return this.env.ADMIN_URL ?? this.env.ADMIN_ORIGIN[0]!;
  }

  private async load(storeId: string, orderId: string) {
    const o = await this.prisma.order.findFirst({
      where: { id: orderId, store_id: storeId },
      include: {
        items: { orderBy: { created_at: "asc" } },
        fulfillments: { include: { items: true } },
        refunds: { include: { items: true } },
        payments: { orderBy: { created_at: "asc" } },
      },
    });
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { name: true, locale: true, contact_email: true },
    });
    return o && store ? { o, store } : null;
  }

  private async send(
    storeId: string,
    orderId: string,
    type: string,
    build: (
      ctx: NonNullable<Awaited<ReturnType<OrderMailer["load"]>>>,
    ) => Promise<Message | null> | Message | null,
  ) {
    try {
      const ctx = await this.load(storeId, orderId);
      if (!ctx) return;
      const msg = await build(ctx);
      if (!msg) return;
      const sent = await this.mailer.send({
        to: msg.to,
        subject: msg.subject,
        replyTo: msg.replyTo,
        fromName: msg.fromName,
        // Emails in the store's name (to shoppers, and the store's own order alerts) come from
        // the store's own address once its domain is verified.
        ...(msg.fromName && { storeId }),
        ...renderEmail(msg.content),
      });
      await this.prisma.orderEvent.create({
        data: {
          store_id: storeId,
          order_id: orderId,
          type: "email",
          message: sent
            ? `${type} email sent to ${msg.to}`
            : `${type} email not sent (email isn't set up)`,
          data: { email: type, to: msg.to, sent },
        },
      });
    } catch (err) {
      this.logger.error(`Order email (${type}) failed: ${(err as Error).message}`);
    }
  }

  /** After checkout: the receipt, with the private order-status link. */
  confirmation(storeId: string, orderId: string, accessKey: string) {
    return this.send(storeId, orderId, "Order confirmation", async ({ o, store }) => {
      if (!o.email) return null;
      const pics = await this.brands.itemImages(storeId, o.items);
      const money = (v: bigint | number) => formatMoney(v, o.currency, store.locale);
      const link = await this.domains.storefrontLink(
        storeId,
        `/orders/${o.id}?key=${encodeURIComponent(accessKey)}`,
      );
      const payment = o.payments[0];
      const totals: [string, string][] = [["Subtotal", money(o.subtotal_minor)]];
      if (o.discount_minor > 0n) totals.push(["Discount", `−${money(o.discount_minor)}`]);
      totals.push(["Shipping", o.shipping_minor > 0n ? money(o.shipping_minor) : "Free"]);
      if (o.tax_minor > 0n) totals.push(["Tax", money(o.tax_minor)]);
      totals.push(["Total", money(o.total_minor)]);
      return {
        to: o.email,
        replyTo: store.contact_email ?? undefined,
        fromName: store.name,
        subject: `Order ${o.name} confirmed — ${store.name}`,
        content: {
          brand: await this.brands.of(storeId, store.name),
          preheader: `We've received your order ${o.name}.`,
          heading: "Thank you for your order!",
          paragraphs: [
            `We've received your order ${o.name} and will let you know when it's on its way.`,
          ],
          items: o.items.map((i) => ({
            title: itemTitle(i),
            detail: itemDetail(i),
            quantity: i.quantity,
            amount: money(i.unit_price_minor * BigInt(i.quantity)),
            image: pics.get(i.id),
          })),
          totals,
          ...(payment?.instructions
            ? { note: { title: "How to pay", body: payment.instructions } }
            : {}),
          ...(link ? { button: { label: "View your order", url: link } } : {}),
          after: ["Questions about your order? Just reply to this email."],
        },
      };
    });
  }

  /** To the customer: the store confirmed their payment (bank or wallet transfer, COD…). */
  paymentReceived(storeId: string, orderId: string) {
    return this.send(storeId, orderId, "Payment received", async ({ o, store }) => {
      if (!o.email) return null;
      const money = (v: bigint | number) => formatMoney(v, o.currency, store.locale);
      const shipping = !!o.shipping_method;
      return {
        to: o.email,
        replyTo: store.contact_email ?? undefined,
        fromName: store.name,
        subject: `Payment received for order ${o.name}`,
        content: {
          brand: await this.brands.of(storeId, store.name),
          preheader: `${store.name} received your payment of ${money(o.total_minor)}.`,
          heading: "We've received your payment",
          paragraphs: [
            `Thank you! ${store.name} has received your payment of ${money(o.total_minor)} for order ${o.name}.`,
            shipping
              ? "We'll email you again when your order ships."
              : "Your order is now being processed.",
          ],
          totals: [["Paid", money(o.total_minor)]],
          after: ["Questions about your order? Just reply to this email."],
        },
      };
    });
  }

  /** To the store: a new order arrived. */
  newOrder(storeId: string, orderId: string) {
    return this.send(storeId, orderId, "New order", async ({ o, store }) => {
      if (!store.contact_email) return null;
      const pics = await this.brands.itemImages(storeId, o.items);
      const money = (v: bigint | number) => formatMoney(v, o.currency, store.locale);
      return {
        to: store.contact_email,
        // From the store's own address once verified; a reply goes to the customer.
        fromName: store.name,
        replyTo: o.email ?? undefined,
        subject: `New order ${o.name} — ${money(o.total_minor)}`,
        content: {
          brand: { kind: "platform", name: "ShopsYard" },
          preheader: `${store.name}: order ${o.name}, ${money(o.total_minor)}.`,
          heading: `New order ${o.name}`,
          paragraphs: [
            `${store.name} has a new order${o.email ? ` from ${o.email}` : ""}. Payment: ${o.payment_method_label ?? o.payment_method ?? "—"}.`,
          ],
          items: o.items.map((i) => ({
            title: itemTitle(i),
            detail: itemDetail(i),
            quantity: i.quantity,
            amount: money(i.unit_price_minor * BigInt(i.quantity)),
            image: pics.get(i.id),
          })),
          totals: [["Total", money(o.total_minor)]],
          button: { label: "Open the order", url: `${this.adminUrl}/admin/orders/${o.id}` },
          footer: `Sent to ${store.contact_email}, the contact email of ${store.name}.`,
        },
      };
    });
  }

  /** To the store: the customer uploaded a payment screenshot for a bank or wallet transfer. */
  paymentProof(storeId: string, orderId: string, reference: string | null) {
    return this.send(storeId, orderId, "Payment screenshot", ({ o, store }) => {
      if (!store.contact_email) return null;
      const money = (v: bigint | number) => formatMoney(v, o.currency, store.locale);
      return {
        to: store.contact_email,
        fromName: store.name,
        replyTo: o.email ?? undefined,
        subject: `Payment screenshot for order ${o.name} — ${money(o.total_minor)}`,
        content: {
          brand: { kind: "platform", name: "ShopsYard" },
          preheader: `${store.name}: the customer says order ${o.name} is paid.`,
          heading: `Check the payment for ${o.name}`,
          paragraphs: [
            `The customer uploaded a screenshot of their ${o.payment_method_label ?? "transfer"} for ${money(o.total_minor)}${reference ? ` (transaction ID ${reference})` : ""}.`,
            "Check that the money arrived in your account or wallet, then open the order and click Mark as paid.",
          ],
          button: { label: "Open the order", url: `${this.adminUrl}/admin/orders/${o.id}` },
          footer: `Sent to ${store.contact_email}, the contact email of ${store.name}.`,
        },
      };
    });
  }

  shipped(storeId: string, orderId: string, fulfillmentId: string) {
    return this.send(storeId, orderId, "Shipping confirmation", async ({ o, store }) => {
      const f = o.fulfillments.find((x) => x.id === fulfillmentId);
      if (!o.email || !f) return null;
      const pics = await this.brands.itemImages(storeId, o.items);
      const tracking = [f.tracking_company, f.tracking_number].filter(Boolean).join(" ");
      return {
        to: o.email,
        replyTo: store.contact_email ?? undefined,
        fromName: store.name,
        subject: `Your order ${o.name} is on its way`,
        content: {
          brand: await this.brands.of(storeId, store.name),
          preheader: tracking ? `Tracking: ${tracking}` : `Order ${o.name} has shipped.`,
          heading: "Your order is on its way",
          paragraphs: [`Good news! Items from your order ${o.name} have shipped.`],
          items: f.items.map((x) => {
            const i = o.items.find((y) => y.id === x.order_item_id);
            return {
              title: i ? itemTitle(i) : "Item",
              quantity: x.quantity,
              image: pics.get(x.order_item_id),
            };
          }),
          ...(tracking ? { note: { title: "Tracking", body: tracking } } : {}),
          ...(f.tracking_url
            ? { button: { label: "Track your package", url: f.tracking_url } }
            : {}),
          after: ["Questions? Just reply to this email."],
        },
      };
    });
  }

  canceled(storeId: string, orderId: string, refundId: string | null) {
    return this.send(storeId, orderId, "Cancellation", async ({ o, store }) => {
      if (!o.email) return null;
      const refund = refundId ? o.refunds.find((r) => r.id === refundId) : null;
      return {
        to: o.email,
        replyTo: store.contact_email ?? undefined,
        fromName: store.name,
        subject: `Order ${o.name} canceled`,
        content: {
          brand: await this.brands.of(storeId, store.name),
          heading: "Your order was canceled",
          paragraphs: [
            `Your order ${o.name} has been canceled.`,
            ...(refund && refund.amount_minor > 0n
              ? [
                  `We've refunded ${formatMoney(refund.amount_minor, o.currency, store.locale)}. It can take a few days to show up, depending on how you paid.`,
                ]
              : []),
          ],
          after: ["Questions? Just reply to this email."],
        },
      };
    });
  }

  refunded(storeId: string, orderId: string, refundId: string) {
    return this.send(storeId, orderId, "Refund", async ({ o, store }) => {
      const r = o.refunds.find((x) => x.id === refundId);
      if (!o.email || !r) return null;
      const pics = await this.brands.itemImages(storeId, o.items);
      const amount = formatMoney(r.amount_minor, o.currency, store.locale);
      return {
        to: o.email,
        replyTo: store.contact_email ?? undefined,
        fromName: store.name,
        subject: `Refund for order ${o.name}`,
        content: {
          brand: await this.brands.of(storeId, store.name),
          preheader: `${amount} refunded for order ${o.name}.`,
          heading: "Your refund is on its way",
          paragraphs: [`We've refunded ${amount} for your order ${o.name}.`],
          items: r.items.map((x) => {
            const i = o.items.find((y) => y.id === x.order_item_id);
            return {
              title: i ? itemTitle(i) : "Item",
              quantity: x.quantity,
              image: pics.get(x.order_item_id),
            };
          }),
          totals: [["Refunded", amount]],
          after: [
            "It can take a few days to show up, depending on how you paid.",
            "Questions? Just reply to this email.",
          ],
        },
      };
    });
  }
}
