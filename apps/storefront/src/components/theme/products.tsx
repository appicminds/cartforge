import type { SectionInstance } from "@cartforge/theme-engine";
import type { StorefrontProduct } from "@cartforge/types";
import Link from "next/link";
import { storefront } from "@/lib/api";
import { ProductCards, ProductGrid, productGridClass } from "../product-card";
import { CategoryTrack } from "./category-track";
import { LoadMoreGrid } from "./load-more-grid";
import { RecommendationTabs } from "./recommendation-tabs";
import { bool, LG_COLS, MD_COLS, num, SectionHeading, Shell, str, type SectionCtx } from "./shared";

const RATIO: Record<string, string> = {
  square: "aspect-square",
  portrait: "aspect-[4/5]",
  landscape: "aspect-[4/3]",
};

function Grid({
  section,
  ctx,
  title,
  href,
  linkLabel,
  products,
}: {
  section: SectionInstance;
  ctx: SectionCtx;
  title: string;
  href?: string;
  linkLabel?: string;
  products: StorefrontProduct[];
}) {
  const id = `h-${section.id}`;
  return (
    <Shell section={section} as="section" label={title || undefined}>
      <div className="sf-section sf-container">
        {title && <SectionHeading id={id} title={title} href={href} linkLabel={linkLabel} />}
        <ProductGrid
          products={products}
          locale={ctx.store.locale}
          eager={ctx.first ? 4 : 0}
          columns={num(section.settings, "columns", 4)}
        />
      </div>
    </Shell>
  );
}

export async function FeaturedCollection({
  section,
  ctx,
}: {
  section: SectionInstance;
  ctx: SectionCtx;
}) {
  const s = section.settings;
  const all = await storefront.collections();
  const col = str(s, "collection")
    ? all.find((c) => c.handle === str(s, "collection"))
    : all.find((c) => c.product_count > 0);
  if (!col) return null;
  const res = await storefront.products({ collection: col.handle, page_size: num(s, "limit", 4) });
  if (!res.data.length) return null;
  return (
    <Grid
      section={section}
      ctx={ctx}
      title={str(s, "heading") || col.title}
      href={bool(s, "show_view_all") ? `/collections/${col.handle}` : undefined}
      linkLabel={str(s, "view_all_label") || undefined}
      products={res.data}
    />
  );
}

export async function FeaturedProducts({
  section,
  ctx,
}: {
  section: SectionInstance;
  ctx: SectionCtx;
}) {
  const s = section.settings;
  const handles = (Array.isArray(s.products) ? s.products : []) as string[];
  const found = handles.length
    ? (await Promise.all(handles.map((h) => storefront.product(h))))
        .map((r) => (r.kind === "ok" ? r.data : null))
        .filter((p): p is StorefrontProduct => !!p)
    : (await storefront.products({ sort: "featured", page_size: 4 })).data;
  if (!found.length) return null;
  return <Grid section={section} ctx={ctx} title={str(s, "heading")} products={found} />;
}

export async function NewArrivals({ section, ctx }: { section: SectionInstance; ctx: SectionCtx }) {
  const s = section.settings;
  const limit = num(s, "limit", 8);
  const res = await storefront.products({ sort: "newest", page_size: limit });
  if (!res.data.length) return null;
  const title = str(s, "heading");
  if (!bool(s, "load_on_scroll"))
    return (
      <Grid
        section={section}
        ctx={ctx}
        title={title}
        href="/products?sort=newest"
        products={res.data}
      />
    );
  // "Load more products as shoppers scroll": the first page here, the rest as the shopper nears the end.
  return (
    <Shell section={section} as="section" label={title || undefined}>
      <div className="sf-section sf-container">
        {title && <SectionHeading title={title} href="/products?sort=newest" />}
        <LoadMoreGrid
          className={productGridClass(num(s, "columns", 4))}
          shown={res.data.length}
          pageSize={limit}
          max={num(s, "scroll_max", 48)}
          hasMore={res.meta.total_pages > 1}
          locale={ctx.store.locale}
        >
          <ProductCards products={res.data} locale={ctx.store.locale} eager={ctx.first ? 4 : 0} />
        </LoadMoreGrid>
      </div>
    </Shell>
  );
}

export async function ProductRecommendations({
  section,
  ctx,
}: {
  section: SectionInstance;
  ctx: SectionCtx;
}) {
  const s = section.settings;
  const p = ctx.product;
  if (!p) return null;
  const limit = num(s, "limit", 4);
  const category = p.categories[0]?.handle;
  let list = category ? (await storefront.products({ category, page_size: limit + 1 })).data : [];
  if (list.filter((x) => x.id !== p.id).length < 2)
    list = (await storefront.products({ sort: "newest", page_size: limit + 1 })).data;
  const others = list.filter((x) => x.id !== p.id).slice(0, limit);
  if (bool(s, "show_recently_viewed")) {
    const columns = num(s, "columns", 4);
    return (
      <Shell section={section} as="section" label={str(s, "heading") || "You may also like"}>
        <div className="sf-section sf-container">
          <RecommendationTabs heading={str(s, "heading")} current={p.handle} columns={columns}>
            {others.length ? (
              <ProductGrid products={others} locale={ctx.store.locale} columns={columns} />
            ) : (
              <p className="text-center text-muted">More products coming soon.</p>
            )}
          </RecommendationTabs>
        </div>
      </Shell>
    );
  }
  if (!others.length) return null;
  return <Grid section={section} ctx={ctx} title={str(s, "heading")} products={others} />;
}

function Tiles({
  section,
  title,
  tiles,
  ratio,
}: {
  section: SectionInstance;
  title: string;
  tiles: {
    key: string;
    href: string;
    name: string;
    count: number;
    image?: { url: string; medium_url: string | null };
  }[];
  ratio: string;
}) {
  const cols = Math.min(6, Math.max(1, num(section.settings, "columns", 3)));
  if (ratio === "circle")
    return (
      <Shell section={section} as="section" label={title || undefined}>
        <div className="sf-section sf-container">
          {title && <SectionHeading title={title} centered />}
          <ul
            className={`grid grid-cols-3 gap-3 sm:gap-5 ${MD_COLS[cols]} ${LG_COLS[cols]} lg:gap-6`}
          >
            {tiles.map((t) => (
              <li
                key={t.key}
                className="group relative aspect-square overflow-hidden rounded-full bg-surface"
              >
                {t.image && (
                  <img
                    src={t.image.medium_url ?? t.image.url}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.05]"
                  />
                )}
                <div aria-hidden className="absolute inset-0 bg-black/30" />
                <h3 className="absolute inset-0 flex items-center justify-center p-2 text-center font-body text-xs font-medium text-white sm:text-sm md:text-base">
                  <Link href={t.href} className="after:absolute after:inset-0">
                    {t.name}
                  </Link>
                </h3>
              </li>
            ))}
          </ul>
        </div>
      </Shell>
    );
  return (
    <Shell section={section} as="section" label={title || undefined}>
      <div className="sf-section sf-container">
        {title && <SectionHeading title={title} />}
        <ul className={`grid grid-cols-2 gap-4 lg:gap-6 ${MD_COLS[cols]} ${LG_COLS[cols]}`}>
          {tiles.map((t) => (
            <li
              key={t.key}
              className="group relative overflow-hidden rounded-[var(--sf-card-radius)] bg-surface"
            >
              <div className={RATIO[ratio] ?? RATIO.landscape}>
                {t.image && (
                  <img
                    src={t.image.medium_url ?? t.image.url}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover opacity-90 transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                )}
              </div>
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4 pt-12">
                <h3 className="font-body text-lg font-semibold text-white">
                  <Link href={t.href} className="after:absolute after:inset-0">
                    {t.name}
                  </Link>
                </h3>
                <p className="text-sm text-white/90">
                  {t.count} {t.count === 1 ? "product" : "products"}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </Shell>
  );
}

export async function CollectionList({ section }: { section: SectionInstance; ctx: SectionCtx }) {
  const s = section.settings;
  const chosen = (Array.isArray(s.collections) ? s.collections : []) as string[];
  const all = await storefront.collections();
  const list = chosen.length
    ? chosen
        .map((h) => all.find((c) => c.handle === h))
        .filter((c): c is (typeof all)[number] => !!c)
    : all.filter((c) => c.product_count > 0).slice(0, 6);
  if (!list.length) return null;
  return (
    <Tiles
      section={section}
      title={str(s, "heading")}
      ratio={str(s, "image_ratio")}
      tiles={list.map((c) => ({
        key: c.id,
        href: `/collections/${c.handle}`,
        name: c.title,
        count: c.product_count,
        // Chosen image, else a product photo from the collection (picked by the API).
        image: c.image ?? undefined,
      }))}
    />
  );
}

export async function CategoryList({ section }: { section: SectionInstance; ctx: SectionCtx }) {
  const s = section.settings;
  const all = await storefront.categories();
  const chosen = (Array.isArray(s.categories) ? s.categories : []) as string[];
  const useChosen = str(s, "source") === "chosen" && chosen.length > 0;
  const top = all.filter((c) => c.depth === 0 && c.product_count > 0);
  const limit = num(s, "limit", 6);
  const list = useChosen
    ? chosen
        .map((h) => all.find((c) => c.handle === h))
        .filter((c): c is (typeof all)[number] => !!c)
    : top.slice(0, limit);
  if (!list.length) return null;

  const title = str(s, "heading");
  const circle = str(s, "style") === "circle";
  const showCount = s.show_count !== false;
  const outline = s.circle_border !== false;
  const ratio = RATIO[str(s, "image_ratio")] ?? RATIO.landscape;
  const layout =
    (["grid", "slider", "mobile_slider"] as const).find((l) => l === str(s, "layout")) ?? "slider";
  const cols = Math.min(8, Math.max(2, num(s, "columns", 3)));
  // Automatic on mobile: 2 cards or 3 circles; a sliding row shows part of the next tile.
  const slidesOnMobile = layout !== "grid";
  const chosenMobile = Number(str(s, "mobile_columns"));
  const mobile =
    chosenMobile >= 1 && chosenMobile <= 4
      ? chosenMobile + (slidesOnMobile ? 0.3 : 0)
      : circle
        ? slidesOnMobile
          ? 3.5
          : 3
        : slidesOnMobile
          ? 1.6
          : 2;
  const tabletMax = layout === "slider" ? (circle ? 4.5 : 2.5) : circle ? 5 : 3;
  const perRow = { m: mobile, t: Math.min(cols, tabletMax), d: cols };
  const viewAll =
    !useChosen && s.show_view_all === true && top.length > limit
      ? { href: str(s, "view_all_link") || "/products", label: str(s, "view_all_label") }
      : null;

  const items = list.map((c) => {
    const img = c.image ? (
      <img
        src={c.image.medium_url ?? c.image.url}
        alt=""
        loading="lazy"
        className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.05]"
      />
    ) : (
      <span
        aria-hidden
        className="flex h-full w-full items-center justify-center font-heading text-3xl opacity-50"
      >
        {c.name.slice(0, 1).toUpperCase()}
      </span>
    );
    const count = `${c.product_count} ${c.product_count === 1 ? "product" : "products"}`;
    return {
      key: c.id,
      node: circle ? (
        <div className="group relative flex flex-col items-center gap-3 text-center">
          <div
            className={`aspect-square w-full overflow-hidden rounded-full bg-surface transition-shadow ${outline ? "ring-1 ring-black/5" : ""} group-hover:ring-2 group-hover:ring-[var(--sf-accent)]`}
          >
            {img}
          </div>
          <h3 className="font-body text-sm font-medium leading-tight md:text-base">
            <Link href={`/categories/${c.handle}`} className="after:absolute after:inset-0">
              {c.name}
            </Link>
          </h3>
        </div>
      ) : (
        <div className="group relative overflow-hidden rounded-[var(--sf-card-radius)] bg-surface">
          <div className={ratio}>{img}</div>
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 to-transparent p-4 pt-12">
            <h3 className="font-body text-lg font-semibold text-white">
              <Link href={`/categories/${c.handle}`} className="after:absolute after:inset-0">
                {c.name}
              </Link>
            </h3>
            {showCount && <p className="text-sm text-white/90">{count}</p>}
          </div>
        </div>
      ),
    };
  });

  return (
    <Shell section={section} as="section" label={title || undefined}>
      <div className="sf-section sf-container">
        {(title || viewAll) && (
          <SectionHeading
            title={title}
            size={str(s, "heading_size")}
            href={viewAll?.href}
            linkLabel={viewAll?.label || undefined}
          />
        )}
        <CategoryTrack
          items={items}
          layout={layout}
          perRow={perRow}
          autoplay={s.autoplay !== false}
          seconds={num(s, "autoplay_seconds", 3)}
          arrows={s.show_arrows !== false}
          label={title || "Categories"}
        />
      </div>
    </Shell>
  );
}
