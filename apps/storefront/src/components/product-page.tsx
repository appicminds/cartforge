import type { SectionInstance } from "@cartforge/theme-engine";
import type { StorefrontProduct, StorefrontStore } from "@cartforge/types";
import { Breadcrumbs } from "./breadcrumbs";
import { ProductView } from "./product-view";
import { storefront } from "@/lib/api";
import { site } from "@/lib/config";
import { breadcrumbJsonLd, jsonLd, productJsonLd } from "@/lib/seo";

/** Product detail shared by the live page and signed previews. */
export async function ProductPage({
  product,
  store,
  structuredData = true,
  canBuy = true,
  main,
}: {
  product: StorefrontProduct;
  store: StorefrontStore;
  structuredData?: boolean;
  canBuy?: boolean;
  /** The theme's "Product information" section (blocks and layout). */
  main?: SectionInstance;
}) {
  const { siteUrl } = await site();
  const url = `${siteUrl}/products/${product.handle}`;
  const category = product.categories[0];
  // "Complete the look" blocks: their chosen products, loaded here (the view is client-side).
  const related: Record<string, StorefrontProduct[]> = {};
  for (const b of main?.blocks ?? []) {
    if (b.type !== "complementary" || b.disabled) continue;
    const handles = (Array.isArray(b.settings.products) ? b.settings.products : []) as string[];
    const found = await Promise.all(
      handles.filter((h) => h !== product.handle).map((h) => storefront.product(h)),
    );
    related[b.id] = found.flatMap((r) => (r.kind === "ok" ? [r.data] : []));
  }
  const crumbs = [
    { name: "Home", href: "/" },
    category
      ? { name: category.name, href: `/categories/${category.handle}` }
      : { name: "All products", href: "/products" },
    { name: product.title, href: `/products/${product.handle}` },
  ];
  return (
    <div className="sf-container py-8 md:py-12">
      {structuredData && (
        <>
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{ __html: jsonLd(productJsonLd(product, url)) }}
          />
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: jsonLd(
                breadcrumbJsonLd(crumbs.map((c) => ({ name: c.name, url: `${siteUrl}${c.href}` }))),
              ),
            }}
          />
        </>
      )}
      {main?.settings.show_breadcrumbs !== false && (
        <div className="mb-6">
          <Breadcrumbs items={crumbs} />
        </div>
      )}
      <ProductView
        product={product}
        locale={store.locale}
        canBuy={canBuy}
        blocks={main?.blocks.filter((b) => !b.disabled)}
        galleryRight={main?.settings.gallery_position === "right"}
        stickyInfo={main?.settings.sticky_info !== false}
        related={related}
      />
    </div>
  );
}
