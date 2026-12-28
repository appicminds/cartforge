import { APP_IMPORTS, type AppImports } from "@cartforge/server-kit/host";
import { Injectable, type OnModuleInit, Inject } from "@nestjs/common";
import { ExtensionsService } from "@cartforge/server-kit/extensions";
import type { CsvTable } from "@cartforge/server-kit/csv";
import type { ImportHandler, ImportOutcome } from "@cartforge/server-kit/imports/handler";
import type { ImportIssue, ParsedImport } from "@cartforge/server-kit/imports/mapping";
import { PrismaService } from "@cartforge/server-kit/prisma";
import { parseReviews, type ReviewDraft } from "./review-import-mapping";
import { setReviewPhotos } from "./review-photos";
import { ReviewsService } from "./reviews.service";

/** Same product, stars, name and moment → the same review (so importing twice adds nothing). */
const sameKey = (productId: string, rating: number, name: string, at: Date | string) =>
  `${productId}|${rating}|${name.trim().toLowerCase()}|${new Date(at).toISOString()}`;

const dateText = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

/**
 * Apps → Reviews → Import: reviews from a CSV through the store's import jobs
 * (preview, then steps with progress). Imported reviews keep their date and status,
 * are marked "Imported", and are verified only when this store has the order.
 */
@Injectable()
export class ReviewImportsService implements OnModuleInit, ImportHandler<ReviewDraft> {
  readonly media_origin = "review" as const;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(APP_IMPORTS) private readonly imports: AppImports,
    private readonly extensions: ExtensionsService,
    private readonly reviews: ReviewsService,
  ) {}

  onModuleInit(): void {
    this.imports.register("reviews", this);
  }

  check(storeId: string): Promise<void> {
    return this.extensions.assertInstalled(storeId, "reviews");
  }

  /** Reads the sheet, then finds each row's product: handle, SKU, link, or a unique name. */
  async parse(table: CsvTable, storeId: string): Promise<ParsedImport<ReviewDraft>> {
    const parsed = parseReviews(table);
    const handles = [...new Set(parsed.items.flatMap((i) => i.product.handle ?? []))];
    const skus = [...new Set(parsed.items.flatMap((i) => i.product.sku ?? []))];
    const titles = [...new Set(parsed.items.flatMap((i) => i.product.title ?? []))];
    const [byHandle, bySku, byTitle] = await Promise.all([
      handles.length
        ? this.prisma.product.findMany({
            where: { store_id: storeId, deleted_at: null, handle: { in: handles } },
            select: { id: true, handle: true, title: true },
          })
        : [],
      skus.length
        ? this.prisma.productVariant.findMany({
            where: {
              store_id: storeId,
              deleted_at: null,
              sku: { in: skus, mode: "insensitive" },
              product: { deleted_at: null },
            },
            select: { sku: true, product: { select: { id: true, title: true } } },
          })
        : [],
      titles.length
        ? this.prisma.product.findMany({
            where: {
              store_id: storeId,
              deleted_at: null,
              title: { in: titles, mode: "insensitive" },
            },
            select: { id: true, title: true },
          })
        : [],
    ]);
    const handleMap = new Map(byHandle.map((p) => [p.handle, p]));
    const skuMap = new Map(bySku.map((v) => [(v.sku ?? "").toLowerCase(), v.product]));
    const titleCount = new Map<string, number>();
    for (const p of byTitle)
      titleCount.set(p.title.toLowerCase(), (titleCount.get(p.title.toLowerCase()) ?? 0) + 1);
    const titleMap = new Map(
      byTitle
        .filter((p) => titleCount.get(p.title.toLowerCase()) === 1)
        .map((p) => [p.title.toLowerCase(), p]),
    );

    const items: ReviewDraft[] = [];
    const issues: ImportIssue[] = [...parsed.issues];
    for (const item of parsed.items) {
      const { handle, sku, title } = item.product;
      const found =
        (handle && handleMap.get(handle)) ||
        (sku && skuMap.get(sku.toLowerCase())) ||
        (title && titleMap.get(title.toLowerCase())) ||
        null;
      if (!found) {
        const what = handle
          ? `handle "${handle}"`
          : sku
            ? `SKU "${sku}"`
            : `name "${title}"${titleCount.get((title ?? "").toLowerCase()) ? " (more than one product has it)" : ""}`;
        issues.push({ row: item.row, level: "error", message: `No product with ${what}.` });
        continue;
      }
      items.push({ ...item, product_id: found.id, product_title: found.title });
    }
    issues.sort((a, b) => a.row - b.row);
    return { ...parsed, items, issues };
  }

  async existing(storeId: string, items: ReviewDraft[]): Promise<Set<number>> {
    const productIds = [...new Set(items.map((i) => i.product_id!))];
    if (!productIds.length) return new Set();
    const rows = await this.prisma.review.findMany({
      where: { store_id: storeId, product_id: { in: productIds } },
      select: { product_id: true, rating: true, author_name: true, submitted_at: true },
    });
    const keys = new Set(
      rows.map((r) => sameKey(r.product_id, r.rating, r.author_name, r.submitted_at)),
    );
    return new Set(
      items
        .filter((i) => keys.has(sameKey(i.product_id!, i.rating, i.author_name, i.submitted_at)))
        .map((i) => i.row),
    );
  }

  describe(item: ReviewDraft) {
    const text = item.title ?? item.body;
    return {
      title: `${item.author_name} on ${item.product_title}`,
      detail: [
        `${item.rating}★`,
        dateText(item.submitted_at),
        item.photos.length
          ? `${item.photos.length} photo${item.photos.length === 1 ? "" : "s"}`
          : null,
        item.status === "published" ? null : item.status[0]!.toUpperCase() + item.status.slice(1),
        text ? `“${text.slice(0, 60)}${text.length > 60 ? "…" : ""}”` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    };
  }

  label(item: ReviewDraft): string {
    return `${item.author_name} on ${item.product_title ?? "a product"}`;
  }

  images(items: ReviewDraft[]): number {
    return items.reduce((n, i) => n + i.photos.length, 0);
  }

  async save(
    item: ReviewDraft,
    ctx: Parameters<ImportHandler<ReviewDraft>["save"]>[1],
  ): Promise<ImportOutcome> {
    const storeId = ctx.actor.store_id;
    const productId = item.product_id!;
    const at = new Date(item.submitted_at);

    // Already here (imported before, or the same review exported and imported back).
    const dupe = await this.prisma.review.findFirst({
      where: {
        store_id: storeId,
        product_id: productId,
        rating: item.rating,
        author_name: { equals: item.author_name, mode: "insensitive" },
        submitted_at: at,
      },
      select: { id: true },
    });
    if (dupe) return "skipped";

    // Verified only when this store has the order: same email, the product, not canceled.
    let orderId: string | null = null;
    if (item.author_email) {
      const orders = await this.prisma.order.findMany({
        where: {
          store_id: storeId,
          email: { equals: item.author_email, mode: "insensitive" },
          status: { notIn: ["canceled", "refunded"] },
          items: { some: { product_id: productId } },
        },
        select: { id: true },
        orderBy: { placed_at: "desc" },
      });
      if (orders.length) {
        const reviewed = await this.prisma.review.findMany({
          where: { product_id: productId, order_id: { in: orders.map((o) => o.id) } },
          select: { order_id: true },
        });
        const used = new Set(reviewed.map((r) => r.order_id));
        orderId = orders.find((o) => !used.has(o.id))?.id ?? null;
      }
    }

    const photos: string[] = [];
    for (const src of item.photos) {
      const id = await ctx.image(src, `Photo from ${item.author_name}'s review`);
      if (id && !photos.includes(id)) photos.push(id);
    }

    return this.prisma.$transaction(async (tx) => {
      // The same file imported twice at once still adds each review once.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`review-import:${storeId}:${sameKey(productId, item.rating, item.author_name, at)}`}, 0))`;
      const again = await tx.review.findFirst({
        where: {
          store_id: storeId,
          product_id: productId,
          rating: item.rating,
          author_name: { equals: item.author_name, mode: "insensitive" },
          submitted_at: at,
        },
        select: { id: true },
      });
      if (again) return "skipped" as const;
      const r = await tx.review.create({
        data: {
          store_id: storeId,
          product_id: productId,
          order_id: orderId,
          rating: item.rating,
          title: item.title,
          body: item.body,
          author_name: item.author_name,
          author_email: item.author_email,
          author_country: item.author_country,
          status: item.status,
          source: "import",
          verified: !!orderId,
          reply_body: item.reply,
          replied_at: item.replied_at ? new Date(item.replied_at) : null,
          submitted_at: at,
          published_at: item.status === "published" ? at : null,
        },
        select: { id: true },
      });
      await setReviewPhotos(tx, storeId, r.id, photos);
      return "created" as const;
    });
  }

  /** Stars and counts on the products that got reviews. */
  async afterStep(storeId: string, saved: ReviewDraft[]): Promise<void> {
    const ids = [...new Set(saved.map((i) => i.product_id!))];
    await this.prisma.$transaction((tx) => this.reviews.refreshRatings(tx, ids));
  }
}
