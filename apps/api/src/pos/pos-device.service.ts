import { HttpStatus, Injectable } from "@nestjs/common";
import { Prisma } from "@cartforge/database";
import { resolveTax } from "@cartforge/checkout-engine";
import {
  PERMISSIONS,
  POS_ERROR_CODES,
  type PosBootstrap,
  type PosCatalog,
  type PosCatalogItem,
  type PosOrderLookup,
  type PosPairResult,
  type PosTenderKind,
  type PosWalletDetails,
  providerInfo,
} from "@cartforge/types";
import type { PairInput } from "@cartforge/validation";
import { AuditService } from "../audit/audit.service";
import { RateLimitService } from "../auth/rate-limit.service";
import { generateToken, sha256 } from "../auth/tokens";
import { AppException } from "../common/app-exception";
import { DiscountsService } from "../commerce/discounts/discounts.service";
import { PosPayService } from "../commerce/payments/pos-pay.service";
import { MarketsService } from "../commerce/markets/markets.service";
import { CommerceSettingsService } from "../commerce/settings.service";
import { StoreBrand } from "../mail/store-brand";
import { DomainsService } from "../platform/domains.service";
import { PrismaService } from "../prisma/prisma.service";
import type { PosDeviceContext } from "./device.guard";

/** The register's side: pairing, what it needs to start, and the catalog it sells from. */
@Injectable()
export class PosDeviceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: CommerceSettingsService,
    private readonly rateLimit: RateLimitService,
    private readonly audit: AuditService,
    private readonly discounts: DiscountsService,
    private readonly markets: MarketsService,
    private readonly brands: StoreBrand,
    private readonly domains: DomainsService,
    private readonly pay: PosPayService,
  ) {}

  /** Trades a pairing code for a long-lived device token (shown to the device once). */
  async pair(input: PairInput, meta: { ip?: string; user_agent?: string }): Promise<PosPairResult> {
    await this.rateLimit.hit(`pos-pair:${meta.ip ?? "unknown"}`, 20, 15 * 60);
    const token = generateToken(32);
    const ctx = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM pos_pairing_codes
        WHERE code_hash = ${sha256(input.code)} AND used_at IS NULL AND expires_at > now()
        FOR UPDATE`;
      const code = rows[0]
        ? await tx.posPairingCode.findUnique({
            where: { id: rows[0].id },
            include: { register: { include: { location: true } } },
          })
        : null;
      if (
        !code ||
        code.register.status !== "active" ||
        code.register.location.status !== "active"
      ) {
        throw new AppException(
          POS_ERROR_CODES.PAIRING_CODE_INVALID,
          "That code didn't work. Codes last 15 minutes and work once; create a new one in the admin.",
          HttpStatus.UNPROCESSABLE_ENTITY,
          [{ path: "code", message: "Check the code or create a new one.", code: "invalid" }],
        );
      }
      await tx.posPairingCode.update({ where: { id: code.id }, data: { used_at: new Date() } });
      const reg = await tx.posRegister.update({
        where: { id: code.register_id },
        data: { devices_paired: { increment: 1 } },
      });
      const device = await tx.posDevice.create({
        data: {
          store_id: code.store_id,
          register_id: code.register_id,
          token_hash: sha256(token),
          label: input.label ?? `${reg.name} device ${reg.devices_paired}`,
          receipt_prefix: `${reg.code}-${reg.devices_paired}`,
          user_agent: meta.user_agent?.slice(0, 300) ?? null,
          app_version: input.app_version ?? null,
          paired_by: code.created_by,
          last_seen_at: new Date(),
        },
      });
      await this.audit.recordIn(tx, {
        action: "pos_device.paired",
        resource_type: "pos_device",
        resource_id: device.id,
        store_id: code.store_id,
        actor_user_id: code.created_by,
        metadata: { register_id: reg.id, label: device.label },
        ip: meta.ip,
      });
      return {
        device_id: device.id,
        store_id: code.store_id,
        register_id: reg.id,
        location_id: reg.location_id,
        refresh_requested: false,
      } satisfies PosDeviceContext;
    });
    return { token, bootstrap: await this.bootstrap(ctx) };
  }

  /** Everything a register needs to sell offline, apart from the catalog. */
  async bootstrap(ctx: PosDeviceContext): Promise<PosBootstrap> {
    const [device, register, store, settings, staff, discounts, collections] = await Promise.all([
      this.prisma.posDevice.findUniqueOrThrow({ where: { id: ctx.device_id } }),
      this.prisma.posRegister.findUniqueOrThrow({
        where: { id: ctx.register_id },
        include: { location: true },
      }),
      this.prisma.store.findUniqueOrThrow({ where: { id: ctx.store_id } }),
      this.settings.get(ctx.store_id),
      this.prisma.posStaff.findMany({
        where: {
          store_id: ctx.store_id,
          disabled_at: null,
          OR: [{ register_ids: { isEmpty: true } }, { register_ids: { has: ctx.register_id } }],
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              status: true,
              memberships: {
                where: { store_id: ctx.store_id, status: "active" },
                include: { role: { select: { permissions: true } } },
              },
            },
          },
        },
      }),
      // Sold in the store's own currency: its primary market.
      this.markets.resolve(ctx.store_id).then((m) => this.discounts.forRegister(ctx.store_id, m)),
      this.prisma.collection.findMany({
        where: { store_id: ctx.store_id, status: "active" },
        select: { id: true, title: true },
        orderBy: { title: "asc" },
      }),
    ]);
    const [brand, receiptUrl, payByPhone] = await Promise.all([
      this.brands.of(store.id, store.name),
      this.domains.storefrontLink(store.id, "/receipt/__ID__?key=__KEY__"),
      register.tenders.includes("wallet") ? this.pay.available(store.id, store.currency) : [],
    ]);
    const address = register.location.address as Record<string, string> | null;
    // Sold in the shop: taxed where the shop is.
    const tax = resolveTax(settings, address);
    const now = Date.now();
    return {
      device: { id: device.id, label: device.label, receipt_prefix: device.receipt_prefix },
      register: {
        id: register.id,
        name: register.name,
        code: register.code,
        tenders: register.tenders as PosTenderKind[],
        wallet_details: register.wallet_details as PosWalletDetails,
        receipt_header: register.receipt_header,
        receipt_footer: register.receipt_footer,
        default_float_minor: Number(register.default_float_minor),
        max_discount_bps: register.max_discount_bps,
        auto_print: register.auto_print,
        pay_by_phone: payByPhone.map((p) => ({
          provider: p,
          name: providerInfo(p)?.name ?? p,
        })),
      },
      location: { id: register.location.id, name: register.location.name, address },
      store: {
        id: store.id,
        name: store.name,
        currency: store.currency,
        locale: store.locale,
        timezone: store.timezone,
        logo_url: brand.logo?.url ?? null,
        receipt_url: receiptUrl,
      },
      tax: {
        rate_bps: tax.rate_bps,
        label: tax.label,
        prices_include_tax: settings.prices_include_tax,
      },
      // Only people whose role still lets them sell, and who aren't locked out.
      staff: staff.flatMap((s) => {
        const perms = s.user.memberships[0]?.role.permissions ?? [];
        if (s.user.status !== "active" || !perms.includes(PERMISSIONS.POS_SELL)) return [];
        if (s.locked_until && s.locked_until.getTime() > now) return [];
        return [
          {
            id: s.user.id,
            name: s.user.name,
            pin_hash: s.pin_hash,
            can_discount: perms.includes(PERMISSIONS.POS_DISCOUNT),
            can_cash_drawer: perms.includes(PERMISSIONS.POS_CASH_DRAWER),
            can_refund: perms.includes(PERMISSIONS.POS_REFUND),
            can_approve: perms.includes(PERMISSIONS.POS_MANAGE),
            can_count: perms.includes(PERMISSIONS.INVENTORY_ADJUST),
          },
        ];
      }),
      discounts,
      collections,
      server_time: new Date().toISOString(),
    };
  }

  /**
   * Active, priced products with stock at the register's shop. With `since`, only what
   * changed (product, variant or stock) plus the ids that stopped being for sale.
   */
  async catalog(ctx: PosDeviceContext, since?: string): Promise<PosCatalog> {
    // Read the clock first so nothing changed during the query is missed next time.
    const serverTime = new Date();
    const sinceDate = since ? new Date(since) : null;
    const changed = sinceDate
      ? Prisma.sql`AND (v.updated_at > ${sinceDate} OR p.updated_at > ${sinceDate} OR l.updated_at > ${sinceDate})`
      : Prisma.empty;
    const rows = await this.prisma.$queryRaw<
      {
        variant_id: string;
        product_id: string;
        product_title: string;
        variant_title: string;
        product_type: string;
        sku: string | null;
        barcode: string | null;
        price_minor: bigint | null;
        tracked: boolean;
        continue_selling: boolean;
        on_hand: number | null;
        reserved: number | null;
        sellable: boolean;
        image_url: string | null;
        option_values: { option: string; value: string }[] | null;
        collection_ids: string[] | null;
      }[]
    >`
      SELECT v.id AS variant_id, p.id AS product_id, p.title AS product_title, v.title AS variant_title,
             p.product_type::text AS product_type, v.sku, v.barcode, v.price_minor,
             v.inventory_tracking AS tracked, v.continue_selling,
             l.on_hand, l.reserved,
             (p.status = 'active' AND p.deleted_at IS NULL AND v.deleted_at IS NULL
               AND v.price_minor IS NOT NULL) AS sellable,
             (SELECT COALESCE(d.url, a.url) FROM media_assets a
                LEFT JOIN media_derivatives d ON d.media_asset_id = a.id AND d.name = 'thumb'
                WHERE a.id = COALESCE(v.media_asset_id,
                  (SELECT pm.media_asset_id FROM product_media pm WHERE pm.product_id = p.id AND pm.is_primary LIMIT 1))
             ) AS image_url,
             (SELECT json_agg(json_build_object('option', o.name, 'value', ov.value) ORDER BY o.position)
                FROM product_variant_option_values vov
                JOIN product_option_values ov ON ov.id = vov.option_value_id
                JOIN product_options o ON o.id = ov.option_id
                WHERE vov.variant_id = v.id) AS option_values,
             (SELECT array_agg(cp.collection_id) FROM collection_products cp
                WHERE cp.product_id = p.id) AS collection_ids
      FROM product_variants v
      JOIN products p ON p.id = v.product_id
      LEFT JOIN inventory_levels l ON l.variant_id = v.id AND l.location_id = ${ctx.location_id}::uuid
      WHERE v.store_id = ${ctx.store_id}::uuid ${changed}
      ORDER BY p.title, v.position
      LIMIT 50000`;
    const items: PosCatalogItem[] = [];
    const removed: string[] = [];
    for (const r of rows) {
      if (!r.sellable) {
        if (sinceDate) removed.push(r.variant_id);
        continue;
      }
      items.push({
        variant_id: r.variant_id,
        product_id: r.product_id,
        product_title: r.product_title,
        variant_title: r.product_type === "simple" ? "" : r.variant_title,
        option_values: r.option_values ?? [],
        collection_ids: r.collection_ids ?? [],
        sku: r.sku,
        barcode: r.barcode,
        price_minor: Number(r.price_minor),
        image_url: r.image_url,
        tracked: r.tracked,
        continue_selling: r.continue_selling,
        available: r.tracked ? (r.on_hand ?? 0) - (r.reserved ?? 0) : null,
      });
    }
    return { items, removed, full: !sinceDate, server_time: serverTime.toISOString() };
  }

  /**
   * A past sale for a return (POS-2): by receipt number, or by order number. Online orders
   * can be returned at a shop too. Only this store's orders.
   */
  async findOrder(ctx: PosDeviceContext, receipt: string): Promise<PosOrderLookup | null> {
    const number = receipt.replace(/^#/, "");
    const o = await this.prisma.order.findFirst({
      where: {
        store_id: ctx.store_id,
        OR: [{ receipt_number: { equals: receipt, mode: "insensitive" } }, { number }],
      },
      include: {
        items: { orderBy: { created_at: "asc" } },
        payments: { orderBy: { created_at: "asc" } },
        refunds: { include: { items: true } },
      },
    });
    if (!o) return null;
    const returned = new Map<string, number>();
    for (const r of o.refunds)
      for (const x of r.items)
        returned.set(x.order_item_id, (returned.get(x.order_item_id) ?? 0) + x.quantity);
    return {
      order_id: o.id,
      client_id: o.client_id,
      number: o.number,
      receipt_number: o.receipt_number,
      placed_at: o.placed_at.toISOString(),
      currency: o.currency,
      total_minor: Number(o.total_minor),
      refunded_minor: Number(o.refunded_minor),
      prices_include_tax: o.prices_include_tax,
      lines: o.items.map((i) => ({
        variant_id: i.variant_id,
        product_title: i.product_title,
        variant_title: i.variant_title === "Default" ? "" : i.variant_title,
        quantity: i.quantity,
        returned: returned.get(i.id) ?? 0,
        unit_price_minor: Number(i.unit_price_minor),
        discount_minor: Number(i.discount_minor),
        tax_minor: Number(i.tax_minor),
      })),
      paid_with: o.payments
        .filter((p) => p.status !== "failed" && p.status !== "pending")
        .map((p) => {
          const kind = p.provider.startsWith("pos_")
            ? (p.provider.slice(4) as PosTenderKind)
            : ("online" as const);
          return {
            kind,
            amount_minor: Number(p.amount_minor),
            label:
              kind === "online"
                ? (o.payment_method_label ?? "Online payment")
                : { cash: "Cash", card: "Card", wallet: "Wallet / Raast" }[kind],
          };
        }),
    };
  }
}
