import type { StorefrontLabel } from "@cartforge/types";

/**
 * A product's merchandising labels ("Exclusive", "New to sale"): small caps, widely tracked,
 * styled per label (neutral, soft tint, dark). The same everywhere a product appears.
 */
export function ProductLabels({
  labels,
  className = "",
  size = "sm",
}: {
  labels: StorefrontLabel[] | undefined;
  className?: string;
  size?: "sm" | "md";
}) {
  if (!labels?.length) return null;
  return (
    <ul className={`flex flex-wrap gap-1 ${className}`} data-testid="product-labels">
      {labels.map((l) => (
        <li
          key={l.key}
          data-label={l.key}
          className={`sf-label sf-label-${l.style} ${size === "md" ? "px-2.5 py-1 text-[0.7rem]" : "px-2 py-[0.2rem] text-[0.62rem]"}`}
          // Custom labels carry their own colours (checked as #rrggbb by the API).
          style={
            l.style === "custom" && l.bg && l.fg ? { background: l.bg, color: l.fg } : undefined
          }
        >
          {l.text}
        </li>
      ))}
    </ul>
  );
}
