import { Inject, Injectable } from "@nestjs/common";
import { API_ENV, type ApiEnv } from "../config/env";
import { PrismaService } from "../prisma/prisma.service";
import type { EmailBrand } from "./layout";

/** Logo formats every email app shows (Gmail and Outlook block SVG). */
const EMAIL_SAFE = new Set(["image/png", "image/jpeg", "image/gif"]);

/**
 * How a store appears at the top of its emails: the logo from its live theme's
 * header when there is one email apps can show, otherwise its name.
 */
@Injectable()
export class StoreBrand {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async of(storeId: string, name: string): Promise<EmailBrand> {
    try {
      const theme = await this.prisma.theme.findFirst({
        where: { store_id: storeId, role: "live" },
        select: { live_data: true, data: true },
      });
      const data = (theme?.live_data ?? theme?.data) as {
        groups?: { header?: { type?: string; settings?: Record<string, unknown> }[] };
      } | null;
      const header = data?.groups?.header?.find((s) => s.type === "header");
      const logoId = header?.settings?.logo;
      if (typeof logoId !== "string" || !logoId) return { kind: "store", name };
      const asset = await this.prisma.mediaAsset.findFirst({
        where: { id: logoId, store_id: storeId },
        include: { derivatives: true },
      });
      if (!asset) return { kind: "store", name };
      // The original when email apps can show it; otherwise a resized copy in a safe format.
      const url = EMAIL_SAFE.has(asset.mime_type)
        ? asset.url
        : asset.derivatives.find((d) => EMAIL_SAFE.has(d.mime_type))?.url;
      if (!url) return { kind: "store", name };
      const width = Math.min(200, Math.max(60, Number(header?.settings?.logo_width) || 140));
      return { kind: "store", name, logo: { url: this.absolute(url), width } };
    } catch {
      return { kind: "store", name };
    }
  }

  /** Images stored on the server have site-relative addresses; emails need full ones. */
  private absolute(url: string): string {
    if (/^https?:\/\//.test(url)) return url;
    const base = (this.env.ADMIN_URL ?? this.env.ADMIN_ORIGIN[0]!).replace(/\/+$/, "");
    return `${base}${url.startsWith("/") ? "" : "/"}${url}`;
  }
}
