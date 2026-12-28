import { STOREFRONT_LINKS, type StorefrontLinks } from "@cartforge/server-kit/host";
import { Injectable, Inject } from "@nestjs/common";
import {
  type ReviewEmailKey,
  type ReviewEmailPreview,
  type ReviewEmailView,
} from "@cartforge/types";
import type { ReviewEmailOverride, ReviewsSettings } from "@cartforge/validation";
import { RateLimitService } from "@cartforge/server-kit/rate-limit";
import { AppException } from "@cartforge/server-kit/errors";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { Mailer } from "@cartforge/server-kit/mail/mailer";
import { StoreBrand } from "@cartforge/server-kit/mail/store-brand";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { reviewEmailBrand } from "./review-brand";
import {
  allReviewEmailViews,
  rewardLabel,
  sampleReviewEmail,
  type Rendered,
} from "./review-emails";

/**
 * Settings → Emails (docs/APPS.md §6.2): each email's words and blocks, a preview of the
 * unsaved draft with sample content, and a test send to the signed-in staff member.
 */
@Injectable()
export class ReviewEmailEditorService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly extensions: ExtensionsService,
    private readonly mailer: Mailer,
    private readonly brands: StoreBrand,
    @Inject(STOREFRONT_LINKS) private readonly domains: StorefrontLinks,
    private readonly limits: RateLimitService,
  ) {}

  private async settings(storeId: string) {
    return (await this.extensions.settingsOf(storeId, "reviews")) as ReviewsSettings;
  }

  async list(storeId: string): Promise<ReviewEmailView[]> {
    return allReviewEmailViews(await this.settings(storeId));
  }

  private async render(
    storeId: string,
    key: ReviewEmailKey,
    draft: ReviewEmailOverride,
  ): Promise<Rendered> {
    const s = await this.settings(storeId);
    const merged = { ...s, emails: { ...s.emails, [key]: draft } };
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: storeId },
      select: { name: true, currency: true },
    });
    const [product, shop, brand] = await Promise.all([
      this.prisma.product.findFirst({
        where: { store_id: storeId, status: "active" },
        orderBy: { created_at: "desc" },
        select: { title: true },
      }),
      this.domains.storefrontLink(storeId, "/"),
      this.brands.of(storeId, store.name),
    ]);
    return sampleReviewEmail(key, merged, reviewEmailBrand(brand, s), {
      storeName: store.name,
      shop: shop ?? "https://example.com/",
      admin: shop ?? "https://example.com/",
      discount: rewardLabel(s, store.currency),
      product: product?.title ?? "Linen cushion cover",
    });
  }

  async preview(
    storeId: string,
    key: ReviewEmailKey,
    draft: ReviewEmailOverride,
  ): Promise<ReviewEmailPreview> {
    const r = await this.render(storeId, key, draft);
    return { subject: r.subject, html: r.html };
  }

  /** Sends the draft, with sample content and "[Test]" in the subject, to the staff member. */
  async test(
    storeId: string,
    key: ReviewEmailKey,
    draft: ReviewEmailOverride,
    to: string,
  ): Promise<{ to: string }> {
    await this.limits.hit(`review-email-test:${storeId}`, 10, 3600);
    if (!this.mailer.enabled)
      throw AppException.conflict("Email isn't set up, so test emails can't be sent.");
    const r = await this.render(storeId, key, draft);
    const ok = await this.mailer.send({
      to,
      subject: `[Test] ${r.subject}`,
      html: r.html,
      text: r.text,
    });
    if (!ok) throw AppException.conflict("The test email couldn't be sent. Try again in a minute.");
    return { to };
  }
}
