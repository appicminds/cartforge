import { HttpStatus, Injectable, Logger } from "@nestjs/common";
import type { Prisma } from "@cartforge/database";
import {
  ERROR_CODES,
  type ImportJobView,
  type ImportKind,
  type ImportPreview,
} from "@cartforge/types";
import type { CsvTable } from "./csv";
import {
  categoryCreateSchema,
  collectionCreateSchema,
  productCreateSchema,
  productUpdateSchema,
  slugify,
  variantUpdateSchema,
} from "@cartforge/validation";
import { CategoriesService } from "../catalog/categories.service";
import { CollectionsService } from "../catalog/collections.service";
import { AppException } from "../common/app-exception";
import { InventoryService } from "../inventory/inventory.service";
import { MediaService } from "../media/media.service";
import { PrismaService } from "../prisma/prisma.service";
import { ProductsService, type ActorContext } from "../products/products.service";
import { VariantsService } from "../products/variants.service";
import { StorefrontRevalidator, CATALOG_TAG } from "../storefront/revalidation";
import { readTable } from "./csv";
import { fetchImage } from "./fetch-image";
import {
  parseCustomers,
  parseInventory,
  parseProducts,
  parseWeightUnit,
  type CustomerDraft,
  type ImportIssue,
  type InventoryDraft,
  type ParsedImport,
  type ProductDraft,
} from "./mapping";

export interface ImportActor {
  store_id: string;
  user_id: string;
  request_id?: string;
  can_publish: boolean;
  can_adjust_inventory: boolean;
}

/** Each step stops after this long; the admin calls again until the job is done. */
const STEP_BUDGET_MS = 12_000;
const MAX_ROWS = 20_000;
const MAX_ISSUES = 500;

export type ImportOutcome = "created" | "updated" | "skipped";
type Outcome = ImportOutcome;

/**
 * An import kind that lives in another module (an app), e.g. reviews. The module
 * registers it on start-up; upload, preview, steps and progress work as for products.
 */
export interface ImportHandler<T extends { row: number } = { row: number }> {
  /** Where downloaded pictures go: the store's Files, or kept out of it (review photos). */
  media_origin: "library" | "review";
  /** Throws when this store can't import these now (e.g. the app isn't installed). */
  check(storeId: string): Promise<void>;
  /** Reads the rows (and may look things up, e.g. which product each row is for). */
  parse(table: CsvTable, storeId: string): Promise<ParsedImport<T>>;
  /** Spreadsheet rows whose item is already in the store. */
  existing(storeId: string, items: T[]): Promise<Set<number>>;
  describe(item: T): { title: string; detail: string };
  label(item: T): string;
  images(items: T[]): number;
  save(
    item: T,
    ctx: {
      actor: ImportActor;
      update_existing: boolean;
      note: (level: ImportIssue["level"], message: string) => void;
      /** Downloads a picture link once per step (null when it fails; a warning is noted). */
      image: (src: string, alt: string) => Promise<string | null>;
    },
  ): Promise<ImportOutcome>;
  /** After each step, with the items saved in it. */
  afterStep?(storeId: string, saved: T[]): Promise<void>;
}

const errorText = (err: unknown) => {
  if (err instanceof AppException) {
    const fields = err.fields?.map((f) => f.message).filter(Boolean) ?? [];
    return fields.length ? `${err.message} ${fields.join("; ")}` : err.message;
  }
  return err instanceof Error ? err.message : "Something went wrong.";
};

/**
 * CSV imports. Upload → preview (nothing saved yet) → start → steps until done.
 * Products, customers and stock counts are saved through the same services the
 * admin uses, so every rule (handles, SKUs, publishing, stock ledger) still applies.
 */
@Injectable()
export class ImportsService {
  private readonly log = new Logger(ImportsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly products: ProductsService,
    private readonly variants: VariantsService,
    private readonly inventory: InventoryService,
    private readonly media: MediaService,
    private readonly categories: CategoriesService,
    private readonly collections: CollectionsService,
    private readonly revalidator: StorefrontRevalidator,
  ) {}

  private readonly handlers = new Map<ImportKind, ImportHandler>();

  /** For apps: adds an import kind (see ImportHandler). */
  register<T extends { row: number }>(kind: ImportKind, handler: ImportHandler<T>): void {
    this.handlers.set(kind, handler as unknown as ImportHandler);
  }

  // ───────────── Preview ─────────────

  async preview(
    kind: ImportKind,
    file: { buffer: Buffer; originalname: string },
    actor: ImportActor,
  ): Promise<ImportPreview> {
    const table = readTable(file.buffer);
    if (!table.headers.length || !table.rows.length)
      throw AppException.validation([
        {
          path: "file",
          message: "This file has no rows. Check it's a CSV with a header row.",
          code: "empty",
        },
      ]);
    if (table.rows.length > MAX_ROWS)
      throw AppException.validation([
        {
          path: "file",
          message: `Up to ${MAX_ROWS.toLocaleString("en-US")} rows per file. Split it into smaller files.`,
          code: "too_large",
        },
      ]);
    const handler = this.handlers.get(kind);
    if (handler) return this.previewWith(kind, handler, table, file, actor);
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: actor.store_id },
      select: { currency: true, weight_unit: true },
    });
    const parsed: ParsedImport<ProductDraft | CustomerDraft | InventoryDraft> =
      kind === "products"
        ? parseProducts(table, store.currency, parseWeightUnit(store.weight_unit) ?? "kg")
        : kind === "customers"
          ? parseCustomers(table)
          : await this.withLocations(parseInventory(table), actor.store_id);
    if (!parsed.columns.some((c) => c.used_as))
      throw AppException.validation([
        {
          path: "file",
          message:
            "None of the columns were recognised. The first row must hold column names such as Title, Price, Email or SKU.",
          code: "no_columns",
        },
      ]);

    const existing = await this.existingKeys(kind, actor.store_id, parsed.items);
    const job = await this.prisma.importJob.create({
      data: {
        store_id: actor.store_id,
        kind,
        file_name: file.originalname.slice(0, 255) || "import.csv",
        format: parsed.format,
        items: parsed.items as unknown as Prisma.InputJsonValue,
        issues: parsed.issues.slice(0, MAX_ISSUES) as unknown as Prisma.InputJsonValue,
        total: parsed.items.length,
        created_by: actor.user_id,
      },
    });
    const products = kind === "products" ? (parsed.items as ProductDraft[]) : [];
    return {
      id: job.id,
      kind,
      file_name: job.file_name,
      format: parsed.format,
      columns: parsed.columns,
      total: parsed.items.length,
      existing: existing.size,
      variants: products.reduce((n, p) => n + (p.options.length ? p.variants.length : 0), 0),
      images: products.reduce((n, p) => n + p.images.length, 0),
      issues: parsed.issues.slice(0, 200),
      issue_counts: {
        errors: parsed.issues.filter((i) => i.level === "error").length,
        warnings: parsed.issues.filter((i) => i.level === "warning").length,
      },
      sample: parsed.items.slice(0, 5).map((item) => this.describe(kind, item, existing)),
    };
  }

  /** Preview for a registered kind (an app's import). */
  private async previewWith(
    kind: ImportKind,
    handler: ImportHandler,
    table: CsvTable,
    file: { originalname: string },
    actor: ImportActor,
  ): Promise<ImportPreview> {
    await handler.check(actor.store_id);
    const parsed = await handler.parse(table, actor.store_id);
    if (!parsed.columns.some((c) => c.used_as))
      throw AppException.validation([
        {
          path: "file",
          message: "None of the columns were recognised. The first row must hold column names.",
          code: "no_columns",
        },
      ]);
    const existing = await handler.existing(actor.store_id, parsed.items);
    const job = await this.prisma.importJob.create({
      data: {
        store_id: actor.store_id,
        kind,
        file_name: file.originalname.slice(0, 255) || "import.csv",
        format: parsed.format,
        items: parsed.items as unknown as Prisma.InputJsonValue,
        issues: parsed.issues.slice(0, MAX_ISSUES) as unknown as Prisma.InputJsonValue,
        total: parsed.items.length,
        created_by: actor.user_id,
      },
    });
    return {
      id: job.id,
      kind,
      file_name: job.file_name,
      format: parsed.format,
      columns: parsed.columns,
      total: parsed.items.length,
      existing: existing.size,
      variants: 0,
      images: handler.images(parsed.items),
      issues: parsed.issues.slice(0, 200),
      issue_counts: {
        errors: parsed.issues.filter((i) => i.level === "error").length,
        warnings: parsed.issues.filter((i) => i.level === "warning").length,
      },
      sample: parsed.items
        .slice(0, 5)
        .map((item) => ({ ...handler.describe(item), exists: existing.has(item.row) })),
    };
  }

  /**
   * Matches each stock row's location to the store's, by name. A store with one location
   * takes every row there, adding up an item's counts from several locations (as before
   * locations existed); otherwise a name that isn't one of the store's is skipped.
   */
  private async withLocations(
    parsed: ParsedImport<InventoryDraft>,
    storeId: string,
  ): Promise<ParsedImport<InventoryDraft>> {
    const all = await this.prisma.inventoryLocation.findMany({
      where: { store_id: storeId },
      orderBy: [{ is_default: "desc" }, { created_at: "asc" }],
      select: { id: true, name: true, status: true, is_default: true },
    });
    const active = all.filter((l) => l.status === "active");
    const main = active.find((l) => l.is_default) ?? active[0];
    if (!main) return parsed;
    const byName = new Map(all.map((l) => [l.name.trim().toLowerCase(), l]));
    const issues = [...parsed.issues];
    const unknown = new Set<string>();
    const merged = new Map<string, InventoryDraft>();
    for (const item of parsed.items) {
      const named = item.location ? byName.get(item.location.trim().toLowerCase()) : main;
      let loc = named;
      if (named && named.status !== "active") {
        issues.push({
          row: item.row,
          level: "error",
          message: `Location "${named.name}" is inactive; row skipped.`,
        });
        continue;
      }
      if (!loc) {
        if (active.length > 1) {
          issues.push({
            row: item.row,
            level: "error",
            message: `No location named "${item.location}". Add it in Settings → Locations or fix the name; row skipped.`,
          });
          continue;
        }
        loc = main;
        if (!unknown.has(item.location!.toLowerCase())) {
          unknown.add(item.location!.toLowerCase());
          issues.push({
            row: item.row,
            level: "warning",
            message: `Location "${item.location}" isn't one of yours; its counts go to ${main.name}.`,
          });
        }
      }
      const key = `${item.sku ? `sku:${item.sku.toLowerCase()}` : `h:${item.handle}:${item.values.join("/").toLowerCase()}`}@${loc.id}`;
      const prev = merged.get(key);
      if (prev) {
        prev.quantity += item.quantity;
        issues.push({
          row: item.row,
          level: "warning",
          message: `Counts from several locations are added together at ${loc.name}.`,
        });
        continue;
      }
      merged.set(key, { ...item, location_id: loc.id, location_name: loc.name });
    }
    return { ...parsed, items: [...merged.values()], issues };
  }

  private keyOf(
    kind: ImportKind,
    item: ProductDraft | CustomerDraft | InventoryDraft,
  ): string | null {
    if (kind === "products") return (item as ProductDraft).handle;
    if (kind === "customers") return (item as CustomerDraft).email;
    const i = item as InventoryDraft;
    return i.sku ? `sku:${i.sku.toLowerCase()}` : i.handle;
  }

  /** Which items already exist in the store (by handle, email, or SKU/handle). */
  private async existingKeys(
    kind: ImportKind,
    storeId: string,
    items: (ProductDraft | CustomerDraft | InventoryDraft)[],
  ): Promise<Set<string>> {
    const keys = items.map((i) => this.keyOf(kind, i)).filter((k): k is string => !!k);
    if (!keys.length) return new Set();
    if (kind === "products") {
      const rows = await this.prisma.product.findMany({
        where: { store_id: storeId, handle: { in: keys }, deleted_at: null },
        select: { handle: true },
      });
      return new Set(rows.map((r) => r.handle));
    }
    if (kind === "customers") {
      const rows = await this.prisma.customer.findMany({
        where: { store_id: storeId, email: { in: keys } },
        select: { email: true },
      });
      return new Set(rows.map((r) => r.email));
    }
    const skus = keys.filter((k) => k.startsWith("sku:")).map((k) => k.slice(4));
    const handles = keys.filter((k) => !k.startsWith("sku:"));
    const [byVariant, byProduct] = await Promise.all([
      this.prisma.productVariant.findMany({
        where: { store_id: storeId, deleted_at: null, sku: { in: skus, mode: "insensitive" } },
        select: { sku: true },
      }),
      this.prisma.product.findMany({
        where: { store_id: storeId, handle: { in: handles }, deleted_at: null },
        select: { handle: true },
      }),
    ]);
    return new Set([
      ...byVariant.map((v) => `sku:${(v.sku ?? "").toLowerCase()}`),
      ...byProduct.map((p) => p.handle),
    ]);
  }

  private describe(
    kind: ImportKind,
    item: ProductDraft | CustomerDraft | InventoryDraft,
    existing: Set<string>,
  ): ImportPreview["sample"][number] {
    const key = this.keyOf(kind, item);
    const exists = !!key && existing.has(key);
    if (kind === "products") {
      const p = item as ProductDraft;
      const bits = [
        p.options.length ? `${p.variants.length} variants` : "No variants",
        p.images.length ? `${p.images.length} image${p.images.length === 1 ? "" : "s"}` : null,
        p.status ? p.status[0]!.toUpperCase() + p.status.slice(1) : null,
      ];
      return { title: p.title, detail: bits.filter(Boolean).join(" · "), exists };
    }
    if (kind === "customers") {
      const c = item as CustomerDraft;
      const name = [c.first_name, c.last_name].filter(Boolean).join(" ");
      return {
        title: name || c.email,
        detail: [
          name ? c.email : null,
          c.address ? `${c.address.city}, ${c.address.country}` : null,
        ]
          .filter(Boolean)
          .join(" · "),
        exists,
      };
    }
    const i = item as InventoryDraft;
    return {
      title: i.title ?? i.sku ?? i.handle ?? "Item",
      detail: [
        i.sku ? `SKU ${i.sku}` : null,
        i.values.join(" / ") || null,
        i.location_name ?? null,
        `${i.is_on_hand ? "On hand" : "Available"}: ${i.quantity}`,
      ]
        .filter(Boolean)
        .join(" · "),
      exists,
    };
  }

  // ───────────── Run ─────────────

  async get(storeId: string, id: string): Promise<ImportJobView> {
    const job = await this.prisma.importJob.findFirst({ where: { id, store_id: storeId } });
    if (!job) throw AppException.notFound("Import");
    return this.view(job);
  }

  async start(id: string, updateExisting: boolean, actor: ImportActor): Promise<ImportJobView> {
    const job = await this.prisma.importJob.findFirst({ where: { id, store_id: actor.store_id } });
    if (!job) throw AppException.notFound("Import");
    if (job.status !== "ready")
      throw new AppException(
        ERROR_CODES.CONFLICT,
        "This import has already started.",
        HttpStatus.CONFLICT,
      );
    await this.handlers.get(job.kind as ImportKind)?.check(actor.store_id);
    await this.prisma.importJob.update({
      where: { id },
      data: { status: "running", update_existing: updateExisting },
    });
    return this.step(id, actor);
  }

  /** Works through the next rows for a few seconds; call again until status is "done". */
  async step(id: string, actor: ImportActor): Promise<ImportJobView> {
    const started = Date.now();
    // The admin runs steps one after another (it waits for each answer).
    const job = await this.prisma.importJob.findFirst({ where: { id, store_id: actor.store_id } });
    if (!job) throw AppException.notFound("Import");
    if (job.status !== "running") return this.view(job);

    const items = job.items as unknown as (ProductDraft | CustomerDraft | InventoryDraft)[];
    const issues = [...(job.issues as unknown as ImportIssue[])];
    const counts = {
      created: job.created,
      updated: job.updated,
      skipped: job.skipped,
      failed: job.failed,
    };
    const cache: StepCache = { categories: new Map(), collections: new Map(), images: new Map() };
    let position = job.position;
    const kind = job.kind as ImportKind;
    const handler = this.handlers.get(kind);
    const saved: { row: number }[] = [];

    while (position < items.length && Date.now() - started < STEP_BUDGET_MS) {
      const item = items[position]!;
      const note = (level: ImportIssue["level"], message: string) => {
        if (issues.length < MAX_ISSUES) issues.push({ row: item.row, level, message });
      };
      try {
        const outcome = handler
          ? await handler.save(item, {
              actor,
              update_existing: job.update_existing,
              note,
              image: (src, alt) => this.imageId(src, alt, actor, cache, note, handler.media_origin),
            })
          : kind === "products"
            ? await this.importProduct(item as ProductDraft, job, actor, cache, note)
            : kind === "customers"
              ? await this.importCustomer(
                  item as CustomerDraft,
                  job.update_existing,
                  actor.store_id,
                )
              : await this.importStock(item as InventoryDraft, job, actor, note);
        counts[outcome]++;
        if (outcome !== "skipped") saved.push(item);
      } catch (err) {
        counts.failed++;
        note(
          "error",
          `${handler ? handler.label(item) : this.label(kind, item)}: ${errorText(err)}`,
        );
        this.log.warn(`Import ${id} row ${item.row}: ${errorText(err)}`);
      }
      position++;
    }

    if (handler?.afterStep && saved.length)
      await handler
        .afterStep(actor.store_id, saved)
        .catch((err: unknown) => this.log.warn(`Import ${id} after step: ${errorText(err)}`));
    const done = position >= items.length;
    const savedJob = await this.prisma.importJob.update({
      where: { id },
      data: {
        position,
        ...counts,
        issues: issues as unknown as Prisma.InputJsonValue,
        ...(done ? { status: "done", finished_at: new Date(), items: [] } : {}),
      },
    });
    if (kind !== "customers" && (counts.created || counts.updated))
      await this.revalidator.notify([`${CATALOG_TAG}:${actor.store_id}`]).catch(() => undefined);
    return this.view(savedJob);
  }

  private label(kind: ImportKind, item: ProductDraft | CustomerDraft | InventoryDraft) {
    if (kind === "products") return (item as ProductDraft).title;
    if (kind === "customers") return (item as CustomerDraft).email;
    const i = item as InventoryDraft;
    return i.sku ?? i.handle ?? "Item";
  }

  private view(job: {
    id: string;
    kind: string;
    status: string;
    file_name: string;
    update_existing: boolean;
    total: number;
    position: number;
    created: number;
    updated: number;
    skipped: number;
    failed: number;
    issues: unknown;
    created_at: Date;
    finished_at: Date | null;
  }): ImportJobView {
    return {
      id: job.id,
      kind: job.kind as ImportKind,
      status: job.status as ImportJobView["status"],
      file_name: job.file_name,
      update_existing: job.update_existing,
      total: job.total,
      position: job.position,
      created: job.created,
      updated: job.updated,
      skipped: job.skipped,
      failed: job.failed,
      issues: (job.issues as ImportIssue[]).slice(0, 200),
      created_at: job.created_at.toISOString(),
      finished_at: job.finished_at?.toISOString() ?? null,
    };
  }

  // ───────────── Products ─────────────

  private async importProduct(
    p: ProductDraft,
    job: { id: string; update_existing: boolean; file_name: string },
    actor: ImportActor,
    cache: StepCache,
    note: (level: ImportIssue["level"], message: string) => void,
  ): Promise<Outcome> {
    const storeId = actor.store_id;
    const existing = p.handle
      ? await this.prisma.product.findFirst({
          where: { store_id: storeId, handle: p.handle, deleted_at: null },
          select: { id: true, product_type: true },
        })
      : null;
    if (existing && !job.update_existing) return "skipped";
    const ctx: ActorContext = {
      store_id: storeId,
      user_id: actor.user_id,
      request_id: actor.request_id,
      can_publish: actor.can_publish,
      can_adjust_inventory: false, // stock is set below, after the variants exist
    };

    // Organisation: categories and collections by name (created when missing).
    const category_ids = p.category ? [await this.categoryId(p.category, actor, cache)] : undefined;
    const collection_ids = p.collections.length
      ? await Promise.all(p.collections.map((c) => this.collectionId(c, actor, cache)))
      : undefined;

    // Pictures: downloaded once per link; a failed link is reported, not fatal.
    const media: { media_asset_id: string; alt_text: string | null }[] = [];
    const links = [
      ...p.images.map((i) => ({ src: i.src, alt: i.alt })),
      ...p.variants.flatMap((v) => (v.image ? [{ src: v.image, alt: null }] : [])),
    ];
    for (const img of links) {
      const assetId = await this.imageId(img.src, img.alt ?? p.title, actor, cache, note);
      if (assetId && !media.some((m) => m.media_asset_id === assetId))
        media.push({ media_asset_id: assetId, alt_text: img.alt });
    }

    const simple = p.options.length === 0;
    const first = p.variants[0]!;
    const variantFields = (v: ProductDraft["variants"][number]) => ({
      ...(v.sku !== null ? { sku: v.sku } : {}),
      ...(v.barcode !== null ? { barcode: v.barcode } : {}),
      ...(v.price_minor !== null ? { price_minor: v.price_minor } : {}),
      ...(v.compare_at_minor !== null ? { compare_at_minor: v.compare_at_minor } : {}),
      ...(v.cost_minor !== null ? { cost_minor: v.cost_minor } : {}),
      ...(v.track !== null ? { inventory_tracking: v.track } : {}),
      ...(v.continue_selling !== null ? { continue_selling: v.continue_selling } : {}),
    });
    /** Weight and customs details: only what the file has (variant updates take them). */
    const shippingFields = (v: ProductDraft["variants"][number]) => ({
      ...(v.weight != null ? { weight: v.weight, weight_unit: v.weight_unit ?? undefined } : {}),
      ...(v.hs_code != null ? { hs_code: v.hs_code } : {}),
      ...(v.country_of_origin != null ? { country_of_origin: v.country_of_origin } : {}),
    });
    const base = {
      title: p.title,
      description_html: p.body_html,
      ...(p.vendor !== null ? { vendor: p.vendor } : {}),
      tags: p.tags,
      ...(p.seo_title !== null ? { seo_title: p.seo_title } : {}),
      ...(p.seo_description !== null ? { seo_description: p.seo_description } : {}),
      ...(category_ids ? { category_ids } : {}),
      ...(collection_ids ? { collection_ids: [...new Set(collection_ids)] } : {}),
      ...(media.length ? { media } : {}),
      ...(p.taxable !== null ? { taxable: p.taxable } : {}),
    };

    let productId: string;
    const withSku = async <T>(fn: (dropSku: boolean) => Promise<T>) => {
      try {
        return await fn(false);
      } catch (err) {
        if (err instanceof AppException && /SKU/i.test(err.message)) {
          note(
            "warning",
            `${p.title}: SKU ${first.sku} is already used by another product; saved without it.`,
          );
          return fn(true);
        }
        throw err;
      }
    };
    if (!existing) {
      const created = await withSku((dropSku) =>
        this.products.create(
          productCreateSchema.parse({
            ...base,
            ...(p.handle ? { handle: p.handle } : {}),
            status: "draft",
            product_type: "simple",
            ...(simple ? { ...variantFields(first), ...(dropSku ? { sku: null } : {}) } : {}),
          }),
          ctx,
        ),
      );
      productId = created.id;
    } else {
      productId = existing.id;
      // Going from variants back to a single item: remove the options first.
      if (simple && existing.product_type === "variable")
        await this.variants.apply(productId, { options: [], confirm_removals: true }, actor);
      await withSku((dropSku) =>
        this.products.update(
          productId,
          productUpdateSchema.parse({
            ...base,
            ...(simple ? { ...variantFields(first), ...(dropSku ? { sku: null } : {}) } : {}),
          }),
          ctx,
        ),
      );
    }
    if (simple && Object.keys(shippingFields(first)).length) {
      const only = await this.prisma.productVariant.findFirst({
        where: { product_id: productId, deleted_at: null },
        orderBy: { position: "asc" },
        select: { id: true },
      });
      if (only)
        await this.variants
          .update(only.id, variantUpdateSchema.parse(shippingFields(first)), actor)
          .catch((err) =>
            note("warning", `${p.title}: weight or customs details left out. ${errorText(err)}`),
          );
    }
    if (p.requires_shipping !== null)
      await this.prisma.product.update({
        where: { id: productId },
        data: { requires_shipping: p.requires_shipping },
      });

    // Variants: create the options, keep only the combinations in the file, then set each one.
    const assetBySrc = new Map(links.map((l) => [l.src, cache.images.get(l.src) ?? null]));
    if (!simple) {
      await this.variants.apply(productId, { options: p.options, confirm_removals: true }, actor);
      const rows = await this.prisma.productVariant.findMany({
        where: { product_id: productId, deleted_at: null },
        include: { option_values: { include: { option_value: { include: { option: true } } } } },
      });
      const keyOf = (values: string[]) => values.map((v) => v.toLowerCase()).join(" / ");
      const byKey = new Map(
        rows.map((r) => [
          keyOf(
            [...r.option_values]
              .sort((a, b) => a.option_value.option.position - b.option_value.option.position)
              .map((ov) => ov.option_value.value),
          ),
          r,
        ]),
      );
      const wanted = new Set(p.variants.map((v) => keyOf(v.values)));
      const extra = rows.filter((r) => ![...wanted].some((k) => byKey.get(k)?.id === r.id));
      if (extra.length)
        await this.prisma.productVariant.updateMany({
          where: { id: { in: extra.map((r) => r.id) } },
          data: { deleted_at: new Date() },
        });
      for (const v of p.variants) {
        const row = byKey.get(keyOf(v.values));
        if (!row) continue;
        const fields = {
          ...variantFields(v),
          ...shippingFields(v),
          ...(v.image && assetBySrc.get(v.image)
            ? { media_asset_id: assetBySrc.get(v.image)! }
            : {}),
        };
        if (!Object.keys(fields).length) continue;
        try {
          await this.variants.update(row.id, variantUpdateSchema.parse(fields), actor);
        } catch (err) {
          if (fields.sku && err instanceof AppException && /SKU/i.test(err.message)) {
            note(
              "warning",
              `${p.title} (${v.values.join(" / ")}): SKU ${v.sku} is already used; saved without it.`,
            );
            const { sku: _drop, ...rest } = fields;
            if (Object.keys(rest).length)
              await this.variants.update(row.id, variantUpdateSchema.parse(rest), actor);
          } else note("warning", `${p.title} (${v.values.join(" / ")}): ${errorText(err)}`);
        }
      }
    }

    // Stock counts.
    if (p.variants.some((v) => v.qty !== null)) {
      if (!actor.can_adjust_inventory) {
        note(
          "warning",
          `${p.title}: stock counts were left out (you don't have permission to change stock).`,
        );
      } else {
        const live = await this.prisma.productVariant.findMany({
          where: { product_id: productId, deleted_at: null },
          include: { option_values: { include: { option_value: { include: { option: true } } } } },
        });
        for (const v of p.variants) {
          if (v.qty === null || v.track === false) continue;
          const row = simple
            ? live[0]
            : live.find(
                (r) =>
                  [...r.option_values]
                    .sort((a, b) => a.option_value.option.position - b.option_value.option.position)
                    .map((ov) => ov.option_value.value.toLowerCase())
                    .join(" / ") === v.values.map((x) => x.toLowerCase()).join(" / "),
              );
          if (!row) continue;
          if (!row.inventory_tracking)
            await this.prisma.productVariant.update({
              where: { id: row.id },
              data: { inventory_tracking: true },
            });
          await this.setStock(row.id, v.qty, job, actor);
        }
      }
    }

    // Publish last, once prices and variants are in place.
    const status = p.status ?? (existing ? null : "active");
    if (status && status !== "draft") {
      if (!actor.can_publish) {
        note("warning", `${p.title}: saved as a draft (you don't have permission to publish).`);
      } else {
        try {
          await this.products.update(productId, productUpdateSchema.parse({ status }), ctx);
        } catch (err) {
          note("warning", `${p.title}: saved as a draft. ${errorText(err)}`);
        }
      }
    } else if (status === "draft" && existing) {
      await this.products
        .update(productId, productUpdateSchema.parse({ status: "draft" }), ctx)
        .catch(() => undefined);
    }
    return existing ? "updated" : "created";
  }

  private async setStock(
    variantId: string,
    quantity: number,
    job: { id: string; file_name: string },
    actor: ImportActor,
    locationId?: string,
  ) {
    await this.prisma.$transaction(async (tx) => {
      try {
        await this.inventory.applyInTx(tx, {
          store_id: actor.store_id,
          variant_id: variantId,
          ...(locationId && { location_id: locationId }),
          mode: "set",
          quantity,
          type: "correction",
          reason: `Import: ${job.file_name}`.slice(0, 200),
          reference: { type: "import", id: job.id },
          actor_id: actor.user_id,
          request_id: actor.request_id,
        });
      } catch (err) {
        // Already at that count: nothing to record.
        if (!(err instanceof AppException && err.code === "INVENTORY_NO_CHANGE")) throw err;
      }
    });
  }

  private async categoryId(name: string, actor: ImportActor, cache: StepCache): Promise<string> {
    const key = name.toLowerCase();
    const hit = cache.categories.get(key);
    if (hit) return hit;
    const found = await this.prisma.category.findFirst({
      where: {
        store_id: actor.store_id,
        OR: [{ name: { equals: name, mode: "insensitive" } }, { handle: slugify(name) }],
      },
      select: { id: true },
    });
    const id =
      found?.id ??
      (
        await this.categories.create(
          categoryCreateSchema.parse({ name: name.slice(0, 120) }),
          actor,
        )
      ).id;
    cache.categories.set(key, id);
    return id;
  }

  private async collectionId(name: string, actor: ImportActor, cache: StepCache): Promise<string> {
    const key = name.toLowerCase();
    const hit = cache.collections.get(key);
    if (hit) return hit;
    const found = await this.prisma.collection.findFirst({
      where: {
        store_id: actor.store_id,
        OR: [{ title: { equals: name, mode: "insensitive" } }, { handle: slugify(name) }],
      },
      select: { id: true },
    });
    const id =
      found?.id ??
      (
        await this.collections.create(
          collectionCreateSchema.parse({ title: name.slice(0, 200), status: "active" }),
          actor,
        )
      ).id;
    cache.collections.set(key, id);
    return id;
  }

  private async imageId(
    src: string,
    alt: string,
    actor: ImportActor,
    cache: StepCache,
    note: (level: ImportIssue["level"], message: string) => void,
    origin: "library" | "review" = "library",
  ): Promise<string | null> {
    if (cache.images.has(src)) return cache.images.get(src)!;
    try {
      const file = await fetchImage(src);
      const asset = await this.media.upload(
        { buffer: file.buffer, originalname: file.name } as never,
        alt.slice(0, 500),
        actor,
        origin,
      );
      cache.images.set(src, asset.id);
      return asset.id;
    } catch (err) {
      note(
        "warning",
        `Image ${src.slice(0, 120)} ${err instanceof AppException ? `was skipped: ${err.message}` : errorText(err)}`,
      );
      cache.images.set(src, null);
      return null;
    }
  }

  // ───────────── Customers ─────────────

  private async importCustomer(
    c: CustomerDraft,
    updateExisting: boolean,
    storeId: string,
  ): Promise<Outcome> {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.customer.findUnique({
        where: { store_id_email: { store_id: storeId, email: c.email } },
        include: { addresses: { where: { is_default: true }, take: 1 } },
      });
      if (existing && !updateExisting) return "skipped";
      const data = {
        ...(c.first_name !== null ? { first_name: c.first_name } : {}),
        ...(c.last_name !== null ? { last_name: c.last_name } : {}),
        ...(c.phone !== null ? { phone: c.phone } : {}),
        ...(c.accepts_marketing !== null ? { accepts_marketing: c.accepts_marketing } : {}),
        ...(c.note !== null ? { note: c.note } : {}),
        ...(c.tags.length ? { tags: c.tags } : {}),
      };
      const customer = existing
        ? await tx.customer.update({ where: { id: existing.id }, data })
        : await tx.customer.create({ data: { store_id: storeId, email: c.email, ...data } });
      if (c.address) {
        const current = existing?.addresses[0];
        if (current)
          await tx.customerAddress.update({
            where: { id: current.id },
            data: { address: c.address },
          });
        else
          await tx.customerAddress.create({
            data: {
              store_id: storeId,
              customer_id: customer.id,
              address: c.address,
              is_default: true,
            },
          });
      }
      return existing ? "updated" : "created";
    });
  }

  // ───────────── Inventory ─────────────

  private async importStock(
    i: InventoryDraft,
    job: { id: string; file_name: string },
    actor: ImportActor,
    note: (level: ImportIssue["level"], message: string) => void,
  ): Promise<Outcome> {
    if (!actor.can_adjust_inventory)
      throw new AppException(
        ERROR_CODES.FORBIDDEN,
        "You don't have permission to change stock.",
        HttpStatus.FORBIDDEN,
      );
    const variants = await this.prisma.productVariant.findMany({
      where: {
        store_id: actor.store_id,
        deleted_at: null,
        product: { deleted_at: null },
        ...(i.sku
          ? { sku: { equals: i.sku, mode: "insensitive" } }
          : { product: { handle: i.handle!, deleted_at: null } }),
      },
      include: {
        option_values: { include: { option_value: { include: { option: true } } } },
        inventory: {
          where: i.location_id
            ? { location_id: i.location_id }
            : { location: { is_default: true } },
        },
      },
    });
    const match = i.sku
      ? variants[0]
      : (variants.find(
          (v) =>
            [...v.option_values]
              .sort((a, b) => a.option_value.option.position - b.option_value.option.position)
              .map((ov) => ov.option_value.value.toLowerCase())
              .join(" / ") === i.values.map((x) => x.toLowerCase()).join(" / "),
        ) ?? (i.values.length === 0 && variants.length === 1 ? variants[0] : undefined));
    if (!match) {
      note(
        "warning",
        `${i.sku ? `SKU ${i.sku}` : `${i.handle} ${i.values.join(" / ")}`}: no matching item in this store; skipped.`,
      );
      return "skipped";
    }
    if (!match.inventory_tracking) {
      await this.prisma.productVariant.update({
        where: { id: match.id },
        data: { inventory_tracking: true },
      });
      note("warning", `${i.sku ?? i.handle}: stock tracking was turned on.`);
    }
    if (i.location_id) {
      const loc = await this.prisma.inventoryLocation.findFirst({
        where: { id: i.location_id, store_id: actor.store_id, status: "active" },
        select: { id: true },
      });
      if (!loc) {
        note(
          "warning",
          `${i.sku ?? i.handle}: ${i.location_name ?? "that location"} is no longer active; skipped.`,
        );
        return "skipped";
      }
    }
    // "Available" excludes items held in checkouts: add those back to get on hand.
    const held = match.inventory[0]?.reserved ?? 0;
    await this.setStock(
      match.id,
      i.is_on_hand ? i.quantity : i.quantity + held,
      job,
      actor,
      i.location_id,
    );
    return "updated";
  }
}

interface StepCache {
  categories: Map<string, string>;
  collections: Map<string, string>;
  images: Map<string, string | null>;
}
