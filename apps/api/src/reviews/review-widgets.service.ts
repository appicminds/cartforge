import { HttpStatus, Injectable } from "@nestjs/common";
import type { Prisma } from "@cartforge/database";
import {
  ALL_REVIEWS_TEMPLATE,
  REVIEW_WIDGETS,
  addReviewWidget,
  hasReviewWidget,
  validateTheme,
  type ReviewWidget,
  type ThemeData,
} from "@cartforge/theme-engine";
import { ERROR_CODES, type ReviewWidgetsView } from "@cartforge/types";
import { AuditService } from "@cartforge/server-kit/audit";
import { AppException } from "@cartforge/server-kit/errors";
import { PrismaService } from "@cartforge/server-kit/prisma";
import type { ReviewActor } from "./reviews.service";

const json = (d: ThemeData) => d as unknown as Prisma.InputJsonValue;

/**
 * The Widgets gallery (Settings → Look, docs/APPS.md §6.4): which review widgets the live
 * theme has, and "Add to theme", which puts one in its place in the live theme (its
 * published content and its draft, so it shows straight away and the editor has it too).
 * The All reviews widget also makes the "Reviews" page that shows it.
 */
@Injectable()
export class ReviewWidgetsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async view(storeId: string): Promise<ReviewWidgetsView> {
    const theme = await this.prisma.theme.findFirst({
      where: { store_id: storeId, role: "live" },
      select: { id: true, name: true, live_data: true, data: true },
    });
    const page = await this.reviewsPage(storeId);
    const data = (theme?.live_data ?? theme?.data) as ThemeData | undefined;
    return {
      theme: theme ? { id: theme.id, name: theme.name } : null,
      widgets: REVIEW_WIDGETS.map((key) => ({
        key,
        added: !!data && hasReviewWidget(data, key) && (key !== "all_reviews" || page !== null),
      })),
      page: page && { id: page.id, handle: page.handle, title: page.title },
    };
  }

  async add(storeId: string, widget: ReviewWidget, actor: ReviewActor): Promise<ReviewWidgetsView> {
    await this.prisma.$transaction(async (tx) => {
      // One change at a time per store, like publishing.
      await tx.$queryRaw`SELECT id FROM stores WHERE id = ${storeId}::uuid FOR UPDATE`;
      const theme = await tx.theme.findFirst({ where: { store_id: storeId, role: "live" } });
      if (!theme)
        throw new AppException(
          ERROR_CODES.CONFLICT,
          "Your store has no published theme yet. Publish one in Online store → Themes first.",
          HttpStatus.CONFLICT,
        );
      const draft = addReviewWidget(theme.data as unknown as ThemeData, widget);
      const live = theme.live_data
        ? addReviewWidget(theme.live_data as unknown as ThemeData, widget)
        : null;
      for (const next of [draft, live])
        if (next && validateTheme(JSON.parse(JSON.stringify(next)), true).errors.length)
          throw new AppException(
            ERROR_CODES.CONFLICT,
            widget === "all_reviews"
              ? "Your theme has as many page templates as it can hold. Remove one in the theme editor, then try again."
              : "This widget couldn't be added to your theme. Add it in the theme editor instead.",
            HttpStatus.CONFLICT,
          );
      if (draft || live)
        await tx.theme.update({
          where: { id: theme.id },
          data: {
            ...(draft && { data: json(draft) }),
            ...(live && { live_data: json(live) }),
          },
        });
      if (widget === "all_reviews") await this.ensurePage(tx, storeId, actor);
      await this.audit.recordIn(tx, {
        action: "reviews.widget_added",
        resource_type: "theme",
        resource_id: theme.id,
        store_id: storeId,
        actor_user_id: actor.user_id,
        request_id: actor.request_id,
        metadata: { widget },
      });
    });
    return this.view(storeId);
  }

  /** The page that uses the "reviews" template: the store's own if it made one. */
  private reviewsPage(storeId: string, tx: Prisma.TransactionClient = this.prisma) {
    return tx.page.findFirst({
      where: { store_id: storeId, template_suffix: ALL_REVIEWS_TEMPLATE },
      orderBy: { created_at: "asc" },
      select: { id: true, handle: true, title: true, published: true },
    });
  }

  private async ensurePage(tx: Prisma.TransactionClient, storeId: string, actor: ReviewActor) {
    const existing = await this.reviewsPage(storeId, tx);
    if (existing) {
      if (!existing.published)
        await tx.page.update({ where: { id: existing.id }, data: { published: true } });
      return;
    }
    let handle = "reviews";
    for (let n = 2; await tx.page.findFirst({ where: { store_id: storeId, handle } }); n++)
      handle = `reviews-${n}`;
    const page = await tx.page.create({
      data: {
        store_id: storeId,
        title: "Reviews",
        handle,
        template_suffix: ALL_REVIEWS_TEMPLATE,
        seo_title: "Customer reviews",
      },
    });
    await this.audit.recordIn(tx, {
      action: "page.created",
      resource_type: "page",
      resource_id: page.id,
      store_id: storeId,
      actor_user_id: actor.user_id,
      request_id: actor.request_id,
      metadata: { handle, by: "reviews" },
    });
  }
}
