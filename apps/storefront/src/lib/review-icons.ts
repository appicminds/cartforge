import type { ReviewStarIcon } from "@cartforge/types";

/** SVG shapes for the rating icon (Settings → Look), on a 24 × 24 grid. Fixed strings only. */
const SHAPES: Record<ReviewStarIcon, string> = {
  star: '<path d="M12 2.5l2.94 5.96 6.56.95-4.75 4.63 1.12 6.54L12 17.5l-5.87 3.08 1.12-6.54L2.5 9.41l6.56-.95L12 2.5z"/>',
  heart:
    '<path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.9 3.6 4.5 7 4.5c2 0 3.6 1.1 5 3 1.4-1.9 3-3 5-3 3.4 0 5.6 3.4 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/>',
  paw: '<ellipse cx="12" cy="16" rx="5" ry="4.2"/><ellipse cx="5.5" cy="10.5" rx="2" ry="2.6"/><ellipse cx="9.5" cy="5.8" rx="2" ry="2.6"/><ellipse cx="14.5" cy="5.8" rx="2" ry="2.6"/><ellipse cx="18.5" cy="10.5" rx="2" ry="2.6"/>',
  circle: '<circle cx="12" cy="12" r="8.5"/>',
};

const svg = (icon: ReviewStarIcon, filled: boolean) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="${filled ? "#000" : "none"}" stroke="#000" stroke-width="1.5">${SHAPES[icon]}</svg>`;

/** A CSS url() of the icon, filled or as an outline, for use as a mask. */
export const iconMask = (icon: ReviewStarIcon, filled: boolean) =>
  `url("data:image/svg+xml,${encodeURIComponent(svg(icon, filled))}")`;
