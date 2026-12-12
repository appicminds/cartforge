/** Star rating in the Reviews star colour (the theme's accent unless the merchant set one). No hooks: works in server and client components. */

const STAR =
  "M12 2.5l2.94 5.96 6.56.95-4.75 4.63 1.12 6.54L12 17.5l-5.87 3.08 1.12-6.54L2.5 9.41l6.56-.95L12 2.5z";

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
            <svg viewBox="0 0 24 24" width={size} height={size} className="absolute inset-0">
              <path d={STAR} fill="none" stroke="currentColor" strokeWidth="1.5" />
            </svg>
            {fill > 0 && (
              <span
                className="absolute inset-y-0 left-0 overflow-hidden"
                style={{ width: `${fill * 100}%` }}
              >
                <svg viewBox="0 0 24 24" width={size} height={size}>
                  <path d={STAR} fill="currentColor" stroke="currentColor" strokeWidth="1.5" />
                </svg>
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
