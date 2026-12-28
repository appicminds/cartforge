import { toCsv } from "@cartforge/server-kit/csv";
import type { PrismaService } from "@cartforge/server-kit/prisma";

/** Column names the review import reads back as they are (see review-import-mapping.ts). */
export const REVIEW_EXPORT_COLUMNS = [
  "product_handle",
  "product_title",
  "rating",
  "title",
  "body",
  "author_name",
  "author_email",
  "author_country",
  "status",
  "source",
  "verified",
  "featured",
  "order",
  "submitted_at",
  "published_at",
  "reply",
  "replied_at",
  "photo_urls",
];

const PAGE = 1000;

/** All of a store's reviews, newest first, as CSV (it includes reviewers' emails). */
export async function exportReviews(prisma: PrismaService, storeId: string): Promise<string> {
  const rows: unknown[][] = [];
  let cursor: string | undefined;
  for (;;) {
    const page = await prisma.review.findMany({
      where: { store_id: storeId },
      orderBy: [{ submitted_at: "desc" }, { id: "desc" }],
      take: PAGE,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      include: {
        product: { select: { handle: true, title: true } },
        media: { orderBy: { position: "asc" }, include: { asset: { select: { url: true } } } },
      },
    });
    const orderIds = [...new Set(page.flatMap((r) => r.order_id ?? []))];
    const orders = orderIds.length
      ? await prisma.order.findMany({
          where: { id: { in: orderIds } },
          select: { id: true, name: true },
        })
      : [];
    const orderName = new Map(orders.map((o) => [o.id, o.name]));
    for (const r of page)
      rows.push([
        r.product.handle,
        r.product.title,
        r.rating,
        r.title ?? "",
        r.body,
        r.author_name,
        r.author_email ?? "",
        r.author_country ?? "",
        r.status,
        r.source,
        r.verified ? "yes" : "no",
        r.featured ? "yes" : "no",
        r.order_id ? (orderName.get(r.order_id) ?? "") : "",
        r.submitted_at.toISOString(),
        r.published_at?.toISOString() ?? "",
        r.reply_body ?? "",
        r.replied_at?.toISOString() ?? "",
        r.media.map((m) => m.asset.url).join(" "),
      ]);
    if (page.length < PAGE) break;
    cursor = page[page.length - 1]!.id;
  }
  return toCsv(REVIEW_EXPORT_COLUMNS, rows);
}
