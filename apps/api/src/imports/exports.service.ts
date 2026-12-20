import { Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@cartforge/database";
import type { CommerceAddress } from "@cartforge/types";
import { minorToDecimalString, type OrderListQuery, type WeightUnit } from "@cartforge/validation";
import { GRAMS_PER } from "./mapping";
import { API_ENV, type ApiEnv } from "../config/env";
import { PrismaService } from "../prisma/prisma.service";
import { csvLines, toCsv } from "./csv";

/** Exports are capped so one download can't exhaust the server. */
const MAX_PRODUCTS = 20_000;
const MAX_ORDERS = 50_000;
/**
 * Exports read in batches: Prisma loads an include with one `IN (...)` list of parent ids,
 * and PostgreSQL takes at most 32,767 bind parameters, so a whole large catalog (tens of
 * thousands of variants) can't be read in one query. A batch of 200 products or 2,000
 * variants keeps every list well under that.
 */
const PRODUCT_BATCH = 200;
const VARIANT_BATCH = 2_000;

function* chunks<T>(items: T[], size: number): Generator<T[]> {
  for (let i = 0; i < items.length; i += size) yield items.slice(i, i + size);
}

/** `items` in the order of `ids` (an `id IN (...)` query comes back in any order). */
function inOrder<T extends { id: string }>(ids: string[], items: T[]): T[] {
  const byId = new Map(items.map((x) => [x.id, x]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

const variantOptionValues = {
  option_values: { include: { option_value: { include: { option: true } } } },
} as const;

export const PRODUCT_COLUMNS = [
  "Handle",
  "Title",
  "Body (HTML)",
  "Vendor",
  "Product Category",
  "Type",
  "Tags",
  "Published",
  "Option1 Name",
  "Option1 Value",
  "Option2 Name",
  "Option2 Value",
  "Option3 Name",
  "Option3 Value",
  "Variant SKU",
  "Variant Grams",
  "Variant Inventory Tracker",
  "Variant Inventory Qty",
  "Variant Inventory Policy",
  "Variant Fulfillment Service",
  "Variant Price",
  "Variant Compare At Price",
  "Variant Requires Shipping",
  "Variant Taxable",
  "Variant Barcode",
  "Image Src",
  "Image Position",
  "Image Alt Text",
  "Gift Card",
  "SEO Title",
  "SEO Description",
  "Variant Image",
  "Variant Weight Unit",
  "Cost per item",
  "Status",
  "Collection",
];

export const CUSTOMER_COLUMNS = [
  "Customer ID",
  "First Name",
  "Last Name",
  "Email",
  "Accepts Email Marketing",
  "Default Address Company",
  "Default Address Address1",
  "Default Address Address2",
  "Default Address City",
  "Default Address Province Code",
  "Default Address Country Code",
  "Default Address Zip",
  "Default Address Phone",
  "Phone",
  "Accepts SMS Marketing",
  "Total Spent",
  "Total Orders",
  "Note",
  "Tax Exempt",
  "Tags",
];

export const ORDER_COLUMNS = [
  "Name",
  "Email",
  "Financial Status",
  "Paid at",
  "Fulfillment Status",
  "Fulfilled at",
  "Accepts Marketing",
  "Currency",
  "Subtotal",
  "Shipping",
  "Taxes",
  "Total",
  "Discount Code",
  "Discount Amount",
  "Shipping Method",
  "Created at",
  "Lineitem quantity",
  "Lineitem name",
  "Lineitem price",
  "Lineitem compare at price",
  "Lineitem sku",
  "Lineitem requires shipping",
  "Lineitem taxable",
  "Lineitem fulfillment status",
  "Billing Name",
  "Billing Street",
  "Billing Address1",
  "Billing Address2",
  "Billing Company",
  "Billing City",
  "Billing Zip",
  "Billing Province",
  "Billing Country",
  "Billing Phone",
  "Shipping Name",
  "Shipping Street",
  "Shipping Address1",
  "Shipping Address2",
  "Shipping Company",
  "Shipping City",
  "Shipping Zip",
  "Shipping Province",
  "Shipping Country",
  "Shipping Phone",
  "Notes",
  "Note Attributes",
  "Cancelled at",
  "Payment Method",
  "Payment Reference",
  "Refunded Amount",
  "Vendor",
  "Id",
  "Tags",
  "Risk Level",
  "Source",
  "Lineitem discount",
  "Tax 1 Name",
  "Tax 1 Value",
  "Phone",
  "Lineitem properties",
];

export const INVENTORY_COLUMNS = [
  "Handle",
  "Title",
  "Option1 Name",
  "Option1 Value",
  "Option2 Name",
  "Option2 Value",
  "Option3 Name",
  "Option3 Value",
  "SKU",
  "HS Code",
  "COO",
  "Location",
  "Incoming (not editable)",
  "Unavailable (not editable)",
  "Committed (not editable)",
  "Available (not editable)",
  "On hand (current)",
  "On hand (new)",
];

const bool = (v: boolean) => (v ? "TRUE" : "FALSE");
const date = (d: Date | null | undefined) =>
  d
    ? d
        .toISOString()
        .replace("T", " ")
        .replace(/\.\d+Z$/, " +0000")
    : "";

/**
 * CSV downloads in Shopify's layout, so files open in Shopify as well as here
 * (re-importing an export updates the same products, customers and stock).
 */
@Injectable()
export class ExportsService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  /** Media URLs are stored as paths; exports carry full addresses. */
  private absolute(url: string): string {
    if (/^https?:\/\//i.test(url)) return url;
    const base = (this.env.ADMIN_URL ?? "").replace(/\/$/, "");
    return base ? `${base}${url.startsWith("/") ? "" : "/"}${url}` : url;
  }

  async products(storeId: string): Promise<string> {
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { currency: true },
    });
    const money = (v: bigint | null) =>
      v === null ? "" : minorToDecimalString(Number(v), store.currency);
    // Ids first (one cheap query, no includes), then details a batch at a time.
    const productIds = (
      await this.prisma.product.findMany({
        where: { store_id: storeId, deleted_at: null },
        orderBy: [{ created_at: "asc" }, { id: "asc" }],
        take: MAX_PRODUCTS,
        select: { id: true },
      })
    ).map((p) => p.id);
    let csv = toCsv(PRODUCT_COLUMNS, []);
    for (const batch of chunks(productIds, PRODUCT_BATCH)) {
      csv += csvLines(await this.productRows(batch, money));
    }
    return csv;
  }

  /** CSV rows for some products (given in export order), all their variants included. */
  private async productRows(
    productIds: string[],
    money: (v: bigint | null) => string,
  ): Promise<unknown[][]> {
    const products = inOrder(
      productIds,
      await this.prisma.product.findMany({
        where: { id: { in: productIds } },
        include: {
          options: { orderBy: { position: "asc" } },
          media: {
            orderBy: [{ is_primary: "desc" }, { position: "asc" }],
            include: { asset: true },
          },
          categories: { include: { category: true } },
          collections: { include: { collection: true } },
          tags: { include: { tag: true } },
        },
      }),
    );
    // Variants on their own: 200 products can have up to 409,600 of them.
    const variantIds = await this.prisma.productVariant.findMany({
      where: { product_id: { in: productIds }, deleted_at: null },
      orderBy: [{ product_id: "asc" }, { position: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    const variantsOf = new Map<string, Awaited<ReturnType<typeof this.exportVariants>>>();
    for (const batch of chunks(
      variantIds.map((v) => v.id),
      VARIANT_BATCH,
    )) {
      for (const v of await this.exportVariants(batch)) {
        const list = variantsOf.get(v.product_id);
        if (list) list.push(v);
        else variantsOf.set(v.product_id, [v]);
      }
    }
    const rows: unknown[][] = [];
    for (const product of products) {
      const p = { ...product, variants: variantsOf.get(product.id) ?? [] };
      const images = p.media.map((m) => ({
        id: m.media_asset_id,
        src: this.absolute(m.asset.url),
        alt: m.alt_text ?? m.asset.alt_text ?? "",
      }));
      const simple = p.product_type === "simple" || p.options.length === 0;
      const lines = Math.max(p.variants.length, images.length, 1);
      for (let i = 0; i < lines; i++) {
        const v = p.variants[i];
        const img = images[i];
        const first = i === 0;
        const values = v
          ? [...v.option_values]
              .sort((a, b) => a.option_value.option.position - b.option_value.option.position)
              .map((ov) => ov.option_value.value)
          : [];
        const optionCells = [0, 1, 2].flatMap((k) => {
          if (simple) return k === 0 && v ? [first ? "Title" : "", "Default Title"] : ["", ""];
          const opt = p.options[k];
          return [first && opt ? opt.name : "", v && opt ? (values[k] ?? "") : ""];
        });
        const variantImage = v?.media_asset_id
          ? (images.find((m) => m.id === v.media_asset_id)?.src ?? "")
          : "";
        rows.push([
          p.handle,
          first ? p.title : "",
          first ? p.description_html : "",
          first ? (p.vendor ?? "") : "",
          "",
          first ? (p.categories[0]?.category.name ?? "") : "",
          first ? p.tags.map((t) => t.tag.name).join(", ") : "",
          first ? bool(p.status === "active") : "",
          ...optionCells,
          v?.sku ?? "",
          v ? grams(v.weight, v.weight_unit) : "",
          v ? (v.inventory_tracking ? "shopify" : "") : "",
          v ? (v.inventory[0]?.on_hand ?? 0) : "",
          v ? (v.continue_selling ? "continue" : "deny") : "",
          v ? "manual" : "",
          v ? money(v.price_minor) : "",
          v ? money(v.compare_at_minor) : "",
          v ? bool(p.requires_shipping) : "",
          v ? bool(p.taxable) : "",
          v?.barcode ?? "",
          img?.src ?? "",
          img ? i + 1 : "",
          img?.alt ?? "",
          first ? "FALSE" : "",
          first ? (p.seo_title ?? "") : "",
          first ? (p.seo_description ?? "") : "",
          variantImage,
          v ? v.weight_unit : "",
          v ? money(v.cost_minor) : "",
          first ? p.status : "",
          first ? p.collections.map((c) => c.collection.title).join(", ") : "",
        ]);
      }
    }
    return rows;
  }

  /** Variants by id (kept in the given order), with what the product export shows. */
  private async exportVariants(ids: string[]) {
    return inOrder(
      ids,
      await this.prisma.productVariant.findMany({
        where: { id: { in: ids } },
        include: {
          ...variantOptionValues,
          inventory: { where: { location: { is_default: true } } },
        },
      }),
    );
  }

  async customers(storeId: string): Promise<string> {
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { currency: true },
    });
    const customers = await this.prisma.customer.findMany({
      where: { store_id: storeId },
      orderBy: { created_at: "asc" },
      include: { addresses: { orderBy: [{ is_default: "desc" }, { created_at: "asc" }], take: 1 } },
    });
    const stats = await this.prisma.order.groupBy({
      by: ["customer_id"],
      where: {
        store_id: storeId,
        customer_id: { in: customers.map((c) => c.id) },
        canceled_at: null,
      },
      _count: { _all: true },
      _sum: { store_total_minor: true, total_minor: true },
    });
    const byCustomer = new Map(stats.map((s) => [s.customer_id, s]));
    const rows = customers.map((c) => {
      const a = (c.addresses[0]?.address ?? null) as unknown as CommerceAddress | null;
      const s = byCustomer.get(c.id);
      return [
        c.id,
        c.first_name ?? "",
        c.last_name ?? "",
        c.email,
        c.accepts_marketing ? "yes" : "no",
        a?.company ?? "",
        a?.address1 ?? "",
        a?.address2 ?? "",
        a?.city ?? "",
        a?.region ?? "",
        a?.country ?? "",
        a?.postal_code ?? "",
        a?.phone ?? "",
        c.phone ?? "",
        "no",
        minorToDecimalString(
          Number(s?._sum.store_total_minor ?? s?._sum.total_minor ?? 0),
          store.currency,
        ),
        s?._count._all ?? 0,
        c.note ?? "",
        "no",
        c.tags.join(", "),
      ];
    });
    return toCsv(CUSTOMER_COLUMNS, rows);
  }

  async orders(storeId: string, q: Partial<OrderListQuery>): Promise<string> {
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
          { number: term },
          { name: { equals: q.q!, mode: "insensitive" as const } },
          { email: { contains: term, mode: "insensitive" as const } },
        ],
      }),
    };
    const orders = await this.prisma.order.findMany({
      where,
      orderBy: { placed_at: "desc" },
      take: MAX_ORDERS,
      include: {
        items: { orderBy: { created_at: "asc" } },
        payments: { orderBy: { created_at: "desc" }, take: 1 },
        fulfillments: { orderBy: { shipped_at: "asc" }, take: 1 },
        customer: { select: { accepts_marketing: true } },
      },
    });
    const rows: unknown[][] = [];
    for (const o of orders) {
      const money = (v: bigint | number) => minorToDecimalString(Number(v), o.currency);
      const bill = (o.billing_address ?? o.shipping_address) as unknown as CommerceAddress | null;
      const ship = o.shipping_address as unknown as CommerceAddress | null;
      const addr = (a: CommerceAddress | null) =>
        a
          ? [
              [a.first_name, a.last_name].filter(Boolean).join(" "),
              [a.address1, a.address2].filter(Boolean).join(", "),
              a.address1,
              a.address2 ?? "",
              a.company ?? "",
              a.city,
              a.postal_code ?? "",
              a.region ?? "",
              a.country,
              a.phone ?? "",
            ]
          : ["", "", "", "", "", "", "", "", "", ""];
      const discounts = (o.discounts as { code?: string | null; amount_minor?: number }[]) ?? [];
      const method = o.shipping_method as { name?: string } | null;
      const custom = (o.custom_fields as { label?: string; value?: string }[] | null) ?? [];
      const payment = o.payments[0];
      const lines = o.items.length ? o.items : [null];
      lines.forEach((i, idx) => {
        const first = idx === 0;
        const props = (i?.properties as { name: string; value: string }[] | null) ?? [];
        const title = i
          ? i.variant_title && i.variant_title !== "Default"
            ? `${i.product_title} - ${i.variant_title}`
            : i.product_title
          : "";
        rows.push([
          o.name,
          first ? (o.email ?? "") : "",
          first ? o.payment_status : "",
          first && o.payment_status === "paid" ? date(payment?.updated_at) : "",
          first ? o.fulfillment_status : "",
          first ? date(o.fulfillments[0]?.shipped_at) : "",
          first ? (o.customer?.accepts_marketing ? "yes" : "no") : "",
          first ? o.currency : "",
          first ? money(o.subtotal_minor) : "",
          first ? money(o.shipping_minor) : "",
          first ? money(o.tax_minor) : "",
          first ? money(o.total_minor) : "",
          first
            ? discounts
                .map((d) => d.code)
                .filter(Boolean)
                .join(", ")
            : "",
          first ? money(o.discount_minor) : "",
          first ? (method?.name ?? "") : "",
          first ? date(o.placed_at) : "",
          i?.quantity ?? "",
          title,
          i ? money(i.unit_price_minor) : "",
          "",
          i?.sku ?? "",
          i ? "true" : "",
          i ? "true" : "",
          i ? o.fulfillment_status : "",
          ...(first ? addr(bill) : addr(null)),
          ...(first ? addr(ship) : addr(null)),
          "",
          first ? custom.map((c) => `${c.label}: ${c.value}`).join("\n") : "",
          first ? date(o.canceled_at) : "",
          first ? (o.payment_method_label ?? o.payment_method ?? "") : "",
          first ? (payment?.provider_reference ?? "") : "",
          first ? money(o.refunded_minor) : "",
          "",
          first ? o.id : "",
          "",
          "",
          first ? "web" : "",
          i ? money(i.discount_minor) : "",
          first ? (o.tax_label ?? "") : "",
          first ? money(o.tax_minor) : "",
          first ? (o.phone ?? "") : "",
          props.map((p) => `${p.name}: ${p.value}`).join("; "),
        ]);
      });
    }
    return toCsv(ORDER_COLUMNS, rows);
  }

  async inventory(storeId: string): Promise<string> {
    // One row per item and active location, main location first (Shopify's layout).
    const locations = await this.prisma.inventoryLocation.findMany({
      where: { store_id: storeId, status: "active" },
      orderBy: [{ is_default: "desc" }, { created_at: "asc" }],
      select: { id: true, name: true },
    });
    // Ids in export order first, then details in batches (see VARIANT_BATCH).
    const variantIds = (
      await this.prisma.productVariant.findMany({
        where: { store_id: storeId, deleted_at: null, product: { deleted_at: null } },
        orderBy: [{ product: { title: "asc" } }, { position: "asc" }, { id: "asc" }],
        take: MAX_PRODUCTS * 5,
        select: { id: true },
      })
    ).map((v) => v.id);
    let csv = toCsv(INVENTORY_COLUMNS, []);
    for (const batch of chunks(variantIds, VARIANT_BATCH)) {
      const variants = inOrder(
        batch,
        await this.prisma.productVariant.findMany({
          where: { id: { in: batch } },
          include: {
            product: { select: { handle: true, title: true, product_type: true } },
            ...variantOptionValues,
            inventory: { where: { location: { status: "active" } } },
          },
        }),
      );
      csv += csvLines(this.inventoryRows(variants, locations));
    }
    return csv;
  }

  private inventoryRows(
    variants: Prisma.ProductVariantGetPayload<{
      include: {
        product: { select: { handle: true; title: true } };
        option_values: { include: { option_value: { include: { option: true } } } };
        inventory: true;
      };
    }>[],
    locations: { id: string; name: string }[],
  ): unknown[][] {
    return variants.flatMap((v) => {
      const ovs = [...v.option_values].sort(
        (a, b) => a.option_value.option.position - b.option_value.option.position,
      );
      const opts = [0, 1, 2].flatMap((k) => {
        if (!ovs.length) return k === 0 ? ["Title", "Default Title"] : ["", ""];
        const ov = ovs[k];
        return ov ? [ov.option_value.option.name, ov.option_value.value] : ["", ""];
      });
      return locations.map((loc) => {
        const level = v.inventory.find((l) => l.location_id === loc.id);
        const onHand = level?.on_hand ?? 0;
        const held = level?.reserved ?? 0;
        return [
          v.product.handle,
          v.product.title,
          ...opts,
          v.sku ?? "",
          v.hs_code ?? "",
          v.country_of_origin ?? "",
          loc.name,
          0,
          0,
          held,
          onHand - held,
          onHand,
          "",
        ];
      });
    });
  }
}

/** Shopify's "Variant Grams": the weight in whole grams. */
function grams(weight: { toNumber(): number } | null, unit: WeightUnit): string {
  return weight === null ? "0" : String(Math.round(weight.toNumber() * GRAMS_PER[unit]));
}
