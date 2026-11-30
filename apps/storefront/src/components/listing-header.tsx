import type { ReactNode } from "react";
import { Breadcrumbs, type Crumb } from "./breadcrumbs";
import { ReadMore } from "./read-more";

/**
 * Title, description and breadcrumbs above a product listing (collections,
 * categories, all products). "classic": breadcrumbs, title on the left, full
 * description. "centered": centered title with a two-line description and
 * "Read more"; the breadcrumbs move into the listing's toolbar (see
 * `toolbarStart` on ProductListing).
 */
export function ListingHeader({
  layout,
  crumbs,
  title,
  description,
  children,
}: {
  layout: "classic" | "centered";
  crumbs: Crumb[];
  title: string;
  description?: string | null;
  children?: ReactNode;
}) {
  if (layout === "centered")
    return (
      <header className="mx-auto mb-10 flex max-w-3xl flex-col items-center text-center md:mb-14">
        <h1 className="text-2xl md:text-4xl">{title}</h1>
        {description && (
          <ReadMore html={description} className="mt-4 text-sm text-muted md:text-base" />
        )}
        {children && <div className="mt-6">{children}</div>}
      </header>
    );
  return (
    <header className="mb-10">
      <Breadcrumbs items={crumbs} />
      <h1 className="mt-4 text-3xl md:text-5xl">{title}</h1>
      {description && (
        <div
          className="sf-prose mt-4 max-w-2xl text-muted"
          // Sanitized by the API against an allow-list when saved.
          dangerouslySetInnerHTML={{ __html: description }}
        />
      )}
      {children && <div className="mt-6">{children}</div>}
    </header>
  );
}
