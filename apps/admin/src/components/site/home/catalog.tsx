import { Package, Percent, SlidersHorizontal } from "lucide-react";
import { Chip, Eyebrow, IconBadge, Opt, Row } from "../ui";

/** "Section — Catalog, Collections & Offers": three dark cards with product UI. */
export function Catalog() {
  return (
    <section
      aria-labelledby="catalog-title"
      className="band-rise overflow-hidden bg-ink-soft text-fg-inverse"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(800px 456px at 0% 33%, rgb(251 122 60 / 0.14), rgb(194 65 12 / 0.06) 55%, transparent 100%)",
        }}
      />
      <div className="container-x relative flex flex-col gap-14 py-20 sm:py-28">
        <div className="flex flex-col items-center gap-4 text-center">
          <Eyebrow>Catalog &amp; promotions engine</Eyebrow>
          <h2 id="catalog-title" className="display-section max-w-[980px]">
            Custom products, collections &amp; offers built to convert
          </h2>
          <p className="max-w-[760px] text-lg leading-[1.5] text-fg-inverse-muted sm:text-xl">
            Create custom product options and variants, organize drops into smart collections, and
            launch targeted sales on specific products or categories—all built into ShopsYard.
          </p>
        </div>
        <div className="grid gap-[26px] lg:grid-cols-3">
          <Card
            icon={SlidersHorizontal}
            step="01 · Custom products"
            title="Variants & custom options"
            text="Sell physical or made-to-order goods with sizes, lengths, color swatches, and custom buyer notes."
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[15px] font-semibold leading-5">Velvet Kaftan · Custom</span>
              <Chip className="px-2 py-[3px]">42 in stock</Chip>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-fg-muted">Size:</span>
              <Opt soft>S</Opt>
              <Opt active>M</Opt>
              <Opt soft>L</Opt>
              <Opt soft>XL</Opt>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="text-xs font-medium text-fg-muted">Length:</span>
              <Opt soft>52&quot;</Opt>
              <Opt accent>54&quot;</Opt>
              <Opt soft>56&quot;</Opt>
            </div>
            <Row className="border border-line bg-paper-2 px-3 py-[9px] text-xs font-medium leading-4">
              <span>Monogram: &quot;Gold cuff trim&quot;</span>
              <span className="text-ember">+$15</span>
            </Row>
          </Card>
          <Card
            icon={Package}
            step="02 · Collections"
            title="Smart & curated drops"
            text="Group products manually or set automatic rules by tag, price, or stock to power seasonal edits."
          >
            <Row className="bg-ember-soft py-[7px]">
              <span className="text-xs font-medium leading-4 text-ember">
                Rule: Tag = &quot;Velvet&quot; &amp; In Stock
              </span>
            </Row>
            {(
              [
                [
                  "The Velvet Edit",
                  "14 items",
                  <Chip key="c" className="px-2 py-[3px]">
                    Live
                  </Chip>,
                ],
                [
                  "Best Sellers",
                  "8 items",
                  <Chip key="c" tone="outline" className="px-2 py-[3px]">
                    Auto
                  </Chip>,
                ],
                [
                  "Eid VIP Capsule",
                  "12 items",
                  <Chip key="c" tone="outline" className="px-2 py-[3px]">
                    Scheduled
                  </Chip>,
                ],
              ] as const
            ).map(([name, count, chip]) => (
              <Row key={name}>
                <span className="flex flex-col gap-px">
                  <span className="text-sm leading-5">{name}</span>
                  <span className="text-xs font-medium leading-4 text-fg-muted">{count}</span>
                </span>
                {chip}
              </Row>
            ))}
          </Card>
          <Card
            icon={Percent}
            step="03 · Sales & offers"
            title="Target specific products"
            text="Create flash sales, collection-wide markdowns, BOGO offers, and promo codes with scheduled dates."
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[15px] font-semibold leading-5">Winter Flash Offer</span>
              <Chip className="px-2 py-[3px]">Active</Chip>
            </div>
            {[
              ["Discount", "25% off · Automatic", true],
              ["Applies to", "Collection: Velvet Edit", false],
              ["Specific SKU", "3 selected abayas", false],
              ["Schedule", "Dec 10 – Dec 15", false],
            ].map(([k, v, hot]) => (
              <Row
                key={k as string}
                className={`py-[7px] text-xs font-medium leading-4 ${hot ? "bg-ember-soft" : "bg-paper-2"}`}
              >
                <span className="text-fg-muted">{k}</span>
                <span className={hot ? "text-ember" : ""}>{v}</span>
              </Row>
            ))}
          </Card>
        </div>
      </div>
    </section>
  );
}

function Card({
  icon,
  step,
  title,
  text,
  children,
}: {
  icon: typeof Package;
  step: string;
  title: string;
  text: string;
  children: React.ReactNode;
}) {
  return (
    <article className="flex min-h-[536px] flex-col justify-between gap-8 rounded-[var(--radius-lg)] border border-line-dark bg-ink-2 p-7">
      <div className="flex flex-col gap-3">
        <IconBadge icon={icon} />
        <Eyebrow>{step}</Eyebrow>
        <h3 className="heading-md">{title}</h3>
        <p className="text-base leading-[25px] text-fg-inverse-muted">{text}</p>
      </div>
      <div className="flex h-[248px] flex-col justify-between rounded-[var(--radius-md)] bg-paper p-[18px] text-fg">
        {children}
      </div>
    </article>
  );
}
