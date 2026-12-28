import { HttpStatus, Injectable } from "@nestjs/common";
import { ERROR_CODES } from "@cartforge/types";
import { readAppSettings, type ReviewsSettings } from "@cartforge/validation";
import { AuditService } from "@cartforge/server-kit/audit";
import { AppException } from "@cartforge/server-kit/errors";
import { renderEmail } from "@cartforge/server-kit/mail/layout";
import { Mailer } from "@cartforge/server-kit/mail/mailer";
import { StoreBrand } from "@cartforge/server-kit/mail/store-brand";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { reviewEmailBrand } from "./review-brand";
import type { ReviewActor } from "./reviews.service";

/** One private reply per review per this long (a double click doesn't send two). */
const MIN_GAP_MS = 60_000;

/**
 * Reply privately (docs/APPS.md §6.4): an email from the store to the reviewer about
 * their review. Never shown on the site; the text isn't kept on the review, only when
 * it was sent. Replies go to the store's contact email.
 */
@Injectable()
export class ReviewPrivateReplyService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly brands: StoreBrand,
    private readonly audit: AuditService,
  ) {}

  async send(id: string, message: string, actor: ReviewActor): Promise<{ sent_at: string }> {
    const storeId = actor.store_id;
    const r = await this.prisma.review.findFirst({
      where: { id, store_id: storeId },
      select: {
        id: true,
        title: true,
        body: true,
        rating: true,
        author_name: true,
        author_email: true,
        private_replied_at: true,
        product: { select: { title: true } },
      },
    });
    if (!r) throw AppException.notFound("Review");
    if (!r.author_email)
      throw AppException.conflict("This review has no email address to reply to.");
    const now = new Date();
    if (r.private_replied_at && now.getTime() - r.private_replied_at.getTime() < MIN_GAP_MS)
      throw new AppException(
        ERROR_CODES.RATE_LIMITED,
        "You just replied to this review. Try again in a minute.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const [store, app] = await Promise.all([
      this.prisma.store.findUniqueOrThrow({
        where: { id: storeId },
        select: { name: true, contact_email: true },
      }),
      this.prisma.storeApp.findFirst({
        where: { store_id: storeId, app_key: "reviews", status: "installed" },
        select: { settings: true },
      }),
    ]);
    const settings = readAppSettings("reviews", app?.settings ?? {}) as ReviewsSettings;
    const quote = [r.title, r.body].filter(Boolean).join("\n").slice(0, 400);
    const first = r.author_name.split(" ")[0];
    const sent = await this.mailer.send({
      to: r.author_email,
      fromName: store.name,
      replyTo: store.contact_email ?? undefined,
      subject: `${store.name} replied to your review`,
      ...renderEmail({
        brand: reviewEmailBrand(await this.brands.of(storeId, store.name), settings),
        preheader: message.slice(0, 120),
        heading: "A reply to your review",
        paragraphs: [`Hi ${first},`, ...message.split(/\n{2,}/)],
        ...(quote && {
          note: { title: `Your review of ${r.product.title}`, body: quote },
        }),
        after: store.contact_email ? ["You can answer by replying to this email."] : undefined,
        footer: `You're getting this email because you reviewed a product from ${store.name}.`,
      }),
    });
    if (!sent) throw AppException.conflict("Email isn't set up, so the reply wasn't sent.");
    await this.prisma.review.update({ where: { id }, data: { private_replied_at: now } });
    await this.audit.record({
      action: "review.private_reply",
      resource_type: "review",
      resource_id: id,
      store_id: storeId,
      actor_user_id: actor.user_id,
      metadata: { length: message.length },
      request_id: actor.request_id,
    });
    return { sent_at: now.toISOString() };
  }
}
