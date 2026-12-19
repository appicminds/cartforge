/**
 * Colour options: which option names mean colour, and a swatch for a colour value. A value
 * can carry its own swatch (a hex the merchant picked); otherwise its name is looked up.
 */

/** Swatch colours for colour names (taxonomy colours plus common fashion ones). */
const NAMED: Record<string, string> = {
  beige: "#e8d9b5",
  black: "#111111",
  blue: "#1f4fd6",
  bronze: "#b87333",
  brown: "#7a4a2a",
  clear: "#ffffff",
  gold: "#c9a227",
  gray: "#8a8a8a",
  grey: "#8a8a8a",
  green: "#3c9a46",
  multicolor: "conic-gradient(#e33, #fc3, #3c6, #39f, #c3c, #e33)",
  navy: "#1f2a6b",
  orange: "#f07a1a",
  pink: "#f2a6c0",
  purple: "#7b3fb0",
  red: "#d62828",
  "rose gold": "#e0a899",
  silver: "#c0c0c0",
  white: "#ffffff",
  yellow: "#f5d21f",
  maroon: "#6d1a2a",
  burgundy: "#6d1a2a",
  wine: "#5e1a2b",
  olive: "#6b7a2f",
  cream: "#f6efdc",
  ivory: "#fbf6e9",
  nude: "#e3bc9a",
  mauve: "#b784a7",
  lilac: "#c8a2c8",
  mint: "#a8e6cf",
  teal: "#16807a",
  mustard: "#d1a128",
  khaki: "#b9a77a",
  charcoal: "#36454f",
  camel: "#c19a6b",
  rose: "#d98a94",
  emerald: "#1f8a5b",
  sand: "#d8c3a0",
  taupe: "#8b7d70",
  coral: "#f2735b",
  peach: "#f7b89a",
  lavender: "#b9a6e0",
  fuchsia: "#d6338f",
  magenta: "#c2187a",
  turquoise: "#2bb5b0",
  cyan: "#1fb6d6",
  lime: "#9acd32",
  coffee: "#5b3a29",
  denim: "#3b5b8c",
  petrol: "#1d4e5f",
  "off white": "#f4f1e8",
  "light blue": "#8ec5f0",
  "sky blue": "#87ceeb",
  "baby blue": "#a9d2f3",
  "royal blue": "#2b4fc4",
  "dark blue": "#1a2f73",
  "light pink": "#f7c6d4",
  "baby pink": "#f6c1cf",
  "dusty pink": "#d4a2a7",
  "hot pink": "#ff3d8b",
  "dark green": "#1f5a32",
  "light gray": "#cfcfcf",
  "light grey": "#cfcfcf",
  "dark gray": "#4a4a4a",
  "dark grey": "#4a4a4a",
};

/** "#1f4fd6": the only form a stored swatch takes. */
export const HEX_COLOR = /^#[0-9a-f]{6}$/i;

/** Option names that mean colour ("Color", "Colour", "Shades"). */
export const isColorOption = (name: string) => /^(colou?r|shade)s?$/i.test(name.trim());

/** A value's swatch: its own (stored) colour, else the colour its name stands for. */
export const colorSwatch = (value: string, own?: string | null): string | undefined =>
  (own && HEX_COLOR.test(own) ? own : undefined) ?? NAMED[value.trim().toLowerCase()];
