import { STOREFRONT_LINKS, type StorefrontLinks } from "@cartforge/server-kit/host";
import { Inject, Injectable, Logger } from "@nestjs/common";
import { readAppSettings, type ReviewsSettings } from "@cartforge/validation";
import { API_ENV, type ApiEnv } from "@cartforge/server-kit/config";
import { Mailer } from "@cartforge/server-kit/mail/mailer";
import { StoreBrand } from "@cartforge/server-kit/mail/store-brand";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { reviewEmailBrand } from "./review-brand";
import {
  newQuestionEmail,
  newReviewEmail,
  questionAnsweredEmail,
  replyEmail,
  weeklySummaryEmail,
} from "./review-emails";

const DAY = 86_400_000;

/** The Monday (YYYY-MM-DD) of the week `at` falls in, in the store's time zone. */
export function weekOf(at: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  const local = Date.UTC(Number(get("year")), Number(get("month")) - 1, Number(get("day")));
  const back = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday"));
  return new Date(local - back * DAY).toISOString().slice(0, 10);
}

/**
 * Review emails that aren't requests (docs/APPS.md §6.2): the customer's "reply to your
 * review", and the store's new-review email and weekly summary. Failures are logged and
 * never break what triggered them.
 */
@Injectable()
export class ReviewNotificationsService {
  private readonly logger = new Logger(ReviewNotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: Mailer,
    private readonly brands: StoreBrand,
    @Inject(STOREFRONT_LINKS) private readonly domains: StorefrontLinks,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  private async settings(storeId: string): Promise<ReviewsSettings | null> {
    const app = await this.prisma.storeApp.findFirst({
      where: { store_id: storeId, app_key: "reviews", status: "installed" },
      select: { settings: true },
    });
    return app ? (readAppSettings("reviews", app.settings ?? {}) as ReviewsSettings) : null;
  }

  /** Where the store's own emails go: the chosen addresses, else the contact email. */
  static recipients(s: ReviewsSettings, contact: string | null): string[] {
    return s.notify_emails.length ? s.notify_emails : contact ? [contact] : [];
  }

  private adminLink(path: string): string {
    return `${(this.env.ADMIN_URL ?? this.env.ADMIN_ORIGIN[0]!).replace(/\/+$/, "")}${path}`;
  }

  /** The store replied publicly for the first time: tell the reviewer (if they can be told). */
  async replied(storeId: string, reviewId: string): Promise<boolean> {
    try {
      const [s, r] = await Promise.all([
        this.settings(storeId),
        this.prisma.review.findFirst({
          where: { id: reviewId, store_id: storeId, status: "published" },
          select: {
            author_name: true,
            author_email: true,
            title: true,
            body: true,
            reply_body: true,
            product: { select: { title: true, handle: true } },
            store: { select: { name: true, contact_email: true } },
          },
        }),
      ]);
      if (!s || !r?.author_email || !r.reply_body) return false;
      const unsubscribed = await this.prisma.reviewUnsubscribe.findFirst({
        where: { store_id: storeId, email: r.author_email.toLowerCase() },
        select: { id: true },
      });
      if (unsubscribed) return false;
      const [brand, link] = await Promise.all([
        this.brands.of(storeId, r.store.name),
        this.domains.storefrontLink(storeId, `/products/${r.product.handle}#reviews`),
      ]);
      const mail = replyEmail(s, reviewEmailBrand(brand, s), {
        storeName: r.store.name,
        firstName: r.author_name.split(" ")[0] ?? null,
        product: r.product.title,
        reply: r.reply_body,
        quote: [r.title, r.body].filter(Boolean).join(" · ").slice(0, 300),
        link,
      });
      return await this.mailer.send({
        to: r.author_email,
        fromName: r.store.name,
        replyTo: r.store.contact_email ?? undefined,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      });
    } catch (err) {
      this.logger.error(`Reply email failed: ${(err as Error).message}`);
      return false;
    }
  }

  /** A shopper wrote a review: tell the store, when its new-review email is on. */
  async newReview(storeId: string, reviewId: string): Promise<number> {
    try {
      const s = await this.settings(storeId);
      if (!s?.new_review_digest) return 0;
      const r = await this.prisma.review.findFirst({
        where: { id: reviewId, store_id: storeId },
        select: {
          id: true,
          rating: true,
          title: true,
          body: true,
          author_name: true,
          status: true,
          verified: true,
          _count: { select: { media: true } },
          product: { select: { title: true } },
          store: { select: { name: true, contact_email: true } },
        },
      });
      if (!r || r.status === "spam") return 0;
      const to = ReviewNotificationsService.recipients(s, r.store.contact_email);
      if (!to.length) return 0;
      const brand = await this.brands.of(storeId, r.store.name);
      const mail = newReviewEmail(s, reviewEmailBrand(brand, s), {
        storeName: r.store.name,
        product: r.product.title,
        rating: r.rating,
        author: r.author_name,
        title: r.title,
        body: r.body,
        pending: r.status === "pending",
        open: this.adminLink(`/admin/apps/reviews/reviews?review=${r.id}`),
        verified: r.verified,
        media: r._count.media,
      });
      let n = 0;
      for (const address of to)
        if (
          await this.mailer.send({
            to: address,
            subject: mail.subject,
            html: mail.html,
            text: mail.text,
          })
        )
          n++;
      return n;
    } catch (err) {
      this.logger.error(`New review email failed: ${(err as Error).message}`);
      return 0;
    }
  }

  /**
   * A question was answered for the first time: email the asker the answer, once. Returns
   * whether it went out; the caller marks the question so it is never sent twice.
   */
  async questionAnswered(storeId: string, questionId: string): Promise<boolean> {
    try {
      const [s, q] = await Promise.all([
        this.settings(storeId),
        this.prisma.productQuestion.findFirst({
          where: { id: questionId, store_id: storeId, status: "answered" },
          select: {
            asker_name: true,
            asker_email: true,
            body: true,
            answer: true,
            product: { select: { title: true, handle: true } },
            store: { select: { name: true, contact_email: true } },
          },
        }),
      ]);
      if (!s || !q?.asker_email || !q.answer) return false;
      const unsubscribed = await this.prisma.reviewUnsubscribe.findFirst({
        where: { store_id: storeId, email: q.asker_email.toLowerCase() },
        select: { id: true },
      });
      if (unsubscribed) return false;
      const [brand, link] = await Promise.all([
        this.brands.of(storeId, q.store.name),
        this.domains.storefrontLink(storeId, `/products/${q.product.handle}#questions`),
      ]);
      const mail = questionAnsweredEmail(s, reviewEmailBrand(brand, s), {
        storeName: q.store.name,
        firstName: q.asker_name.split(" ")[0] ?? null,
        product: q.product.title,
        question: q.body,
        answer: q.answer,
        link,
      });
      return await this.mailer.send({
        to: q.asker_email,
        fromName: q.store.name,
        replyTo: q.store.contact_email ?? undefined,
        subject: mail.subject,
        html: mail.html,
        text: mail.text,
      });
    } catch (err) {
      this.logger.error(`Question answer email failed: ${(err as Error).message}`);
      return false;
    }
  }

  /** A shopper asked a question: tell the store, when its new-question email is on. */
  async newQuestion(storeId: string, questionId: string): Promise<number> {
    try {
      const s = await this.settings(storeId);
      if (!s?.new_question_alert) return 0;
      const q = await this.prisma.productQuestion.findFirst({
        where: { id: questionId, store_id: storeId },
        select: {
          id: true,
          body: true,
          asker_name: true,
          product: { select: { title: true } },
          store: { select: { name: true, contact_email: true } },
        },
      });
      if (!q) return 0;
      const to = ReviewNotificationsService.recipients(s, q.store.contact_email);
      if (!to.length) return 0;
      const brand = await this.brands.of(storeId, q.store.name);
      const mail = newQuestionEmail(s, reviewEmailBrand(brand, s), {
        storeName: q.store.name,
        product: q.product.title,
        asker: q.asker_name,
        question: q.body,
        open: this.adminLink(`/admin/apps/reviews/questions?question=${q.id}`),
      });
      let n = 0;
      for (const address of to)
        if (
          await this.mailer.send({
            to: address,
            subject: mail.subject,
            html: mail.html,
            text: mail.text,
          })
        )
          n++;
      return n;
    } catch (err) {
      this.logger.error(`New question email failed: ${(err as Error).message}`);
      return 0;
    }
  }

  /**
   * Monday summaries (from the hourly/daily cron): once per store per week, in the store's
   * time zone, covering the last 7 days. Quiet weeks (nothing sent, no reviews) are skipped.
   */
  async weekly(now = new Date(), onlyStoreId?: string): Promise<number> {
    const apps = await this.prisma.storeApp.findMany({
      where: {
        app_key: "reviews",
        status: "installed",
        ...(onlyStoreId && { store_id: onlyStoreId }),
      },
      select: {
        id: true,
        settings: true,
        store: { select: { id: true, name: true, contact_email: true, timezone: true } },
      },
    });
    let sent = 0;
    for (const app of apps) {
      try {
        const s = readAppSettings("reviews", app.settings ?? {}) as ReviewsSettings;
        const week = weekOf(now, app.store.timezone);
        if (!s.weekly_summary || s.weekly_summary_week === week) continue;
        const to = ReviewNotificationsService.recipients(s, app.store.contact_email);
        // Claim the week first, so overlapping cron runs send it once.
        const claimed = await this.prisma.$executeRaw`
          UPDATE store_apps
          SET settings = jsonb_set(COALESCE(settings, '{}'::jsonb), '{weekly_summary_week}', to_jsonb(${week}::text))
          WHERE id = ${app.id}::uuid
            AND COALESCE(settings->>'weekly_summary_week', '') <> ${week}`;
        if (!claimed || !to.length) continue;
        const storeId = app.store.id;
        const since = new Date(now.getTime() - 7 * DAY);
        const [requests, reminders, clicks, reviews, pending] = await Promise.all([
          this.prisma.reviewRequest.count({
            where: { store_id: storeId, sent_at: { gte: since, lt: now } },
          }),
          this.prisma.reviewRequest.count({
            where: { store_id: storeId, reminder_sent_at: { gte: since, lt: now } },
          }),
          this.prisma.reviewEmailEvent.count({
            where: { store_id: storeId, kind: "clicked", created_at: { gte: since, lt: now } },
          }),
          this.prisma.review.aggregate({
            where: {
              store_id: storeId,
              created_at: { gte: since, lt: now },
              source: { not: "import" },
              status: { not: "spam" },
            },
            _count: true,
            _avg: { rating: true },
          }),
          this.prisma.review.count({ where: { store_id: storeId, status: "pending" } }),
        ]);
        if (!requests && !reminders && !reviews._count) continue;
        const brand = await this.brands.of(storeId, app.store.name);
        const mail = weeklySummaryEmail(s, reviewEmailBrand(brand, s), {
          storeName: app.store.name,
          collected: reviews._count,
          average: reviews._avg.rating,
          sent: requests + reminders,
          clicks,
          pending,
          open: this.adminLink("/admin/apps/reviews/dashboard"),
        });
        for (const address of to)
          if (
            await this.mailer.send({
              to: address,
              subject: mail.subject,
              html: mail.html,
              text: mail.text,
            })
          )
            sent++;
      } catch (err) {
        this.logger.error(`Weekly summary failed: ${(err as Error).message}`);
      }
    }
    return sent;
  }
}
