import { HttpStatus, Injectable } from "@nestjs/common";
import type { Prisma, ReviewAttribute } from "@cartforge/database";
import { ERROR_CODES, REVIEW_ATTRIBUTE_MAX, type ReviewAttributeView } from "@cartforge/types";
import {
  reviewAttributeLabelIssues,
  type ReviewAttributeCreateInput,
  type ReviewAttributeOrderInput,
  type ReviewAttributeUpdateInput,
} from "@cartforge/validation";
import { AuditService } from "@cartforge/server-kit/audit";
import { AppException } from "@cartforge/server-kit/errors";
import { PrismaService } from "@cartforge/server-kit/prisma";
import type { ReviewActor } from "./reviews.service";

type Tx = Prisma.TransactionClient;

/**
 * Settings → Collecting → Extra questions (docs/APPS.md §6.11): up to 10 questions on
 * the review form, each yes or no ("Would you recommend it?", at most one), a scale of
 * five named points, or one choice. Each asks about every product or chosen ones.
 */
@Injectable()
export class ReviewAttributesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private notFound() {
    return AppException.notFound("Question");
  }

  async list(
    storeId: string,
    db: Tx | PrismaService = this.prisma,
  ): Promise<ReviewAttributeView[]> {
    const rows = await db.reviewAttribute.findMany({
      where: { store_id: storeId },
      orderBy: [{ position: "asc" }, { created_at: "asc" }],
      include: { _count: { select: { answers: true } } },
    });
    const ids = [...new Set(rows.flatMap((r) => r.product_ids))];
    const products = ids.length
      ? await db.product.findMany({
          where: { store_id: storeId, id: { in: ids }, deleted_at: null },
          select: { id: true, title: true },
        })
      : [];
    const byId = new Map(products.map((p) => [p.id, p]));
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind,
      question: r.question,
      labels: r.labels,
      required: r.required,
      products: r.product_ids.flatMap((id) => byId.get(id) ?? []),
      enabled: r.enabled,
      answer_count: r._count.answers,
    }));
  }

  /** Only the store's own products, once each. */
  private async products(tx: Tx, storeId: string, ids: string[]): Promise<string[]> {
    const unique = [...new Set(ids)];
    if (!unique.length) return [];
    const found = await tx.product.count({
      where: { store_id: storeId, id: { in: unique }, deleted_at: null },
    });
    if (found !== unique.length)
      throw AppException.validation([
        { path: "product_ids", message: "Choose products from your store", code: "invalid" },
      ]);
    return unique;
  }

  /** One store's questions change one at a time (the limit and the order stay right). */
  private lock(tx: Tx, storeId: string) {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`review-attributes:${storeId}`}, 0))`;
  }

  private record(
    tx: Tx,
    action: string,
    row: Pick<ReviewAttribute, "id" | "kind" | "question">,
    actor: ReviewActor,
  ) {
    return this.audit.recordIn(tx, {
      action,
      resource_type: "review_attribute",
      resource_id: row.id,
      store_id: actor.store_id,
      actor_user_id: actor.user_id,
      request_id: actor.request_id,
      metadata: { kind: row.kind, question: row.question },
    });
  }

  async create(
    input: ReviewAttributeCreateInput,
    actor: ReviewActor,
  ): Promise<ReviewAttributeView[]> {
    const storeId = actor.store_id;
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, storeId);
      const existing = await tx.reviewAttribute.findMany({
        where: { store_id: storeId },
        select: { kind: true, position: true },
      });
      if (existing.length >= REVIEW_ATTRIBUTE_MAX)
        throw new AppException(
          ERROR_CODES.CONFLICT,
          `You can ask up to ${REVIEW_ATTRIBUTE_MAX} extra questions. Delete one to add another.`,
          HttpStatus.CONFLICT,
        );
      if (input.kind === "recommend" && existing.some((e) => e.kind === "recommend"))
        throw new AppException(
          ERROR_CODES.CONFLICT,
          "You already ask whether they'd recommend it.",
          HttpStatus.CONFLICT,
        );
      const row = await tx.reviewAttribute.create({
        data: {
          store_id: storeId,
          kind: input.kind,
          question: input.question,
          labels: input.labels,
          required: input.required,
          product_ids: await this.products(tx, storeId, input.product_ids),
          enabled: input.enabled,
          position: Math.max(-1, ...existing.map((e) => e.position)) + 1,
        },
      });
      await this.record(tx, "reviews.question_added", row, actor);
      return this.list(storeId, tx);
    });
  }

  async update(
    id: string,
    input: ReviewAttributeUpdateInput,
    actor: ReviewActor,
  ): Promise<ReviewAttributeView[]> {
    const storeId = actor.store_id;
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, storeId);
      const before = await tx.reviewAttribute.findFirst({ where: { id, store_id: storeId } });
      if (!before) throw this.notFound();
      const data: Prisma.ReviewAttributeUpdateInput = {};
      if (input.question !== undefined) data.question = input.question;
      if (input.required !== undefined) data.required = input.required;
      if (input.enabled !== undefined) data.enabled = input.enabled;
      if (input.labels !== undefined && before.kind !== "recommend") {
        const issue = reviewAttributeLabelIssues(before.kind, input.labels);
        if (issue)
          throw AppException.validation([{ path: "labels", message: issue, code: "invalid" }]);
        data.labels = input.labels;
      }
      if (input.product_ids !== undefined)
        data.product_ids = await this.products(tx, storeId, input.product_ids);
      const row = await tx.reviewAttribute.update({ where: { id }, data });
      await this.record(tx, "reviews.question_changed", row, actor);
      return this.list(storeId, tx);
    });
  }

  /** Deleting a question removes its answers from every review. */
  async remove(id: string, actor: ReviewActor): Promise<ReviewAttributeView[]> {
    const storeId = actor.store_id;
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, storeId);
      const row = await tx.reviewAttribute.findFirst({ where: { id, store_id: storeId } });
      if (!row) throw this.notFound();
      await tx.reviewAttribute.delete({ where: { id } });
      await this.record(tx, "reviews.question_removed", row, actor);
      return this.list(storeId, tx);
    });
  }

  async reorder(
    input: ReviewAttributeOrderInput,
    actor: ReviewActor,
  ): Promise<ReviewAttributeView[]> {
    const storeId = actor.store_id;
    return this.prisma.$transaction(async (tx) => {
      await this.lock(tx, storeId);
      const rows = await tx.reviewAttribute.findMany({
        where: { store_id: storeId },
        select: { id: true },
      });
      const mine = new Set(rows.map((r) => r.id));
      if (rows.length !== input.ids.length || !input.ids.every((i) => mine.has(i)))
        throw AppException.validation([
          { path: "ids", message: "List each of your questions once", code: "invalid" },
        ]);
      for (const [position, rowId] of input.ids.entries())
        await tx.reviewAttribute.update({ where: { id: rowId }, data: { position } });
      return this.list(storeId, tx);
    });
  }
}
