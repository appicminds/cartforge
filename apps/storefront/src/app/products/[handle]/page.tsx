import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { ProductPage } from "@/components/product-page";
import { TemplateSections } from "@/components/theme/render";
import { lastSegment, storefront } from "@/lib/api";

type Props = { params: Promise<{ handle: string }> };

async function load(handle: string) {
  const r = await storefront.product(handle);
  // Renamed product: old links keep working (PRD §8.4 H, handle redirects).
  if (r.kind === "moved") permanentRedirect(`/products/${lastSegment(r.to)}`);
  if (r.kind === "not_found") notFound();
  return r.data;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const p = await load((await params).handle);
  const image = p.images[0];
  const path = `/products/${p.handle}`;
  // No description written: a short, unique one from the product's own details.
  const description =
    p.seo.description ||
    [
      p.title,
      p.options.map((o) => `${o.name}: ${o.values.slice(0, 6).join(", ")}`).join(". "),
      `Shop at ${(await storefront.store()).name}.`,
    ]
      .filter(Boolean)
      .join(". ")
      .slice(0, 160);
  return {
    title: p.seo.title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      title: p.seo.title,
      description,
      url: path,
      images: image
        ? [{ url: image.large_url ?? image.url, alt: image.alt ?? p.title }]
        : undefined,
    },
    twitter: { card: image ? "summary_large_image" : "summary" },
  };
}

export default async function Product({ params }: Props) {
  const { handle } = await params;
  const [product, store] = await Promise.all([load(handle), storefront.store()]);
  return (
    <TemplateSections
      template="product"
      suffix={product.template_suffix}
      product={product}
      main={(main) => <ProductPage product={product} store={store} main={main} />}
    />
  );
}
