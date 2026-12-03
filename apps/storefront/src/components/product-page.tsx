import type { SectionInstance } from "@cartforge/theme-engine";
import type { StorefrontProduct, StorefrontStore } from "@cartforge/types";
import { Breadcrumbs } from "./breadcrumbs";
import { ProductView, type SizeGuidePage } from "./product-view";
import { storefront } from "@/lib/api";
import { currentCart } from "@/lib/commerce";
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
  const blocks = main?.blocks.filter((b) => !b.disabled);
  const has = (type: string) => !!blocks?.some((b) => b.type === type);
  const guideLink = blocks?.find((b) => b.type === "variant_picker")?.settings.size_guide;
  const guideHandle =
    typeof guideLink === "string" ? /^\/pages\/([a-z0-9-]+)\/?$/.exec(guideLink)?.[1] : undefined;
  // Only fetch what the theme's blocks will show.
  const [{ siteUrl }, extras, cart, guide] = await Promise.all([
    site(),
    canBuy && (has("social_proof") || has("bundle_offer") || has("delivery_estimate"))
      ? storefront.productExtras(product.handle)
      : null,
    canBuy && has("delivery_estimate") ? currentCart().catch(() => null) : null,
    guideHandle ? storefront.page(guideHandle) : null,
  ]);
  const sizeGuide: SizeGuidePage | null =
    guide?.kind === "ok" ? { title: guide.data.title, html: guide.data.body_html } : null;
  const url = `${siteUrl}/products/${product.handle}`;
  const category = product.categories[0];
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
      <div className="mb-6">
        <Breadcrumbs items={crumbs} />
      </div>
      <ProductView
        product={product}
        locale={store.locale}
        canBuy={canBuy}
        blocks={blocks}
        galleryRight={main?.settings.gallery_position === "right"}
        stickyInfo={main?.settings.sticky_info !== false}
        imageBadges={main?.settings.image_badges === true}
        extras={extras}
        cartSubtotal={
          cart && extras && cart.cart.currency === extras.currency ? cart.cart.subtotal_minor : null
        }
        sizeGuide={sizeGuide}
      />
    </div>
  );
}
