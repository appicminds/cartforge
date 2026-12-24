import { iconMask } from "@/lib/review-icons";

/**
 * Star rating in the Reviews star colour (the theme's accent unless the merchant set one) and
 * icon (Settings → Look; `--sf-review-icon` from the store's review style). No hooks: works in
 * server and client components.
 */

/** The rating icon, filled and as an outline, as CSS masks in the current colour. */
export const FILL = `var(--sf-review-icon, ${iconMask("star", true)})`;
export const LINE = `var(--sf-review-icon-line, ${iconMask("star", false)})`;
export const mask = (m: string): React.CSSProperties => ({
  background: "currentColor",
  maskImage: m,
  WebkitMaskImage: m,
  maskSize: "100% 100%",
  WebkitMaskSize: "100% 100%",
  maskRepeat: "no-repeat",
  WebkitMaskRepeat: "no-repeat",
});

export const formatRating = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** `rating` 0–5 (decimals round to the nearest half star). Labelled for screen readers. */
export function Stars({
  rating,
  size = 16,
  className = "",
  label,
}: {
  rating: number;
  size?: number;
  className?: string;
  /** Overrides "4.5 out of 5 stars"; pass "" when the text next to the stars says it. */
  label?: string;
}) {
  const half = Math.round(rating * 2) / 2;
  const text = label ?? `${formatRating(Math.round(rating * 10) / 10)} out of 5 stars`;
  return (
    <span
      {...(text ? { role: "img", "aria-label": text } : { "aria-hidden": true })}
      className={`sf-stars inline-flex items-center gap-0.5 ${className}`}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const fill = half >= n ? 1 : half >= n - 0.5 ? 0.5 : 0;
        return (
          <span
            key={n}
            aria-hidden
            className="relative inline-block shrink-0"
            style={{ width: size, height: size }}
          >
            <span className="absolute inset-0" style={mask(LINE)} />
            {fill > 0 && (
              <span
                className="absolute inset-y-0 left-0 overflow-hidden"
                style={{ width: `${fill * 100}%` }}
              >
                <span className="block" style={{ width: size, height: size, ...mask(FILL) }} />
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

/** "24 reviews" */
export const reviewCount = (n: number) => `${n} review${n === 1 ? "" : "s"}`;
