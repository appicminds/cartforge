import type { Prisma, ReviewAttribute } from "@cartforge/database";
import type { ReviewAnswer, ReviewAttributeSummary, ReviewQuestion } from "@cartforge/types";
import { AppException } from "@cartforge/server-kit/errors";
import type { PrismaService } from "@cartforge/server-kit/prisma";

type Db = Prisma.TransactionClient | PrismaService;

/**
 * Answers to the store's extra questions (docs/APPS.md §6.11). Stored as recommend 1 or 0,
 * scale 1–5, or the option's words for a choice, so editing a choice's options never
 * changes what earlier reviewers said.
 */
export const ANSWERS_INCLUDE = {
  answers: {
    include: {
      attribute: {
        select: {
          id: true,
          kind: true,
          question: true,
          labels: true,
          enabled: true,
          position: true,
        },
      },
    },
  },
} satisfies Prisma.ReviewInclude;

type AnswerRow = Prisma.ReviewAttributeValueGetPayload<{
  include: (typeof ANSWERS_INCLUDE)["answers"]["include"];
}>;

/** The words an answer reads as. */
function answerText(a: AnswerRow): string {
  const { kind, labels } = a.attribute;
  if (kind === "recommend") return a.value_int ? "Yes" : "No";
  if (kind === "scale") return labels[(a.value_int ?? 1) - 1] ?? String(a.value_int);
  return a.value_text ?? "";
}

/** A review's answers in the store's order; shoppers see enabled questions only. */
export function answerViews(rows: AnswerRow[], opts: { enabledOnly: boolean }): ReviewAnswer[] {
  return rows
    .filter((a) => !opts.enabledOnly || a.attribute.enabled)
    .sort((x, y) => x.attribute.position - y.attribute.position)
    .map((a) => ({
      question_id: a.attribute.id,
      kind: a.attribute.kind,
      question: a.attribute.question,
      value: a.attribute.kind === "choice" ? null : a.value_int,
      text: answerText(a),
      labels: a.attribute.kind === "scale" ? a.attribute.labels : [],
    }));
}

/** The answers as the form sends them, for editing a review: "yes", "3", "Oily". */
export function formAnswers(rows: AnswerRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const a of rows) {
    if (!a.attribute.enabled) continue;
    out[a.attribute.id] =
      a.attribute.kind === "recommend"
        ? a.value_int
          ? "yes"
          : "no"
        : a.attribute.kind === "scale"
          ? String(a.value_int)
          : (a.value_text ?? "");
  }
  return out;
}

const applies = (productId: string) =>
  ({
    OR: [{ product_ids: { isEmpty: true } }, { product_ids: { has: productId } }],
  }) satisfies Prisma.ReviewAttributeWhereInput;

/** The enabled questions asked about a product, in order. */
export function questionsFor(db: Db, storeId: string, productId: string) {
  return db.reviewAttribute.findMany({
    where: { store_id: storeId, enabled: true, ...applies(productId) },
    orderBy: [{ position: "asc" }, { created_at: "asc" }],
  });
}

/** The same, for many products at once (the write-a-review page lists an order's products). */
export async function questionsForMany(
  db: Db,
  storeId: string,
  productIds: string[],
): Promise<Map<string, ReviewQuestion[]>> {
  const all = await db.reviewAttribute.findMany({
    where: { store_id: storeId, enabled: true },
    orderBy: [{ position: "asc" }, { created_at: "asc" }],
  });
  return new Map(
    productIds.map((id) => [
      id,
      all.filter((q) => !q.product_ids.length || q.product_ids.includes(id)).map(toQuestion),
    ]),
  );
}

export function toQuestion(q: ReviewAttribute): ReviewQuestion {
  return {
    id: q.id,
    kind: q.kind,
    question: q.question,
    labels: q.labels,
    required: q.required,
  };
}

export interface AnswerInput {
  attribute_id: string;
  value_int: number | null;
  value_text: string | null;
}

/**
 * Checks the answers against the product's questions. Required ones must be answered;
 * answers to questions not asked about this product are ignored. Field errors are
 * `answers.<question id>`.
 */
export function checkAnswers(
  questions: ReviewAttribute[],
  given: Record<string, string>,
): AnswerInput[] {
  const errors: { path: string; message: string; code: string }[] = [];
  const rows: AnswerInput[] = [];
  for (const q of questions) {
    const raw = given[q.id]?.trim() ?? "";
    const path = `answers.${q.id}`;
    if (!raw) {
      if (q.required)
        errors.push({ path, message: "Please answer this question", code: "required" });
      continue;
    }
    if (q.kind === "recommend") {
      if (raw !== "yes" && raw !== "no")
        errors.push({ path, message: "Choose yes or no", code: "invalid" });
      else rows.push({ attribute_id: q.id, value_int: raw === "yes" ? 1 : 0, value_text: null });
    } else if (q.kind === "scale") {
      const n = Number(raw);
      if (!Number.isInteger(n) || n < 1 || n > 5)
        errors.push({ path, message: "Choose one of the five", code: "invalid" });
      else rows.push({ attribute_id: q.id, value_int: n, value_text: null });
    } else {
      const option = q.labels.find((l) => l === raw);
      if (!option) errors.push({ path, message: "Choose one of the options", code: "invalid" });
      else rows.push({ attribute_id: q.id, value_int: null, value_text: option });
    }
  }
  if (errors.length) throw AppException.validation(errors);
  return rows;
}

/** Replaces the review's answers to these questions (others it answered before stay). */
export async function saveAnswers(
  tx: Prisma.TransactionClient,
  storeId: string,
  reviewId: string,
  questionIds: string[],
  rows: AnswerInput[],
): Promise<void> {
  if (!questionIds.length) return;
  await tx.reviewAttributeValue.deleteMany({
    where: { review_id: reviewId, attribute_id: { in: questionIds } },
  });
  if (rows.length)
    await tx.reviewAttributeValue.createMany({
      data: rows.map((r) => ({ ...r, store_id: storeId, review_id: reviewId })),
    });
}

/**
 * "80% recommend" and each scale's average over the product's published reviews, for
 * the enabled questions asked about it. Questions nobody answered yet are left out.
 */
export async function attributeSummary(
  db: Db,
  storeId: string,
  productId: string,
): Promise<ReviewAttributeSummary[]> {
  const questions = (await questionsFor(db, storeId, productId)).filter((q) => q.kind !== "choice");
  if (!questions.length) return [];
  const groups = await db.reviewAttributeValue.groupBy({
    by: ["attribute_id"],
    where: {
      store_id: storeId,
      attribute_id: { in: questions.map((q) => q.id) },
      review: { product_id: productId, status: "published" },
    },
    _avg: { value_int: true },
    _count: { _all: true },
  });
  const byId = new Map(groups.map((g) => [g.attribute_id, g]));
  const out: ReviewAttributeSummary[] = [];
  for (const q of questions) {
    const g = byId.get(q.id);
    if (!g || !g._count._all) continue;
    const avg = g._avg.value_int ?? 0;
    out.push({
      question_id: q.id,
      kind: q.kind as "recommend" | "scale",
      question: q.question,
      count: g._count._all,
      value: q.kind === "recommend" ? Math.round(avg * 100) : Math.round(avg * 10) / 10,
      labels: q.kind === "scale" ? q.labels : [],
    });
  }
  return out;
}
