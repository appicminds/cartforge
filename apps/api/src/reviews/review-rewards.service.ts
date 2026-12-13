import { randomBytes } from "node:crypto";
import { Injectable, Logger } from "@nestjs/common";
import { Prisma } from "@cartforge/database";
import { readAppSettings, type ReviewsSettings } from "@cartforge/validation";
import { renderEmail } from "../mail/layout";
import { Mailer } from "../mail/mailer";
import { StoreBrand } from "../mail/store-brand";
import { reviewEmailBrand } from "./review-brand";
import { formatMoney } from "../common/money";
import { DomainsService } from "../platform/domains.service";
import { PrismaService } from "../prisma/prisma.service";

/** One code per address per this many days, however many photo reviews they write. */
const PER_EMAIL_DAYS = 30;
const DAY = 86_400_000;
/** No 0/O or 1/I: codes are read off phones and typed in by hand. */
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function code(): string {
  const bytes = randomBytes(8);
  return `THANKS-${[...bytes].map((b) => ALPHABET[b % ALPHABET.length]).join("")}`;
}

/**
 * Reviews app thank-you discount (docs/APPS.md §3.1): after a review with photos or a video is
 * published, its writer gets a one-use code for their next order, by email. Never
 * depends on the rating. Runs after the publishing transaction and never fails it.
 */
@Injectable()
export class ReviewRewardsService {
  private readonly logger = new Logger(ReviewRewardsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly brands: StoreBrand,
    private readonly domains: DomainsService,
  ) {}

  /** Call with reviews that may just have been published; the rest are ignored. */
  async afterPublish(storeId: string, reviewIds: string[]): Promise<void> {
    if (!reviewIds.length) return;
    try {
      const app = await this.prisma.storeApp.findFirst({
        where: { store_id: storeId, app_key: "reviews", status: "installed" },
        select: { settings: true },
      });
      if (!app) return;
      const s = readAppSettings("reviews", app.settings) as ReviewsSettings;
      if (!s.thank_you_enabled) return;
      const rows = await this.prisma.review.findMany({
        where: {
          id: { in: reviewIds },
          store_id: storeId,
          status: "published",
          reward_discount_id: null,
          author_email: { not: null },
          source: { in: ["email_request", "storefront"] },
          ...(s.thank_you_verified_only && { verified: true }),
          media: { some: {} },
        },
        select: { id: true, author_email: true, author_name: true },
      });
      for (const r of rows) await this.reward(storeId, r as typeof r & { author_email: string }, s);
    } catch (err) {
      this.logger.error(`Thank-you discount failed: ${(err as Error).message}`);
    }
  }

  private async reward(
    storeId: string,
    r: { id: string; author_email: string; author_name: string },
    s: ReviewsSettings,
  ): Promise<void> {
    const now = new Date();
    const store = await this.prisma.store.findUnique({
      where: { id: storeId },
      select: { name: true, contact_email: true, currency: true },
    });
    if (!store) return;
    const fixed = s.thank_you_type === "fixed";
    const off = fixed
      ? formatMoney(s.thank_you_fixed_minor, store.currency)
      : `${s.thank_you_percent}%`;

    // Claim the review and create its code in one go, so it is sent at most once.
    const discount = await this.prisma.$transaction(async (tx) => {
      const earlier = await tx.review.findMany({
        where: {
          store_id: storeId,
          author_email: r.author_email,
          reward_discount_id: { not: null },
        },
        select: { reward_discount_id: true },
      });
      const recent = earlier.length
        ? await tx.discount.count({
            where: {
              id: { in: earlier.map((e) => e.reward_discount_id!) },
              created_at: { gte: new Date(now.getTime() - PER_EMAIL_DAYS * DAY) },
            },
          })
        : 0;
      if (recent) return null;
      for (let attempt = 0; attempt < 5; attempt++) {
        try {
          const d = await tx.discount.create({
            data: {
              store_id: storeId,
              title: `Thank-you for a review (${r.author_name})`.slice(0, 120),
              method: "code",
              code: code(),
              kind: "order",
              value_type: fixed ? "fixed" : "percent",
              value: BigInt(fixed ? s.thank_you_fixed_minor : s.thank_you_percent * 100),
              target: { all: true, product_ids: [], collection_ids: [] },
              ends_at: new Date(now.getTime() + s.thank_you_valid_days * DAY),
              usage_limit: 1,
              once_per_customer: true,
            },
          });
          const claimed = await tx.review.updateMany({
            where: { id: r.id, reward_discount_id: null },
            data: { reward_discount_id: d.id },
          });
          if (!claimed.count) throw new Error("already rewarded");
          return d;
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") continue;
          throw err;
        }
      }
      return null;
    });
    if (!discount?.code) return;

    const shop = (await this.domains.storefrontLink(storeId, "/")) ?? undefined;
    const ends = discount.ends_at!.toLocaleDateString("en-GB", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    await this.mailer.send({
      to: r.author_email,
      fromName: store.name,
      replyTo: store.contact_email ?? undefined,
      subject: `A thank-you from ${store.name}: ${off} off your next order`,
      ...renderEmail({
        brand: reviewEmailBrand(await this.brands.of(storeId, store.name), s),
        preheader: `Your code for ${off} off: ${discount.code}`,
        heading: "Thank you for your review",
        paragraphs: [
          `Your review is now live and helps other shoppers choose. As a thank-you, here is ${off} off your next order.`,
        ],
        note: {
          title: "Your code",
          body: `${discount.code}\nUse it once at checkout before ${ends}.`,
        },
        ...(shop && { button: { label: "Shop now", url: shop } }),
      }),
    });
  }
}
