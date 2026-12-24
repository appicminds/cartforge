import { HttpStatus, Inject, Injectable, Logger } from "@nestjs/common";
import {
  COMMERCE_ERROR_CODES,
  PAYMENT_ERROR_CODES,
  providerInfo,
  type PaymentRedirect,
} from "@cartforge/types";
import { safeEqual, sha256 } from "../../auth/tokens";
import { AppException } from "../../common/app-exception";
import { PrismaService } from "../../prisma/prisma.service";
import { API_ENV, type ApiEnv } from "../../config/env";
import { DomainsService } from "../../platform/domains.service";
import { OrderActionsService } from "../order-actions.service";
import { PaymentAccountsService } from "./accounts.service";
import { ProviderError, SignatureError, type WebhookResult } from "./provider";
import { ONLINE_PROVIDERS, isOnlineProvider } from "./registry";

const notFound = () =>
  new AppException(COMMERCE_ERROR_CODES.ORDER_NOT_FOUND, "Order not found.", HttpStatus.NOT_FOUND);
const badSignature = () =>
  new AppException(
    PAYMENT_ERROR_CODES.PAYMENT_SIGNATURE_INVALID,
    "We couldn't verify this payment message.",
    HttpStatus.BAD_REQUEST,
  );

/**
 * Payment Hub (Next 5): starts hosted payments, and turns verified provider
 * messages (signed returns and webhooks) into order updates.
 */
@Injectable()
export class PaymentHubService {
  private readonly logger = new Logger(PaymentHubService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: PaymentAccountsService,
    private readonly orders: OrderActionsService,
    private readonly domains: DomainsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  /**
   * Shopper wants to pay (right after checkout, or "Pay now" later). The order key
   * from the confirmation link is required. Each call starts a fresh attempt.
   */
  async start(
    storeId: string,
    orderId: string,
    key: string | undefined,
    returnOrigin?: string,
  ): Promise<PaymentRedirect> {
    const o = await this.prisma.order.findFirst({
      where: { id: orderId, store_id: storeId },
      include: {
        payments: { orderBy: { created_at: "asc" } },
        items: { select: { quantity: true } },
      },
    });
    if (
      !o?.access_key_hash ||
      !key ||
      key.length > 100 ||
      !safeEqual(o.access_key_hash, sha256(key))
    )
      throw notFound();
    const p = o.payments[0];
    if (!p || !isOnlineProvider(p.provider)) throw notFound();
    if (o.canceled_at || p.status !== "pending")
      throw new AppException(
        PAYMENT_ERROR_CODES.PAYMENT_NOT_PENDING,
        o.canceled_at ? "This order was canceled." : "This order is already paid.",
        HttpStatus.CONFLICT,
      );
    const ctx = await this.accounts.context(storeId, p.provider);
    if (!ctx)
      throw new AppException(
        PAYMENT_ERROR_CODES.PAYMENT_NOT_CONFIGURED,
        "This payment method isn't available any more. Contact the store.",
        HttpStatus.CONFLICT,
      );
    const adapter = ONLINE_PROVIDERS[p.provider];
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { name: true },
    });
    try {
      const session = await adapter.createSession(ctx, {
        payment_id: p.id,
        order_id: o.id,
        order_number: o.number,
        amount_minor: Number(p.amount_minor),
        currency: p.currency,
        email: o.email,
        phone: o.phone,
        ...shopperOf(o),
        description: `${store.name} order ${o.name}`,
        return_url: await this.returnTo(storeId, p.provider, returnOrigin),
        cancel_url: await this.returnTo(storeId, p.provider, returnOrigin, true),
        webhook_url: this.accounts.webhookUrl(storeId, p.provider),
      });
      await this.prisma.payment.update({
        where: { id: p.id },
        data: { provider_reference: session.reference, mode: ctx.mode, failure_reason: null },
      });
      return session.redirect;
    } catch (err) {
      const message =
        err instanceof ProviderError ? err.message : "The payment provider didn't respond.";
      if (!(err instanceof ProviderError))
        this.logger.error(`start ${p.provider}: ${(err as Error).message}`);
      await this.prisma.payment.update({
        where: { id: p.id },
        data: { failure_reason: message.slice(0, 500) },
      });
      throw new AppException(
        PAYMENT_ERROR_CODES.PAYMENT_PROVIDER_ERROR,
        `${providerInfo(p.provider)?.name ?? p.provider} couldn't start the payment. Try again in a moment.`,
        HttpStatus.BAD_GATEWAY,
      );
    }
  }

  /**
   * Bring the shopper back to the address they're on (their order cookie lives
   * there), but only if that address belongs to this store.
   */
  private async returnTo(
    storeId: string,
    provider: string,
    origin: string | undefined,
    cancel = false,
  ) {
    if (origin) {
      try {
        const u = new URL(origin);
        const ownHost = (await this.domains.resolve(u.hostname))?.store_id === storeId;
        const shared = this.env.STOREFRONT_URL && new URL(this.env.STOREFRONT_URL).host === u.host;
        if ((u.protocol === "https:" || u.hostname.endsWith("localhost")) && (ownHost || shared))
          return `${u.origin}${this.accounts.returnPath(storeId, provider, cancel)}`;
      } catch {
        /* fall through to the store's own address */
      }
    }
    return this.accounts.returnUrl(storeId, provider, cancel);
  }

  /** The shopper came back from the provider (parameters forwarded by the storefront). */
  async handleReturn(
    storeId: string,
    provider: string,
    params: Record<string, string>,
  ): Promise<{ order_id: string | null; outcome: string; redirect: PaymentRedirect | null }> {
    if (!isOnlineProvider(provider)) throw AppException.notFound("Payment provider");
    const ctx = await this.accounts.context(storeId, provider);
    if (!ctx) throw AppException.notFound("Payment provider");
    try {
      const r = await ONLINE_PROVIDERS[provider].handleReturn(ctx, params);
      if (r.kind === "redirect") {
        const p = await this.prisma.payment.findFirst({
          where: { store_id: storeId, provider, provider_reference: r.reference },
          select: { order_id: true },
        });
        return { order_id: p?.order_id ?? null, outcome: "pending", redirect: r.redirect };
      }
      const { order_id } = await this.orders.applyProviderMessage(
        storeId,
        provider,
        r.message,
        "return",
      );
      return { order_id, outcome: r.message.outcome, redirect: null };
    } catch (err) {
      if (err instanceof SignatureError) {
        this.logger.warn(`return ${provider} for ${storeId}: ${err.message}`);
        throw badSignature();
      }
      if (err instanceof ProviderError)
        throw new AppException(
          PAYMENT_ERROR_CODES.PAYMENT_PROVIDER_ERROR,
          err.message,
          HttpStatus.BAD_GATEWAY,
        );
      throw err;
    }
  }

  /** Server-to-server notification. Unverifiable messages are rejected and logged. */
  async handleWebhook(
    storeId: string,
    provider: string,
    raw: Buffer,
    headers: Record<string, string | undefined>,
  ): Promise<WebhookResult["respond"]> {
    if (!isOnlineProvider(provider)) throw AppException.notFound("Payment provider");
    const adapter = ONLINE_PROVIDERS[provider];
    const ctx = await this.accounts.context(storeId, provider);
    if (!ctx || !adapter.handleWebhook) throw AppException.notFound("Payment provider");
    let result: WebhookResult;
    try {
      result = await adapter.handleWebhook(ctx, raw, headers);
    } catch (err) {
      if (err instanceof SignatureError || err instanceof SyntaxError) {
        this.logger.warn(`webhook ${provider} for ${storeId}: ${(err as Error).message}`);
        throw badSignature();
      }
      throw err;
    }
    if (result.message)
      await this.orders.applyProviderMessage(storeId, provider, result.message, "webhook");
    return result.respond;
  }
}

type Addr = Partial<Record<string, string | null>>;
const fullName = (a: Addr | null) =>
  [a?.first_name, a?.last_name]
    .filter((v) => v && v.trim())
    .join(" ")
    .trim() || null;

/** The shopper's name and shipping address, for the provider's payment record. */
function shopperOf(o: {
  shipping_address: unknown;
  billing_address: unknown;
  phone: string | null;
}) {
  const ship = (o.shipping_address as Addr | null) ?? null;
  const bill = (o.billing_address as Addr | null) ?? null;
  const customer_name = fullName(bill) ?? fullName(ship);
  const shipping =
    ship?.address1 && ship.city && ship.country
      ? {
          name: fullName(ship) ?? customer_name ?? "",
          phone: ship.phone ?? o.phone ?? null,
          line1: ship.address1,
          line2: ship.address2 ?? null,
          city: ship.city,
          region: ship.region ?? null,
          postal_code: ship.postal_code ?? null,
          country: ship.country,
        }
      : null;
  return { customer_name, shipping: shipping?.name ? shipping : null };
}
