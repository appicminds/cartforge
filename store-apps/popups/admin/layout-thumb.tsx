import type { SignupLayout } from "@cartforge/types";
import { cn } from "@cartforge/ui";

/**
 * A small drawing of a layout for lists and the template gallery: where the photo, the
 * words and the field go. Neutral greys: on the store, the form takes the theme's look.
 */
export function LayoutThumb({ layout, className }: { layout: SignupLayout; className?: string }) {
  const lines = (
    <>
      <rect x="0" y="0" width="60%" height="7" rx="2" className="fill-fg/70" />
      <rect x="0" y="12" width="85%" height="4" rx="2" className="fill-fg/25" />
      <rect x="0" y="22" width="100%" height="9" rx="2" className="fill-surface stroke-fg/25" />
      <rect x="0" y="35" width="100%" height="9" rx="2" className="fill-primary/80" />
    </>
  );
  const page = <rect width="160" height="100" className="fill-surface-sunken" />;
  const dim = <rect width="160" height="100" className="fill-fg/20" />;
  let art;
  switch (layout) {
    case "classic_split":
    case "offset_frame":
    case "colour_panel":
      art = (
        <>
          {page}
          {dim}
          <rect x="22" y="16" width="116" height="68" rx="4" className="fill-surface" />
          <rect
            x={layout === "offset_frame" ? 28 : 22}
            y={layout === "offset_frame" ? 22 : 16}
            width={layout === "offset_frame" ? 42 : 48}
            height={layout === "offset_frame" ? 56 : 68}
            rx={layout === "offset_frame" ? 2 : 4}
            className="fill-fg/35"
          />
          {layout === "offset_frame" && (
            <rect x="32" y="26" width="42" height="56" rx="2" className="fill-none stroke-fg/40" />
          )}
          {layout === "colour_panel" && (
            <rect x="70" y="16" width="68" height="68" rx="4" className="fill-fg/80" />
          )}
          <svg x="80" y="28" width="50" height="46">
            {lines}
          </svg>
        </>
      );
      break;
    case "product_breakout":
      art = (
        <>
          {page}
          {dim}
          <rect x="30" y="22" width="92" height="62" rx="4" className="fill-surface" />
          <rect x="104" y="10" width="30" height="40" rx="3" className="fill-fg/40" />
          <svg x="40" y="34" width="56" height="46">
            {lines}
          </svg>
        </>
      );
      break;
    case "slide_in_card":
      art = (
        <>
          {page}
          <rect x="96" y="36" width="56" height="58" rx="4" className="fill-surface stroke-fg/15" />
          <rect x="96" y="36" width="56" height="18" rx="4" className="fill-fg/35" />
          <svg x="102" y="58" width="44" height="46">
            {lines}
          </svg>
        </>
      );
      break;
    case "top_bar":
      art = (
        <>
          {page}
          <rect width="160" height="16" className="fill-primary/80" />
          <rect x="16" y="6" width="50" height="4" rx="2" className="fill-surface/90" />
          <rect x="76" y="4" width="44" height="8" rx="2" className="fill-surface" />
          <rect x="124" y="4" width="20" height="8" rx="2" className="fill-surface/70" />
        </>
      );
      break;
    case "footer_form":
      art = (
        <>
          {page}
          <rect y="58" width="160" height="42" className="fill-fg/75" />
          <rect x="55" y="64" width="50" height="5" rx="2" className="fill-surface/90" />
          <rect x="40" y="74" width="56" height="9" rx="2" className="fill-surface" />
          <rect x="98" y="74" width="22" height="9" rx="2" className="fill-surface/60" />
        </>
      );
      break;
    case "exit_countdown":
      art = (
        <>
          {page}
          {dim}
          <rect x="40" y="10" width="80" height="80" rx="4" className="fill-surface" />
          <rect x="56" y="18" width="48" height="6" rx="2" className="fill-fg/70" />
          {[0, 1, 2, 3].map((i) => (
            <rect
              key={i}
              x={54 + i * 14}
              y="30"
              width="11"
              height="12"
              rx="2"
              className="fill-fg/20"
            />
          ))}
          <svg x="50" y="48" width="60" height="46">
            <rect
              x="0"
              y="0"
              width="100%"
              height="9"
              rx="2"
              className="fill-surface stroke-fg/25"
            />
            <rect x="0" y="13" width="100%" height="9" rx="2" className="fill-primary/80" />
          </svg>
        </>
      );
      break;
    default:
      art = (
        <>
          {page}
          {dim}
          <rect
            x="40"
            y="16"
            width="80"
            height="68"
            rx="4"
            className="fill-surface stroke-fg/30"
            strokeDasharray="4 3"
          />
          <path d="M80 42v16M72 50h16" className="stroke-fg/40" strokeWidth="2" />
        </>
      );
  }
  return (
    <svg
      aria-hidden
      viewBox="0 0 160 100"
      className={cn("aspect-[16/10] overflow-hidden rounded-md border border-border", className)}
    >
      {art}
    </svg>
  );
}
