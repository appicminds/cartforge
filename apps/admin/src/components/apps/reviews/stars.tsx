import { Star } from "lucide-react";
import { cn } from "@cartforge/ui";

/** Read-only star row. The label carries the rating for screen readers. */
export function Stars({
  rating,
  size = "sm",
  className,
}: {
  rating: number;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const rounded = Math.round(rating * 2) / 2;
  return (
    <span
      role="img"
      aria-label={`${formatRating(rating)} out of 5 stars`}
      className={cn("inline-flex items-center gap-0.5 text-rating", className)}
    >
      {[1, 2, 3, 4, 5].map((n) => {
        const fill = rounded >= n ? "full" : rounded >= n - 0.5 ? "half" : "none";
        return (
          <span
            key={n}
            aria-hidden
            className={cn(
              "relative inline-block",
              size === "sm" && "size-3.5",
              size === "md" && "size-4",
              size === "lg" && "size-6",
            )}
          >
            <Star className="absolute inset-0 size-full text-border-strong" strokeWidth={1.5} />
            {fill !== "none" && (
              <span
                className="absolute inset-0 overflow-hidden"
                style={{ width: fill === "half" ? "50%" : "100%" }}
              >
                <Star
                  className="size-full fill-current"
                  strokeWidth={1.5}
                  style={{ width: "100%", minWidth: "100%" }}
                />
              </span>
            )}
          </span>
        );
      })}
    </span>
  );
}

export const formatRating = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Radio group of 1–5 stars for picking a rating. */
export function StarInput({
  value,
  onChange,
  invalid,
  labelledBy,
}: {
  value: number;
  onChange: (n: number) => void;
  invalid?: boolean;
  labelledBy: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-invalid={invalid || undefined}
      className="flex items-center gap-1"
    >
      {[1, 2, 3, 4, 5].map((n) => (
        <label
          key={n}
          className="cursor-pointer rounded-md p-0.5 text-rating has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus"
        >
          <input
            type="radio"
            name="rating"
            value={n}
            checked={value === n}
            onChange={() => onChange(n)}
            className="sr-only"
            aria-label={`${n} star${n === 1 ? "" : "s"}`}
          />
          <Star
            aria-hidden
            className={cn("size-6", n <= value ? "fill-current" : "text-border-strong")}
            strokeWidth={1.5}
          />
        </label>
      ))}
    </div>
  );
}
