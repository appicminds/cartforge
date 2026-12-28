import { CUSTOMER_SESSIONS, type CustomerSessions } from "@cartforge/server-kit/host";
import { createHash } from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import type { Prisma } from "@cartforge/database";
import {
  ERROR_CODES,
  QUESTION_STATUSES,
  reviewerName,
  type QuestionList,
  type QuestionStatus,
  type QuestionView,
  type StorefrontProductQuestions,
} from "@cartforge/types";
import type {
  QuestionCreateInput,
  QuestionListQuery,
  QuestionUpdateInput,
  ReviewsSettings,
  StorefrontQuestionSubmitInput,
  StorefrontQuestionsQuery,
} from "@cartforge/validation";
import { AuditService } from "@cartforge/server-kit/audit";
import { AppException } from "@cartforge/server-kit/errors";
import { API_ENV, type ApiEnv } from "@cartforge/server-kit/config";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import { mediaUrls } from "@cartforge/server-kit/media-mapper";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { ReviewNotificationsService } from "./review-notifications.service";
import type { ReviewActor } from "./reviews.service";

const DAY = 86_400_000;
/** Questions from one address per product per day. */
const PER_IP_PER_PRODUCT = 5;

const INCLUDE = {
  product: {
    select: {
      id: true,
      title: true,
      handle: true,
      media: {
        orderBy: [{ is_primary: "desc" }, { position: "asc" }],
        take: 1,
        include: { asset: { include: { derivatives: true } } },
      },
    },
  },
} as const satisfies Prisma.ProductQuestionInclude;
type Row = Prisma.ProductQuestionGetPayload<{ include: typeof INCLUDE }>;

function view(q: Row): QuestionView {
  const image = q.product.media[0]?.asset;
  return {
    id: q.id,
    product: {
      id: q.product.id,
      title: q.product.title,
      handle: q.product.handle,
      image_url: image ? (mediaUrls(image).thumb_url ?? mediaUrls(image).url) : null,
    },
    body: q.body,
    asker_name: q.asker_name,
    asker_email: q.asker_email,
    status: q.status,
    answer: q.answer,
    answered_at: q.answered_at?.toISOString() ?? null,
    added_by_store: q.added_by_store,
    answer_emailed: Boolean(q.answer_emailed_at),
    created_at: q.created_at.toISOString(),
  };
}

export interface QuestionFormContext {
  customerToken?: string;
  ip?: string;
}

/**
 * Questions about products (docs/APPS.md §6.12). Shoppers ask on the product page; the
 * question waits under Pending until the store answers it, then shows on the page and the
 * asker gets the answer by email (once). The store can also add its own questions and
 * answers. Shoppers never see an email address.
 */
@Injectable()
export class QuestionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly extensions: ExtensionsService,
    @Inject(CUSTOMER_SESSIONS) private readonly accounts: CustomerSessions,
    private readonly notifications: ReviewNotificationsService,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  private notFound() {
    return AppException.notFound("Question");
  }

  // ───────────────────────────── Admin ─────────────────────────────

  async list(storeId: string, q: QuestionListQuery): Promise<QuestionList> {
    const scope: Prisma.ProductQuestionWhereInput = { store_id: storeId };
    if (q.product_id) scope.product_id = q.product_id;
    if (q.q)
      scope.OR = [
        { body: { contains: q.q, mode: "insensitive" } },
        { answer: { contains: q.q, mode: "insensitive" } },
        { asker_name: { contains: q.q, mode: "insensitive" } },
        { asker_email: { contains: q.q, mode: "insensitive" } },
        { product: { title: { contains: q.q, mode: "insensitive" } } },
      ];
    const where: Prisma.ProductQuestionWhereInput =
      q.status === "all" ? scope : { ...scope, status: q.status };
    const [total, rows, groups] = await this.prisma.$transaction([
      this.prisma.productQuestion.count({ where }),
      this.prisma.productQuestion.findMany({
        where,
        include: INCLUDE,
        // Oldest first while waiting (answer in turn); newest first otherwise.
        orderBy:
          q.status === "pending"
            ? [{ created_at: "asc" }, { id: "asc" }]
            : [{ created_at: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
      }),
      this.prisma.productQuestion.groupBy({
        by: ["status"],
        where: scope,
        _count: { _all: true },
        orderBy: { status: "asc" },
      }),
    ]);
    const counts = Object.fromEntries(QUESTION_STATUSES.map((s) => [s, 0])) as Record<
      QuestionStatus,
      number
    >;
    for (const g of groups)
      counts[g.status] = typeof g._count === "object" ? (g._count._all ?? 0) : 0;
    return {
      data: rows.map(view),
      meta: {
        page: q.page,
        page_size: q.page_size,
        total,
        total_pages: Math.ceil(total / q.page_size),
      },
      counts,
    };
  }

  async get(storeId: string, id: string): Promise<QuestionView> {
    const q = await this.prisma.productQuestion.findFirst({
      where: { id, store_id: storeId },
      include: INCLUDE,
    });
    if (!q) throw this.notFound();
    return view(q);
  }

  private record(
    tx: Prisma.TransactionClient,
    action: string,
    id: string,
    actor: ReviewActor,
    metadata: Record<string, unknown> = {},
  ) {
    return this.audit.recordIn(tx, {
      action,
      resource_type: "product_question",
      resource_id: id,
      store_id: actor.store_id,
      actor_user_id: actor.user_id,
      request_id: actor.request_id,
      metadata: metadata as Prisma.InputJsonValue,
    });
  }

  /** The store adds a question to a product; with an answer it shows at once. */
  async create(input: QuestionCreateInput, actor: ReviewActor): Promise<QuestionView> {
    const storeId = actor.store_id;
    const [product, store] = await Promise.all([
      this.prisma.product.findFirst({
        where: { id: input.product_id, store_id: storeId, deleted_at: null },
        select: { id: true },
      }),
      this.prisma.store.findUniqueOrThrow({ where: { id: storeId }, select: { name: true } }),
    ]);
    if (!product)
      throw AppException.validation([
        { path: "product_id", message: "Choose a product from your store", code: "invalid" },
      ]);
    const now = new Date();
    const id = await this.prisma.$transaction(async (tx) => {
      const q = await tx.productQuestion.create({
        data: {
          store_id: storeId,
          product_id: product.id,
          asker_name: input.asker_name ?? store.name,
          body: input.body,
          added_by_store: true,
          ...(input.answer && {
            answer: input.answer,
            status: "answered",
            answered_at: now,
            answered_by: actor.user_id,
          }),
        },
      });
      await this.record(tx, "question.added", q.id, actor, { product_id: product.id });
      return q.id;
    });
    return this.get(storeId, id);
  }

  /**
   * Answer, edit or hide. Answering shows the question on the product page (unless it's
   * hidden) and emails the asker the first time.
   */
  async update(id: string, input: QuestionUpdateInput, actor: ReviewActor): Promise<QuestionView> {
    const storeId = actor.store_id;
    const before = await this.prisma.productQuestion.findFirst({
      where: { id, store_id: storeId },
    });
    if (!before) throw this.notFound();
    const data: Prisma.ProductQuestionUpdateInput = {};
    if (input.body !== undefined) data.body = input.body;
    const answer = input.answer ?? before.answer;
    if (input.answer !== undefined) {
      data.answer = input.answer;
      data.answered_by = actor.user_id;
      if (!before.answered_at) data.answered_at = new Date();
    }
    let status: QuestionStatus = before.status;
    if (input.visibility === "hidden") status = "hidden";
    else if (input.visibility === "shown" || (input.answer !== undefined && status === "pending"))
      status = answer ? "answered" : "pending";
    data.status = status;

    await this.prisma.$transaction(async (tx) => {
      await tx.productQuestion.update({ where: { id }, data });
      const action =
        input.answer !== undefined
          ? before.answer
            ? "question.answer_changed"
            : "question.answered"
          : input.visibility === "hidden"
            ? "question.hidden"
            : input.visibility === "shown"
              ? "question.shown"
              : "question.changed";
      await this.record(tx, action, id, actor);
    });

    // The first answer, once shown: the asker hears about it once.
    if (status === "answered" && before.asker_email && !before.answer_emailed_at) {
      const sent = await this.notifications.questionAnswered(storeId, id);
      if (sent)
        await this.prisma.productQuestion.update({
          where: { id },
          data: { answer_emailed_at: new Date() },
        });
    }
    return this.get(storeId, id);
  }

  async remove(id: string, actor: ReviewActor): Promise<void> {
    const q = await this.prisma.productQuestion.findFirst({
      where: { id, store_id: actor.store_id },
      select: { id: true, product_id: true },
    });
    if (!q) throw this.notFound();
    await this.prisma.$transaction(async (tx) => {
      await tx.productQuestion.delete({ where: { id } });
      await this.record(tx, "question.deleted", id, actor, { product_id: q.product_id });
    });
  }

  // ───────────────────────────── Storefront ─────────────────────────────

  private async settings(storeId: string): Promise<ReviewsSettings | null> {
    await this.extensions.assertInstalled(storeId, "reviews");
    return (await this.extensions.settingsOf(storeId, "reviews")) as ReviewsSettings | null;
  }

  private async product(storeId: string, handle: string) {
    const p = await this.prisma.product.findFirst({
      where: { store_id: storeId, handle, status: "active", deleted_at: null },
      select: { id: true },
    });
    if (!p) throw AppException.notFound("Product");
    return p;
  }

  /** Answered questions, newest answer first. */
  async forProduct(
    storeId: string,
    handle: string,
    q: StorefrontQuestionsQuery,
  ): Promise<StorefrontProductQuestions> {
    const s = await this.settings(storeId);
    const product = await this.product(storeId, handle);
    const where: Prisma.ProductQuestionWhereInput = {
      store_id: storeId,
      product_id: product.id,
      status: "answered",
    };
    const [total, rows] = await this.prisma.$transaction([
      this.prisma.productQuestion.count({ where }),
      this.prisma.productQuestion.findMany({
        where,
        orderBy: [{ answered_at: "desc" }, { id: "desc" }],
        skip: (q.page - 1) * q.page_size,
        take: q.page_size,
        select: {
          id: true,
          body: true,
          asker_name: true,
          answer: true,
          answered_at: true,
          created_at: true,
        },
      }),
    ]);
    return {
      form: s?.questions_form ?? "anyone",
      data: rows.map((r) => ({
        id: r.id,
        body: r.body,
        asker_name: reviewerName(r.asker_name, s?.name_format ?? "full"),
        answer: r.answer ?? "",
        answered_at: (r.answered_at ?? r.created_at).toISOString(),
        created_at: r.created_at.toISOString(),
      })),
      meta: {
        page: q.page,
        page_size: q.page_size,
        total,
        total_pages: Math.ceil(total / q.page_size),
      },
    };
  }

  private ipHash(ip: string | undefined): string | null {
    if (!ip) return null;
    return createHash("sha256")
      .update(`${this.env.SESSION_SECRET}:question-ip:${ip}`)
      .digest("hex");
  }

  /**
   * "Ask a question". It waits for the store's answer; the store is told by email. A
   * filled-in honeypot gets the same answer but nothing is kept.
   */
  async ask(
    storeId: string,
    handle: string,
    input: StorefrontQuestionSubmitInput,
    ctx: QuestionFormContext,
  ): Promise<{ status: "pending" }> {
    const s = await this.settings(storeId);
    if (!s || s.questions_form === "off") throw AppException.notFound("Question form");
    const product = await this.product(storeId, handle);
    const customerId = await this.accounts.resolve(storeId, ctx.customerToken);
    if (s.questions_form === "customers" && !customerId)
      throw new AppException(
        ERROR_CODES.UNAUTHENTICATED,
        "Sign in to ask a question.",
        HttpStatus.UNAUTHORIZED,
      );
    const customer = customerId
      ? await this.prisma.customer.findFirst({
          where: { id: customerId, store_id: storeId },
          select: { id: true, email: true },
        })
      : null;
    const email = (customer?.email ?? input.asker_email)?.toLowerCase();
    if (!email)
      throw AppException.validation([
        { path: "asker_email", message: "Please enter an email address", code: "required" },
      ]);
    if (input.website.trim()) return { status: "pending" };

    const ipHash = this.ipHash(ctx.ip);
    const since = new Date(Date.now() - DAY);
    if (ipHash) {
      const recent = await this.prisma.productQuestion.count({
        where: {
          store_id: storeId,
          product_id: product.id,
          submitted_ip_hash: ipHash,
          created_at: { gte: since },
        },
      });
      if (recent >= PER_IP_PER_PRODUCT)
        throw new AppException(
          ERROR_CODES.RATE_LIMITED,
          "You've asked several questions about this product today. Please try again tomorrow.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
    }
    // The same question sent twice (a double click, a retry) is kept once.
    const same = await this.prisma.productQuestion.findFirst({
      where: {
        store_id: storeId,
        product_id: product.id,
        asker_email: email,
        body: input.body,
        created_at: { gte: since },
      },
      select: { id: true },
    });
    if (same) return { status: "pending" };

    const q = await this.prisma.productQuestion.create({
      data: {
        store_id: storeId,
        product_id: product.id,
        customer_id: customer?.id ?? null,
        asker_name: input.asker_name,
        asker_email: email,
        body: input.body,
        submitted_ip_hash: ipHash,
      },
    });
    await this.notifications.newQuestion(storeId, q.id);
    return { status: "pending" };
  }
}
