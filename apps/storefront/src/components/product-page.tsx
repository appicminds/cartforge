import { SECTIONS, appAllows, type SectionInstance } from "@cartforge/theme-engine";
import type { StorefrontProduct, StorefrontStore } from "@cartforge/types";
import { Breadcrumbs } from "./breadcrumbs";
import { ProductView } from "./product-view";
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
  const { siteUrl } = await site();
  const apps = store.apps ?? [];
  // App blocks (e.g. Star rating) show only while their app is installed.
  const blockDefs = SECTIONS.main_product?.blocks ?? [];
  const blocks = main?.blocks.filter(
    (b) => !b.disabled && appAllows(blockDefs.find((d) => d.type === b.type) ?? {}, apps),
  );
  // Reviews app: Google's review data (same cached call as the Product reviews section).
  const reviews =
    structuredData && apps.includes("reviews")
      ? await storefront.productReviews(product.handle).catch(() => null)
      : null;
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
  // Delivery estimate and offers: only fetched when the theme shows them.
  const shown = new Set((main?.blocks ?? []).filter((b) => !b.disabled).map((b) => b.type));
  const wantsExtras = shown.has("delivery") || shown.has("offer");
  const wantsHighlights = shown.has("review_highlights") && apps.includes("reviews");
  const [extras, cart, highlights] = await Promise.all([
    wantsExtras ? storefront.productExtras(product.id) : null,
    shown.has("delivery") && canBuy ? currentCart().catch(() => null) : null,
    wantsHighlights ? storefront.reviewHighlights(product.handle).catch(() => []) : [],
  ]);
  const cartSubtotal =
    cart && cart.cart.currency === product.currency ? cart.cart.subtotal_minor : 0;
  const crumbs = [
    { name: "Home", href: "/" },
    category
      ? { name: category.name, href: `/categories/${category.handle}` }
      : { name: "All products", href: "/products" },
    { name: product.title, href: `/products/${product.handle}` },
  ];
  return (
    <div className="sf-container pb-8 pt-4 md:py-12">
      {/* pt-4: on phones, as much space above the gallery as at its sides. */}
      {structuredData && (
        <>
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: jsonLd(productJsonLd(product, url, reviews?.rich_results)),
            }}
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
        blocks={blocks}
        galleryRight={main?.settings.gallery_position === "right"}
        stickyInfo={main?.settings.sticky_info !== false}
        related={related}
        extras={extras}
        cartSubtotal={cartSubtotal}
        whatsapp={store.whatsapp ?? null}
        gallery={{
          thumbnails: main?.settings.thumbnails === "large" ? "large" : "small",
          labels: main?.settings.thumbnail_labels === true,
          saleBadge: main?.settings.sale_badge === true,
          badgeTags: typeof main?.settings.badge_tags === "string" ? main.settings.badge_tags : "",
          caption: main?.settings.caption === true,
          swipe: main?.settings.mobile_swipe !== false,
          zoom: main?.settings.zoom !== false,
        }}
        stickyBar={main?.settings.sticky_buy_bar !== false}
        highlights={highlights}
        whatsappBanner={
          main?.settings.whatsapp_banner === false
            ? null
            : (typeof main?.settings.whatsapp_banner_text === "string" &&
                main.settings.whatsapp_banner_text.trim()) ||
              "Need help choosing? Chat with us on WhatsApp"
        }
      />
    </div>
  );
}
