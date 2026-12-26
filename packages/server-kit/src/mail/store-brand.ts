import { Inject, Injectable } from "@nestjs/common";
import { API_ENV, type ApiEnv } from "../config/env.js";
import { PrismaService } from "../prisma/prisma.service.js";
import type { EmailBrand } from "./layout.js";

/** Formats every email app shows (Gmail and Outlook block SVG; some Outlooks skip WebP). */
const EMAIL_SAFE = new Set(["image/png", "image/jpeg", "image/gif"]);
const HEX = /^#[0-9a-f]{6}$/i;

type Asset = {
  url: string;
  mime_type: string;
  derivatives: { name: string; url: string; mime_type: string }[];
};

/**
 * How a store looks in its emails, taken from its live theme: logo (header),
 * button colors and corner radius (first color scheme, Buttons settings), plus
 * its website address and contact email for the footer. Falls back to the
 * store's name and ShopsYard's neutral style for anything missing.
 */
@Injectable()
export class StoreBrand {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async of(storeId: string, name: string): Promise<EmailBrand> {
    const brand: EmailBrand = { kind: "store", name };
    try {
      const [theme, store, domain] = await Promise.all([
        this.prisma.theme.findFirst({
          where: { store_id: storeId, role: "live" },
          select: { live_data: true, data: true },
        }),
        this.prisma.store.findUnique({ where: { id: storeId }, select: { contact_email: true } }),
        this.prisma.storeDomain.findFirst({
          where: { store_id: storeId, is_primary: true, status: "active" },
          select: { hostname: true },
        }),
      ]);
      if (store?.contact_email) brand.contact = store.contact_email;
      if (domain) brand.url = `https://${domain.hostname}`;

      const data = (theme?.live_data ?? theme?.data) as {
        settings?: Record<string, unknown>;
        color_schemes?: { accent?: string; accent_text?: string }[];
        groups?: { header?: { type?: string; settings?: Record<string, unknown> }[] };
      } | null;
      const scheme = data?.color_schemes?.[0];
      if (scheme?.accent && HEX.test(scheme.accent)) brand.color = scheme.accent;
      if (scheme?.accent_text && HEX.test(scheme.accent_text)) brand.colorText = scheme.accent_text;
      const radius = Number(data?.settings?.button_radius);
      if (Number.isFinite(radius)) brand.radius = Math.min(40, Math.max(0, radius));

      const header = data?.groups?.header?.find((s) => s.type === "header");
      const logoId = header?.settings?.logo;
      if (typeof logoId === "string" && logoId) {
        const asset = await this.prisma.mediaAsset.findFirst({
          where: { id: logoId, store_id: storeId },
          include: { derivatives: true },
        });
        // Logos must be crisp and render everywhere: PNG/JPEG/GIF only.
        const url = asset
          ? EMAIL_SAFE.has(asset.mime_type)
            ? asset.url
            : asset.derivatives.find((d) => EMAIL_SAFE.has(d.mime_type))?.url
          : undefined;
        if (url) {
          const width = Math.min(200, Math.max(60, Number(header?.settings?.logo_width) || 140));
          brand.logo = { url: this.absolute(url), width };
        }
      }
    } catch {
      // Branding is decoration: an email still goes out without it.
    }
    return brand;
  }

  /**
   * A small picture per ordered item, keyed by order item id: the variant's
   * image, else the product's primary image. Items without one are left out.
   */
  async itemImages(
    storeId: string,
    items: { id: string; product_id: string | null; variant_id: string | null }[],
  ): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    try {
      const variantIds = items.map((i) => i.variant_id).filter((x): x is string => !!x);
      const productIds = items.map((i) => i.product_id).filter((x): x is string => !!x);
      const [variants, primaries] = await Promise.all([
        this.prisma.productVariant.findMany({
          where: { store_id: storeId, id: { in: variantIds }, media_asset_id: { not: null } },
          select: { id: true, media_asset_id: true },
        }),
        this.prisma.productMedia.findMany({
          where: { store_id: storeId, product_id: { in: productIds } },
          orderBy: [{ is_primary: "desc" }, { position: "asc" }],
          select: { product_id: true, media_asset_id: true },
        }),
      ]);
      const variantAsset = new Map(variants.map((v) => [v.id, v.media_asset_id!]));
      const productAsset = new Map<string, string>();
      for (const m of primaries)
        if (!productAsset.has(m.product_id)) productAsset.set(m.product_id, m.media_asset_id);
      const assetIds = [...new Set([...variantAsset.values(), ...productAsset.values()])];
      if (!assetIds.length) return out;
      const assets = await this.prisma.mediaAsset.findMany({
        where: { store_id: storeId, id: { in: assetIds } },
        include: { derivatives: true },
      });
      const byId = new Map(assets.map((a) => [a.id, a]));
      for (const i of items) {
        const assetId =
          (i.variant_id && variantAsset.get(i.variant_id)) ||
          (i.product_id && productAsset.get(i.product_id));
        const a = assetId ? byId.get(assetId) : undefined;
        const url = a ? this.thumbnail(a) : undefined;
        if (url) out.set(i.id, url);
      }
    } catch {
      // Pictures are optional in emails.
    }
    return out;
  }

  /** JPEG/PNG originals show everywhere; otherwise the small copy. */
  private thumbnail(a: Asset): string | undefined {
    if (a.mime_type.startsWith("video/")) {
      const poster = a.derivatives.find((d) => d.name === "poster" || d.name === "thumb");
      return poster ? this.absolute(poster.url) : undefined;
    }
    if (EMAIL_SAFE.has(a.mime_type)) return this.absolute(a.url);
    const small = a.derivatives.find((d) => d.name === "thumb") ?? a.derivatives[0];
    return small ? this.absolute(small.url) : undefined;
  }

  /** Images stored on the server have site-relative addresses; emails need full ones. */
  private absolute(url: string): string {
    if (/^https?:\/\//.test(url)) return url;
    const base = (this.env.ADMIN_URL ?? this.env.ADMIN_ORIGIN[0]!).replace(/\/+$/, "");
    return `${base}${url.startsWith("/") ? "" : "/"}${url}`;
  }
}
