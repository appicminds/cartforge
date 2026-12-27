import { Inject, Injectable } from "@nestjs/common";
import type { WishlistEmailKind, WishlistEmailPreview } from "@cartforge/types";
import type { WishlistEmailOverride, WishlistSettings } from "@cartforge/validation";
import { RateLimitService } from "@cartforge/server-kit/rate-limit";
import { AppException } from "@cartforge/server-kit/errors";
import { formatMoney } from "@cartforge/server-kit/money";
import { ExtensionsService, type ExtensionActor } from "@cartforge/server-kit/extensions";
import { Mailer } from "@cartforge/server-kit/mail/mailer";
import { STOREFRONT_LINKS, type StorefrontLinks } from "@cartforge/server-kit/host";
import { StoreBrand } from "@cartforge/server-kit/mail/store-brand";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { sampleWishlistEmail, type Rendered } from "./wishlist-emails";
import { variantLabel } from "./wishlist-stock";

/**
 * Apps → Wishlist → Emails: a preview of one email's unsaved words with sample content,
 * and a test send to the signed-in staff member. The same composers as real sends.
 */
@Injectable()
export class WishlistEmailEditorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly extensions: ExtensionsService,
    private readonly mailer: Mailer,
    private readonly brands: StoreBrand,
    @Inject(STOREFRONT_LINKS) private readonly domains: StorefrontLinks,
    private readonly limits: RateLimitService,
  ) {}

  private async render(
    storeId: string,
    kind: WishlistEmailKind,
    draft: WishlistEmailOverride,
  ): Promise<Rendered> {
    const s = (await this.extensions.settingsOf(storeId, "wishlist")) as WishlistSettings;
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { name: true, currency: true },
    });
    // The store's own newest product, so the preview looks like the store; the shopper
    // in it is always a made-up sample.
    const product = await this.prisma.product.findFirst({
      where: { store_id: storeId, status: "active", deleted_at: null },
      orderBy: { created_at: "desc" },
      select: {
        id: true,
        title: true,
        variants: {
          where: { deleted_at: null },
          orderBy: { position: "asc" },
          take: 2,
          select: { id: true, title: true, price_minor: true },
        },
      },
    });
    const variant = product?.variants[product.variants.length > 1 ? 1 : 0];
    const [shop, brand, pics] = await Promise.all([
      this.domains.storefrontLink(storeId, "/"),
      this.brands.of(storeId, store.name),
      product
        ? this.brands.itemImages(storeId, [
            { id: "sample", product_id: product.id, variant_id: variant?.id ?? null },
          ])
        : Promise.resolve(new Map<string, string>()),
    ]);
    const minor = variant?.price_minor ?? 6800n;
    const money = (m: bigint) => formatMoney(m, store.currency);
    return sampleWishlistEmail(
      kind,
      brand,
      { ...s.emails, [kind]: draft },
      {
        storeName: store.name,
        shop: shop ?? "https://example.com/",
        product: product?.title ?? "Black linen dress",
        variant: product ? variantLabel(variant?.title ?? "") : "M",
        price: money(minor),
        was: money((minor * 100n) / BigInt(100 - s.price_drop_percent)),
        left: s.low_stock_at,
        image: pics.get("sample"),
      },
    );
  }

  async preview(
    storeId: string,
    kind: WishlistEmailKind,
    draft: WishlistEmailOverride,
  ): Promise<WishlistEmailPreview> {
    const r = await this.render(storeId, kind, draft);
    return { subject: r.subject, html: r.html };
  }

  /**
   * Sends the draft, with sample content and "[Test]" in the subject, to the staff
   * member, and ticks "Send yourself a test email" in Getting started.
   */
  async test(
    actor: ExtensionActor,
    kind: WishlistEmailKind,
    draft: WishlistEmailOverride,
    to: string,
  ): Promise<{ to: string }> {
    await this.limits.hit(`wishlist-email-test:${actor.store_id}`, 10, 3600);
    if (!this.mailer.enabled)
      throw AppException.conflict("Email isn't set up, so test emails can't be sent.");
    const r = await this.render(actor.store_id, kind, draft);
    const ok = await this.mailer.send({
      to,
      subject: `[Test] ${r.subject}`,
      html: r.html,
      text: r.text,
    });
    if (!ok) throw AppException.conflict("The test email couldn't be sent. Try again in a minute.");
    const s = (await this.extensions.settingsOf(actor.store_id, "wishlist")) as WishlistSettings;
    if (!s.setup_done.includes("test_email"))
      await this.extensions.updateSettings(
        "wishlist",
        { setup_done: [...s.setup_done, "test_email"] },
        actor,
      );
    return { to };
  }
}
