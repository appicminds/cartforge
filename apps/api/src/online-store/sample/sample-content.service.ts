import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { Injectable, Logger } from "@nestjs/common";
import type { SampleContentProgress } from "@cartforge/types";
import {
  collectionCreateSchema,
  currencyExponent,
  productCreateSchema,
} from "@cartforge/validation";
import { validateTheme, type ThemeData } from "@cartforge/theme-engine";
import { CollectionsService } from "../../catalog/collections.service";
import { AppException } from "../../common/app-exception";
import { MediaService } from "../../media/media.service";
import { PrismaService } from "../../prisma/prisma.service";
import { ProductsService } from "../../products/products.service";
import { VariantsService } from "../../products/variants.service";
import { ThemesService } from "../themes.service";
import { AddonsService } from "../../catalog/addons.service";
import { LabelsService } from "../../catalog/labels.service";
import { SAMPLE_KITS, hasSampleContent } from "./kits";
import {
  NOOR_HERO,
  localPrice,
  type SampleAddon,
  type SampleCollection,
  type SampleLabels,
  type SampleProduct,
} from "./noor-kit";

/** apps/api/assets/noor, from both src/ (tests) and dist/ (server). */
const ASSETS = join(__dirname, "..", "..", "..", "assets", "noor");
const asset = (...parts: string[]) => readFile(join(ASSETS, ...parts));

export interface SampleActor {
  store_id: string;
  user_id: string;
  can_publish: boolean;
  request_id?: string;
}

/** Products created in one call; the admin calls again until `done`. */
const TIME_BUDGET_MS = 15_000;
/** Lets merchants find (and remove) sample products later. */
export const SAMPLE_TAG = "sample";

/**
 * "Add sample products" for a theme: creates the theme's sample collections and
 * products (with their photos) in the store, then fills the theme's empty
 * banner pictures. Safe to repeat: anything already there (same handle) is
 * skipped, and work is done in short steps to stay within request time limits.
 */
@Injectable()
export class SampleContentService {
  private readonly log = new Logger(SampleContentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly themes: ThemesService,
    private readonly products: ProductsService,
    private readonly variants: VariantsService,
    private readonly collections: CollectionsService,
    private readonly media: MediaService,
    private readonly addons: AddonsService,
    private readonly labels: LabelsService,
  ) {}

  async status(storeId: string, themeId: string): Promise<SampleContentProgress> {
    const theme = await this.theme(storeId, themeId);
    const kit = SAMPLE_KITS[theme.preset]!;
    const existing = await this.existingProducts(storeId, kit.products);
    return {
      done: existing.size === kit.products.length && !this.needsBanners(theme.data),
      products_total: kit.products.length,
      products_added: existing.size,
      collections_total: kit.collections.length,
    };
  }

  async step(themeId: string, actor: SampleActor): Promise<SampleContentProgress> {
    if (!actor.can_publish)
      throw AppException.forbidden(
        "You need permission to publish products to add sample products.",
      );
    const started = Date.now();
    const theme = await this.theme(actor.store_id, themeId);
    const kit = SAMPLE_KITS[theme.preset]!;
    const store = await this.prisma.store.findUniqueOrThrow({
      where: { id: actor.store_id },
      select: { currency: true },
    });

    const collectionIds = await this.ensureCollections(kit.collections, actor);
    await this.ensureAddons(kit.addons, [...collectionIds.values()], store.currency, actor);
    if (kit.labels) await this.ensureLabels(kit.labels, collectionIds, actor);
    const existing = await this.existingProducts(actor.store_id, kit.products);
    for (const p of kit.products) {
      if (existing.has(p.handle)) continue;
      if (Date.now() - started > TIME_BUDGET_MS) break;
      await this.createProduct(p, collectionIds, store.currency, actor);
      existing.add(p.handle);
    }

    const allProducts = existing.size === kit.products.length;
    let data = theme.data;
    if (allProducts && this.needsBanners(data) && Date.now() - started < TIME_BUDGET_MS) {
      data = await this.fillBanners(themeId, data, actor);
    }
    return {
      done: allProducts && !this.needsBanners(data),
      products_total: kit.products.length,
      products_added: existing.size,
      collections_total: kit.collections.length,
    };
  }

  // ───────────── Steps ─────────────

  /**
   * Sample labels: the store's default list, the kit's automatic labels switched on, and
   * collection rules. A label the merchant already set rules for is left alone.
   */
  private async ensureLabels(
    kit: SampleLabels,
    collectionIds: Map<string, string>,
    actor: SampleActor,
  ) {
    await this.labels.ensureDefaults(this.prisma, actor.store_id);
    const rows = await this.prisma.label.findMany({
      where: { store_id: actor.store_id },
      include: { collections: { select: { collection_id: true } } },
    });
    const byKey = new Map(rows.map((r) => [r.key, r]));
    const ctx = { store_id: actor.store_id, user_id: actor.user_id, request_id: actor.request_id };
    const keys = new Set([...kit.enable, ...kit.rules.map((r) => r.label)]);
    for (const key of keys) {
      const l = byKey.get(key);
      if (!l) continue;
      const wanted = kit.rules
        .filter((r) => r.label === key)
        .map((r) => collectionIds.get(r.collection))
        .filter((id): id is string => !!id);
      const enable = kit.enable.includes(key) && !l.enabled;
      const addRules = wanted.length > 0 && l.collections.length === 0;
      if (!enable && !addRules) continue;
      const view = this.labels.view({ ...l, _count: { products: 0 } });
      await this.labels.update(
        l.id,
        {
          name: view.name,
          style: view.style,
          bg_color: view.bg_color,
          text_color: view.text_color,
          enabled: enable ? true : view.enabled,
          days: view.days,
          collection_ids: addRules ? wanted : view.collection_ids,
          translations: view.translations,
        },
        ctx,
      );
    }
  }

  /**
   * Sample add-ons (e.g. Sheila), shown on the sample collections' products.
   * Skipped when the store already has a group with that name.
   */
  private async ensureAddons(
    list: SampleAddon[],
    collectionIds: string[],
    currency: string,
    actor: SampleActor,
  ) {
    if (!list.length || !collectionIds.length) return;
    const have = await this.prisma.addonGroup.findMany({
      where: { store_id: actor.store_id, name: { in: list.map((a) => a.name) } },
      select: { name: true },
    });
    const minor = (v: number) => Math.round(v * 10 ** currencyExponent(currency));
    for (const a of list) {
      if (have.some((h) => h.name === a.name)) continue;
      await this.addons.create(
        {
          name: a.name,
          heading: a.heading,
          style: "cards",
          applies_to: "collections",
          collection_ids: collectionIds,
          product_ids: [],
          excluded_product_ids: [],
          active: true,
          options: a.options.map((o, i) => ({
            label: o.label,
            description: o.description,
            tag: o.tag,
            kind: "fixed",
            price_minor: minor(localPrice(o.price, currency)),
            linked_variant_id: null,
            is_default: i === 0,
          })),
        },
        {
          store_id: actor.store_id,
          user_id: actor.user_id,
          request_id: actor.request_id ?? "sample",
        },
      );
    }
  }

  private async theme(storeId: string, id: string) {
    const t = await this.prisma.theme.findFirst({
      where: { id, store_id: storeId },
      select: { preset: true, data: true },
    });
    if (!t) throw AppException.notFound("Theme");
    if (!hasSampleContent(t.preset))
      throw AppException.validation(
        [
          {
            path: "theme",
            message: "This theme doesn't come with sample products.",
            code: "invalid",
          },
        ],
        "This theme doesn't come with sample products.",
      );
    return { preset: t.preset, data: validateTheme(t.data, false).theme };
  }

  private async existingProducts(storeId: string, list: SampleProduct[]) {
    const rows = await this.prisma.product.findMany({
      where: { store_id: storeId, deleted_at: null, handle: { in: list.map((p) => p.handle) } },
      select: { handle: true },
    });
    return new Set(rows.map((r) => r.handle));
  }

  private async ensureCollections(list: SampleCollection[], actor: SampleActor) {
    const rows = await this.prisma.collection.findMany({
      where: { store_id: actor.store_id, handle: { in: list.map((c) => c.handle) } },
      select: { id: true, handle: true },
    });
    const ids = new Map(rows.map((r) => [r.handle, r.id]));
    for (const c of list) {
      if (ids.has(c.handle)) continue;
      const image = c.image
        ? await this.media.upload(
            { buffer: await asset("collections", c.image), originalname: c.image },
            c.title,
            actor,
          )
        : null;
      const created = await this.collections.create(
        collectionCreateSchema.parse({
          title: c.title,
          handle: c.handle,
          description_html: `<p>${c.description}</p>`,
          status: "active",
          sort_order: "manual",
          ...(image ? { image_asset_id: image.id } : {}),
        }),
        actor,
      );
      ids.set(c.handle, created.id);
    }
    return ids;
  }

  private async createProduct(
    p: SampleProduct,
    collectionIds: Map<string, string>,
    currency: string,
    actor: SampleActor,
  ) {
    const photo = await this.media.upload(
      { buffer: await asset("products", p.photo), originalname: p.photo },
      p.title,
      actor,
    );
    const minor = (v: number) => Math.round(v * 10 ** currencyExponent(currency));
    const product = await this.products.create(
      productCreateSchema.parse({
        title: p.title,
        handle: p.handle,
        description_html: p.description,
        product_type: "simple",
        status: "active",
        price_minor: minor(localPrice(p.price, currency)),
        // Sold out: stock is tracked and there is none (variants copy this).
        inventory_tracking: !!p.sold_out,
        ...(p.sold_out ? { inventory_quantity: 0 } : {}),
        collection_ids: p.collections.map((h) => collectionIds.get(h)!).filter(Boolean),
        tags: [...p.tags, SAMPLE_TAG],
        media: [{ media_asset_id: photo.id, alt_text: p.title }],
      }),
      actor,
    );
    if (p.options.length) await this.variants.apply(product.id, { options: p.options }, actor);
  }

  /**
   * Home page pictures that are still empty: banners get the campaign photo,
   * image-with-text and column pictures get product photos.
   */
  private emptySlots(data: ThemeData) {
    const slots: { target: { settings: Record<string, unknown> }; file: string[]; alt: string }[] =
      [];
    const photos = SAMPLE_KITS.noor!.products.map((p) => p.photo);
    let next = 0;
    const photo = () => ["products", photos[(next++ * 7) % photos.length]!];
    const banner = ["", NOOR_HERO];
    for (const s of data.templates.home) {
      if (s.type === "slideshow")
        for (const b of s.blocks)
          if (!b.settings.image) slots.push({ target: b, file: banner, alt: "Abayas" });
      if ((s.type === "hero_products" || s.type === "image_banner") && !s.settings.image)
        slots.push({ target: s, file: banner, alt: "Abayas" });
      if (s.type === "image_with_text" && !s.settings.image)
        slots.push({ target: s, file: photo(), alt: "An abaya from the collection" });
      if (s.type === "multicolumn")
        for (const b of s.blocks)
          if (!b.settings.image)
            slots.push({ target: b, file: photo(), alt: "An abaya from the collection" });
    }
    return slots;
  }

  private needsBanners(data: ThemeData) {
    return this.emptySlots(data).length > 0;
  }

  private async fillBanners(themeId: string, data: ThemeData, actor: SampleActor) {
    const next = structuredClone(data);
    const uploaded = new Map<string, string>();
    for (const slot of this.emptySlots(next)) {
      const key = slot.file.join("/");
      let id = uploaded.get(key);
      if (!id) {
        const name = slot.file[slot.file.length - 1]!;
        id = (
          await this.media.upload(
            { buffer: await asset(...slot.file.filter(Boolean)), originalname: `noor-${name}` },
            slot.alt,
            actor,
          )
        ).id;
        uploaded.set(key, id);
      }
      slot.target.settings.image = id;
    }
    await this.themes.save(actor.store_id, themeId, next);
    this.log.log(`Sample banners added to theme ${themeId}`);
    return next;
  }
}
