import type { Metadata } from "next";
import { notFound, permanentRedirect } from "next/navigation";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { ListingHeader } from "@/components/listing-header";
import { gridSettings, parseListParams, ProductListing } from "@/components/product-listing";
import { mainSection, TemplateSections } from "@/components/theme/render";
import { lastSegment, PRODUCT_SORTS, storefront } from "@/lib/api";

type Props = {
  params: Promise<{ handle: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function load(handle: string) {
  const r = await storefront.collection(handle);
  if (r.kind === "moved") permanentRedirect(`/collections/${lastSegment(r.to)}`);
  if (r.kind === "not_found") notFound();
  return r.data;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { handle } = await params;
  const { page } = parseListParams(await searchParams);
  const c = await load(handle);
  const path = `/collections/${c.handle}`;
  // Each page of a long listing gets its own title; an empty description gets a useful one.
  const title = page > 1 ? `${c.seo.title} – page ${page}` : c.seo.title;
  const description =
    c.seo.description || `Shop ${c.seo.title} at ${(await storefront.store()).name}.`;
  return {
    title,
    description,
    alternates: { canonical: page > 1 ? `${path}?page=${page}` : path },
    openGraph: {
      title,
      description,
      url: path,
      ...(c.image && {
        images: [{ url: c.image.large_url ?? c.image.url, alt: c.image.alt ?? "" }],
      }),
    },
  };
}

export default async function CollectionPage({ params, searchParams }: Props) {
  const { handle } = await params;
  const { sort, page } = parseListParams(await searchParams);
  const [c, store] = await Promise.all([load(handle), storefront.store()]);
  const main = await mainSection("collection", c.template_suffix);
  const g = gridSettings(main?.settings);
  const result = await storefront.products({
    collection: c.handle,
    sort,
    page,
    page_size: g.perPage,
  });
  const crumbs = [
    { name: "Home", href: "/" },
    { name: "Collections", href: "/collections" },
    { name: c.title },
  ];
  return (
    <TemplateSections
      template="collection"
      suffix={c.template_suffix}
      dynamic={{
        "collection.title": c.title,
        "collection.product_count": String(result.meta.total),
      }}
      main={() => (
        <div className="sf-container py-10 md:py-14">
          <ListingHeader
            layout={g.layout}
            crumbs={crumbs}
            title={c.title}
            description={g.showDescription ? c.description_html : null}
          />
          <div>
            <ProductListing
              result={result}
              sort={sort}
              basePath={`/collections/${c.handle}`}
              locale={store.locale}
              sorts={PRODUCT_SORTS}
              columns={g.columns}
              showSort={g.showSort}
              toolbarStart={g.layout === "centered" ? <Breadcrumbs items={crumbs} /> : undefined}
              empty={<p>This collection is empty right now.</p>}
            />
          </div>
        </div>
      )}
    />
  );
}
