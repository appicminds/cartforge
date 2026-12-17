import { priceView } from "@/lib/money";

export function Price({
  product,
  currency,
  locale,
  size = "md",
  discount = null,
}: {
  product: {
    price_min_minor: number | null;
    price_max_minor: number | null;
    compare_at_min_minor: number | null;
  };
  currency: string;
  locale?: string;
  size?: "md" | "lg";
  /** "In the price line": the discount as plain muted text after the old price (50% OFF). */
  discount?: number | null;
}) {
  const p = priceView(product, currency, locale);
  if (!p) return <p className="text-muted">Price on request</p>;
  return (
    <p className={size === "lg" ? "text-xl" : "text-[0.95rem]"}>
      {p.compareAt ? (
        <>
          <span className="sr-only">Sale price </span>
          <span className="font-semibold text-sale">{p.label}</span>{" "}
          <span className="sr-only">Regular price </span>
          <s className="text-muted">{p.compareAt}</s>
          {discount ? (
            <>
              {" "}
              <span
                className="whitespace-nowrap text-[0.85em] uppercase tracking-[0.08em] text-muted [font-variant-numeric:lining-nums]"
                data-testid="price-discount"
              >
                {discount}% off
              </span>
            </>
          ) : null}
        </>
      ) : (
        <span>{p.label}</span>
      )}
    </p>
  );
}
