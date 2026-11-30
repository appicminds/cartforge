import type { SectionInstance } from "@cartforge/theme-engine";
import Link from "next/link";
import { storefront } from "@/lib/api";
import { Price } from "../price";
import { ContentBlocks } from "./content-blocks";
import { Slideshow } from "./slideshow";
import { ALIGN, bool, num, Shell, str, ThemeImg, ThemeLink, type SectionCtx } from "./shared";

const HEIGHT: Record<string, string> = {
  small: "min-h-[18rem] md:min-h-[24rem]",
  medium: "min-h-[24rem] md:min-h-[34rem]",
  large: "min-h-[30rem] md:min-h-[44rem]",
  adapt: "",
};
const TEXT_ALIGN: Record<string, string> = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
};
const POSITION: Record<string, string> = {
  "top-left": "justify-start items-start",
  "center-left": "justify-center items-start",
  "bottom-left": "justify-end items-start",
  center: "justify-center items-center",
  "bottom-center": "justify-end items-center",
  "center-right": "justify-center items-end",
};

export function ImageBanner({ section, ctx }: { section: SectionInstance; ctx: SectionCtx }) {
  const s = section.settings;
  const light = bool(s, "text_light");
  const hasImage = typeof s.image === "string" && !!ctx.theme.images[s.image as string];
  const adapt = str(s, "height") === "adapt" && hasImage;
  const fit = adapt ? "h-auto w-full" : "h-full w-full object-cover";
  return (
    <Shell section={section} as="section" className="relative overflow-hidden">
      <div className={`relative flex ${adapt ? "" : (HEIGHT[str(s, "height")] ?? HEIGHT.medium!)}`}>
        <div className={adapt ? "w-full" : "absolute inset-0"}>
          {s.mobile_image ? (
            <>
              <ThemeImg
                ctx={ctx}
                id={s.mobile_image}
                sizes="100vw"
                eager={ctx.first}
                className={`${fit} md:hidden`}
              />
              <ThemeImg
                ctx={ctx}
                id={s.image}
                sizes="100vw"
                eager={ctx.first}
                className={`${fit} hidden md:block`}
              />
            </>
          ) : (
            <ThemeImg ctx={ctx} id={s.image} sizes="100vw" eager={ctx.first} className={fit} />
          )}
        </div>
        {hasImage && (
          <div
            aria-hidden
            className="absolute inset-0 bg-black"
            style={{ opacity: num(s, "overlay", 30) / 100 }}
          />
        )}
        <div
          className={`${adapt ? "absolute inset-0" : "relative w-full"} z-10 sf-container flex flex-col gap-4 py-14 md:py-20 ${POSITION[str(s, "position")] ?? POSITION.center} ${TEXT_ALIGN[str(s, "alignment")] ?? "text-center"} ${hasImage && light ? "text-white [&_.sf-prose]:text-white" : ""}`}
        >
          <ContentBlocks blocks={section.blocks} h1={ctx.first} light={hasImage && light} />
        </div>
      </div>
    </Shell>
  );
}

export function SlideshowSection({ section, ctx }: { section: SectionInstance; ctx: SectionCtx }) {
  const s = section.settings;
  const slides = section.blocks.filter((b) => !b.disabled);
  if (!slides.length) return null;
  return (
    <Shell section={section} as="section" label="Slideshow" className="relative">
      <Slideshow
        autoplay={bool(s, "autoplay")}
        seconds={num(s, "speed", 5)}
        count={slides.length}
        height={HEIGHT[str(s, "height")] ?? HEIGHT.medium!}
      >
        {slides.map((b, i) => {
          const bs = b.settings;
          const hasImage = typeof bs.image === "string" && !!ctx.theme.images[bs.image as string];
          const Heading = ctx.first && i === 0 ? "h1" : "h2";
          return (
            <div key={b.id} data-cf-block={b.id} className="relative grid h-full w-full">
              <div className="absolute inset-0">
                {hasImage ? (
                  <ThemeImg
                    ctx={ctx}
                    id={bs.image}
                    sizes="100vw"
                    eager={ctx.first && i === 0}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div
                    aria-hidden
                    className="absolute inset-0 bg-gradient-to-br from-accent/80 to-ink/90"
                  />
                )}
              </div>
              <div
                aria-hidden
                className="absolute inset-0 bg-black"
                style={{ opacity: hasImage ? num(s, "overlay", 30) / 100 : 0 }}
              />
              <div
                className={`relative z-10 sf-container flex flex-col justify-center gap-4 py-16 text-white ${ALIGN[str(bs, "alignment")] ?? ALIGN.center}`}
              >
                {str(bs, "heading") && (
                  <Heading className="max-w-3xl text-4xl leading-[1.05] md:text-6xl">
                    {str(bs, "heading")}
                  </Heading>
                )}
                {str(bs, "subheading") && (
                  <p className="max-w-xl text-lg md:text-xl">{str(bs, "subheading")}</p>
                )}
                {str(bs, "button_label") && str(bs, "button_link") && (
                  <ThemeLink href={str(bs, "button_link")} className="sf-button">
                    {str(bs, "button_label")}
                  </ThemeLink>
                )}
              </div>
            </div>
          );
        })}
      </Slideshow>
    </Shell>
  );
}

export function Hero({ section, ctx }: { section: SectionInstance; ctx: SectionCtx }) {
  const s = section.settings;
  const Heading = ctx.first ? "h1" : "h2";
  const center = str(s, "alignment") === "center";
  return (
    <Shell section={section} as="section">
      <div
        className={`sf-container flex min-h-[22rem] flex-col justify-center gap-6 py-16 md:min-h-[30rem] md:py-24 ${center ? "items-center text-center" : "items-start"}`}
      >
        <Heading className="max-w-3xl text-4xl leading-[1.05] md:text-6xl">
          {str(s, "heading") || ctx.store.name}
        </Heading>
        {str(s, "subheading") && (
          <p className="max-w-xl text-lg text-muted md:text-xl">{str(s, "subheading")}</p>
        )}
        {str(s, "button_label") && str(s, "button_link") && (
          <ThemeLink href={str(s, "button_link")} className="sf-button">
            {str(s, "button_label")}
          </ThemeLink>
        )}
      </div>
    </Shell>
  );
}

const HERO_HEIGHT: Record<string, string> = {
  medium: "md:min-h-[34rem]",
  large: "md:min-h-[44rem]",
  full: "md:min-h-[calc(100svh-6rem)]",
};

/**
 * A full-width picture with a product list beside it: a dark, see-through
 * panel on the right on larger screens, a scrolling row under the picture on
 * phones.
 */
export async function HeroProducts({
  section,
  ctx,
}: {
  section: SectionInstance;
  ctx: SectionCtx;
}) {
  const s = section.settings;
  const hasImage = typeof s.image === "string" && !!ctx.theme.images[s.image as string];
  const all = await storefront.collections();
  const col = str(s, "collection")
    ? all.find((c) => c.handle === str(s, "collection"))
    : all.find((c) => c.product_count > 0);
  const products = col
    ? (await storefront.products({ collection: col.handle, page_size: num(s, "limit", 8) })).data
    : [];
  const Heading = ctx.first ? "h1" : "h2";
  const heading = str(s, "heading");
  const listHeading = str(s, "list_heading");
  const listId = `l-${section.id}`;
  const link = str(s, "button_link");
  return (
    <Shell section={section} as="section" label={heading || listHeading || "Banner"}>
      <div
        className={`relative flex flex-col md:block ${HERO_HEIGHT[str(s, "height")] ?? HERO_HEIGHT.large}`}
      >
        <div className="relative aspect-[4/3] md:absolute md:inset-0 md:aspect-auto">
          {s.mobile_image ? (
            <>
              <ThemeImg
                ctx={ctx}
                id={s.mobile_image}
                sizes="100vw"
                eager={ctx.first}
                className="h-full w-full object-cover md:hidden"
              />
              <ThemeImg
                ctx={ctx}
                id={s.image}
                sizes="100vw"
                eager={ctx.first}
                className="hidden h-full w-full object-cover md:block"
              />
            </>
          ) : (
            <ThemeImg
              ctx={ctx}
              id={s.image}
              sizes="100vw"
              eager={ctx.first}
              className="h-full w-full object-cover"
            />
          )}
          {hasImage && (
            <div
              aria-hidden
              className="absolute inset-0 bg-black"
              style={{ opacity: num(s, "overlay", 10) / 100 }}
            />
          )}
          {/* The whole picture links to the campaign when there's no button. */}
          {link && !str(s, "button_label") && (
            <ThemeLink href={link} className="absolute inset-0 z-[1]">
              <span className="sr-only">{heading || "Shop the collection"}</span>
            </ThemeLink>
          )}
          {(heading || str(s, "subheading") || str(s, "button_label")) && (
            <div className="absolute inset-0 z-[2] flex flex-col items-center justify-end gap-3 p-6 pb-10 text-center text-white md:right-[22rem] md:pb-16">
              {heading && (
                <Heading className="max-w-2xl text-3xl leading-tight md:text-5xl">
                  {heading}
                </Heading>
              )}
              {str(s, "subheading") && (
                <p className="max-w-xl md:text-lg">{str(s, "subheading")}</p>
              )}
              {str(s, "button_label") && link && (
                <ThemeLink href={link} className="sf-button">
                  {str(s, "button_label")}
                </ThemeLink>
              )}
            </div>
          )}
        </div>
        {products.length > 0 && (
          <div
            aria-labelledby={listHeading ? listId : undefined}
            className="relative z-[3] bg-bg/95 p-5 text-ink md:absolute md:bottom-6 md:right-6 md:top-6 md:flex md:w-80 md:flex-col md:bg-bg/80 md:backdrop-blur-md"
          >
            {listHeading && (
              <p id={listId} className="mb-4 text-xs font-medium uppercase tracking-[0.2em]">
                {listHeading}
              </p>
            )}
            <ul className="-mx-5 flex snap-x scroll-px-5 gap-4 overflow-x-auto px-5 md:mx-0 md:flex-1 md:flex-col md:gap-0 md:overflow-y-auto md:px-0">
              {products.map((p) => {
                const img = p.images[0];
                return (
                  <li
                    key={p.id}
                    className="relative flex w-56 shrink-0 snap-start items-center gap-3 md:w-auto md:border-b md:border-line/40 md:py-3"
                  >
                    <div className="h-16 w-12 shrink-0 overflow-hidden bg-surface">
                      {img && (
                        <img
                          src={img.thumb_url ?? img.medium_url ?? img.url}
                          alt=""
                          loading="lazy"
                          className="h-full w-full object-cover"
                        />
                      )}
                    </div>
                    <div className="min-w-0 flex-1 text-xs">
                      <p className="line-clamp-2 font-medium leading-snug">
                        <Link
                          href={`/products/${p.handle}`}
                          className="after:absolute after:inset-0 hover:underline"
                        >
                          {p.title}
                        </Link>
                      </p>
                      <div className="mt-1 opacity-80 [&_p]:text-xs">
                        {p.available ? (
                          <Price product={p} currency={p.currency} locale={ctx.store.locale} />
                        ) : (
                          <p>Sold out</p>
                        )}
                      </div>
                    </div>
                    <span
                      aria-hidden
                      className="hidden h-7 w-7 shrink-0 items-center justify-center rounded-full border border-current text-sm md:flex"
                    >
                      ›
                    </span>
                  </li>
                );
              })}
            </ul>
            {col && (
              <Link
                href={`/collections/${col.handle}`}
                className="sf-link mt-4 inline-block text-xs uppercase tracking-[0.2em]"
              >
                {str(s, "view_all_label") || "View all"}
              </Link>
            )}
          </div>
        )}
      </div>
    </Shell>
  );
}
