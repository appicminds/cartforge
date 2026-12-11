import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/breadcrumbs";
import { ListingHeader } from "@/components/listing-header";
import { gridSettings, parseListParams, ProductListing } from "@/components/product-listing";
import { mainSection, TemplateSections } from "@/components/theme/render";
import { storefront } from "@/lib/api";
import { site } from "@/lib/config";
import { breadcrumbJsonLd, jsonLd } from "@/lib/seo";

type Props = {
  params: Promise<{ handle: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

async function load(handle: string) {
  const r = await storefront.category(handle);
  if (r.kind !== "ok") notFound();
  return r.data;
}

export async function generateMetadata({ params, searchParams }: Props): Promise<Metadata> {
  const { handle } = await params;
  const { page } = parseListParams(await searchParams);
  const c = await load(handle);
  const path = `/categories/${c.handle}`;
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

export default async function CategoryPage({ params, searchParams }: Props) {
  const { handle } = await params;
  const { sort, page } = parseListParams(await searchParams);
  const [c, store, { siteUrl }, main] = await Promise.all([
    load(handle),
    storefront.store(),
    site(),
    mainSection("collection"),
  ]);
  const g = gridSettings(main?.settings);
  const result = await storefront.products({
    category: c.handle,
    sort,
    page,
    page_size: g.perPage,
  });
  const crumbs = [
    { name: "Home", href: "/" },
    ...c.ancestors.map((a) => ({ name: a.name, href: `/categories/${a.handle}` })),
    { name: c.name, href: `/categories/${c.handle}` },
  ];
  return (
    <TemplateSections
      template="collection"
      dynamic={{
        "collection.title": c.name,
        "collection.product_count": String(result.meta.total),
      }}
      main={() => (
        <div className="sf-container py-10 md:py-14">
          <script
            type="application/ld+json"
            dangerouslySetInnerHTML={{
              __html: jsonLd(
                breadcrumbJsonLd(crumbs.map((x) => ({ name: x.name, url: `${siteUrl}${x.href}` }))),
              ),
            }}
          />
          <ListingHeader
            layout={g.layout}
            crumbs={crumbs}
            title={c.name}
            description={g.showDescription ? c.description_html : null}
          >
            {c.children.length > 0 && (
              <nav aria-label="Subcategories">
                <ul className="flex flex-wrap gap-2">
                  {c.children.map((ch) => (
                    <li key={ch.handle}>
                      <Link
                        href={`/categories/${ch.handle}`}
                        className="inline-flex min-h-10 items-center rounded-full border border-line px-4 text-sm hover:bg-surface"
                      >
                        {ch.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
          </ListingHeader>
          <div>
            <ProductListing
              result={result}
              sort={sort}
              basePath={`/categories/${c.handle}`}
              locale={store.locale}
              columns={g.columns}
              toolbarStart={g.layout === "centered" ? <Breadcrumbs items={crumbs} /> : undefined}
              showSort={g.showSort}
              empty={<p>No products in this category yet.</p>}
            />
          </div>
        </div>
      )}
    />
  );
}
