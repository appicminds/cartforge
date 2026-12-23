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

/**
 * Standard colours a store colour can count as (Shopify's base colours), so "Crimson"
 * is found when a shopper looks for red. A colour can count as several ("Navy stripe").
 */
export const BASE_COLORS = [
  "Beige",
  "Black",
  "Blue",
  "Bronze",
  "Brown",
  "Clear",
  "Gold",
  "Gray",
  "Green",
  "Multicolor",
  "Navy",
  "Orange",
  "Pink",
  "Purple",
  "Red",
  "Rose gold",
  "Silver",
  "White",
  "Yellow",
] as const;
export type BaseColor = (typeof BASE_COLORS)[number];

/** Words in a colour's name that say which base colour it is. */
const WORDS: Record<string, BaseColor> = {
  beige: "Beige",
  sand: "Beige",
  cream: "Beige",
  ivory: "Beige",
  nude: "Beige",
  khaki: "Beige",
  camel: "Beige",
  taupe: "Beige",
  champagne: "Beige",
  tan: "Beige",
  black: "Black",
  jet: "Black",
  onyx: "Black",
  ebony: "Black",
  blue: "Blue",
  denim: "Blue",
  sky: "Blue",
  cobalt: "Blue",
  azure: "Blue",
  turquoise: "Blue",
  cyan: "Blue",
  aqua: "Blue",
  petrol: "Blue",
  teal: "Blue",
  bronze: "Bronze",
  copper: "Bronze",
  brown: "Brown",
  chocolate: "Brown",
  coffee: "Brown",
  mocha: "Brown",
  rust: "Brown",
  clear: "Clear",
  transparent: "Clear",
  gold: "Gold",
  golden: "Gold",
  mustard: "Yellow",
  gray: "Gray",
  grey: "Gray",
  charcoal: "Gray",
  ash: "Gray",
  slate: "Gray",
  graphite: "Gray",
  green: "Green",
  olive: "Green",
  mint: "Green",
  emerald: "Green",
  lime: "Green",
  sage: "Green",
  forest: "Green",
  jade: "Green",
  bottle: "Green",
  multicolor: "Multicolor",
  multicolour: "Multicolor",
  multi: "Multicolor",
  rainbow: "Multicolor",
  navy: "Navy",
  midnight: "Navy",
  orange: "Orange",
  peach: "Orange",
  coral: "Orange",
  apricot: "Orange",
  tangerine: "Orange",
  pink: "Pink",
  rose: "Pink",
  blush: "Pink",
  fuchsia: "Pink",
  magenta: "Pink",
  salmon: "Pink",
  purple: "Purple",
  lilac: "Purple",
  lavender: "Purple",
  violet: "Purple",
  mauve: "Purple",
  plum: "Purple",
  grape: "Purple",
  red: "Red",
  crimson: "Red",
  maroon: "Red",
  burgundy: "Red",
  wine: "Red",
  scarlet: "Red",
  cherry: "Red",
  ruby: "Red",
  silver: "Silver",
  white: "White",
  snow: "White",
  pearl: "White",
  yellow: "Yellow",
  lemon: "Yellow",
};

/** The base colour a swatch looks like, from its hue, lightness and saturation. */
function baseOfHex(hex: string): BaseColor {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (l < 0.12) return "Black";
  if (l > 0.93 && s < 0.5) return "White";
  if (s < 0.15) return l > 0.85 ? "White" : "Gray";
  let h =
    d === 0 ? 0 : max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 15 || h >= 345) return l > 0.75 ? "Pink" : "Red";
  if (h < 45) {
    if (l > 0.78 && s < 0.7) return "Beige";
    return l < 0.5 || s < 0.45 ? "Brown" : "Orange";
  }
  if (h < 65) {
    if (l > 0.78 && s < 0.7) return "Beige";
    return l < 0.45 ? "Brown" : s < 0.8 ? "Gold" : "Yellow";
  }
  if (h < 180) return "Green";
  if (h < 250) return h >= 210 && l < 0.3 ? "Navy" : "Blue";
  if (h < 290) return "Purple";
  return l < 0.4 ? "Purple" : "Pink";
}

/**
 * The base colours a store colour probably counts as: from the words in its name
 * ("Navy stripe" → Navy, "Rose gold" → Rose gold), else the closest to its swatch.
 */
export function guessBaseColors(name: string, hex?: string | null): BaseColor[] {
  const n = name.trim().toLowerCase();
  if (/\brose[\s-]?gold\b/.test(n)) return ["Rose gold"];
  const out: BaseColor[] = [];
  for (const w of n.split(/[^a-z]+/)) {
    const b = WORDS[w];
    if (b && !out.includes(b)) out.push(b);
  }
  // "Light blue and navy" keeps both; "Navy blue" is just navy.
  if (out.includes("Navy") && /\bnavy[\s-]+blue\b/.test(n)) out.splice(out.indexOf("Blue"), 1);
  if (out.length || !hex || !HEX_COLOR.test(hex)) return out;
  return [baseOfHex(hex)];
}

/** An entry in the store's colour library. */
export interface StoreColorView {
  id: string;
  name: string;
  hex: string;
  base_colors: BaseColor[];
  /** Products whose colour option has this value. */
  products: number;
  created_at: string;
  updated_at: string;
}
