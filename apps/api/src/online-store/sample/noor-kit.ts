/**
 * Sample catalog for the Noor theme, from the theme's design: abayas with their
 * studio photos (assets/noor), priced in UAE dirhams and converted for stores
 * in other currencies. Collections that the home page shows as round pictures
 * carry their own photo.
 */

export interface SampleCollection {
  handle: string;
  title: string;
  description: string;
  /** File in assets/noor/collections. */
  image?: string;
}

export interface SampleProduct {
  handle: string;
  title: string;
  /** Whole dirhams. */
  price: number;
  collections: string[];
  tags: string[];
  /** File in assets/noor/products. */
  photo: string;
  description: string;
  options: { name: string; values: string[] }[];
  /** Shown as sold out: stock is tracked and zero. */
  sold_out?: boolean;
}

export const NOOR_COLLECTIONS: SampleCollection[] = [
  {
    handle: "best-sellers",
    title: "Best sellers",
    description: "The pieces our customers order again and again.",
    image: "featured-dress.jpg",
  },
  {
    handle: "new-in",
    title: "New in",
    description: "Fresh from the studio this month.",
    image: "featured-new-in.jpg",
  },
  {
    handle: "oud-and-coffee",
    title: "Oud & Coffee Collection",
    description: "Warm plum, coffee and smoked blue, for evenings together.",
    image: "featured-sheila.jpg",
  },
  {
    handle: "black-abayas",
    title: "Black",
    description:
      "Black abayas for every day and every occasion: velvet, lace and hand-finished details.",
    image: "featured-black.jpg",
  },
  {
    handle: "printed-abayas",
    title: "Printed",
    description: "Stripes, florals and soft prints for every day.",
    image: "featured-printed.jpg",
  },
  {
    handle: "premium-abayas",
    title: "Premium",
    description: "Turkish cupro, silk and occasion pieces, finished by hand.",
    image: "featured-premium.jpg",
  },
  {
    handle: "dantel-abayas",
    title: "Dantel",
    description: "Fine dantel lace, from subtle borders to all-over florals.",
    image: "fabric-dantel.jpg",
  },
  {
    handle: "nada-abayas",
    title: "Nada",
    description: "Soft, matte nada: light, breathable and easy to wear.",
    image: "fabric-nada.jpg",
  },
  {
    handle: "jacquard-abayas",
    title: "Jacquard",
    description: "Woven texture, tweed and beading for special days.",
    image: "fabric-jacquard.jpg",
  },
  {
    handle: "crepe-abayas",
    title: "Crepe",
    description: "Fluid crepe and velvet with a graceful drape.",
    image: "fabric-crepe.jpg",
  },
  {
    handle: "satin-abayas",
    title: "Satin",
    description: "Cupro and silk with a soft sheen.",
    image: "fabric-satin.jpg",
  },
  {
    handle: "linen-abayas",
    title: "Linen",
    description: "Printed and striped pieces in airy fabrics.",
    image: "fabric-linen.jpg",
  },
];

/** Abayas are sized in inches only: the length from shoulder to floor (see the size guide). */
const ABAYA_OPTIONS = [{ name: "Size", values: ['52"', '54"', '56"', '58"', '60"'] }];

const FABRIC: Record<string, string> = {
  "dantel-abayas": "dantel lace",
  "nada-abayas": "nada",
  "jacquard-abayas": "jacquard",
  "crepe-abayas": "crepe and velvet",
  "satin-abayas": "cupro satin",
  "linen-abayas": "printed linen blend",
};

/** Handle, title, price in AED, collections, sold out. */
const CATALOG: [
  handle: string,
  title: string,
  aed: number,
  collections: string[],
  soldOut?: true,
][] = [
  [
    "c-2895-black-sequins-tweed-abaya",
    "C 2895 Black Sequins Tweed Abaya",
    550,
    ["best-sellers", "jacquard-abayas"],
  ],
  [
    "c-2812-royal-berry-tweed-abaya",
    "C 2812 Royal Berry Tweed Abaya",
    550,
    ["best-sellers", "jacquard-abayas"],
    true,
  ],
  [
    "c-2736-black-butterfly-dantel-abaya",
    "C 2736 Black Butterfly Dantel Abaya",
    500,
    ["best-sellers", "dantel-abayas"],
  ],
  [
    "c-2774-premium-turkish-cupro-plum-prism-abaya",
    "C 2774 Premium Turkish Cupro Plum Prism Abaya",
    650,
    ["best-sellers", "satin-abayas"],
  ],
  [
    "c-2773-premium-turkish-cupro-noir-checker-abaya",
    "C 2773 Premium Turkish Cupro Noir Checker Abaya",
    700,
    ["best-sellers", "satin-abayas"],
  ],
  [
    "c-2740-premium-black-beaded-abaya",
    "C 2740 Premium Black Beaded Abaya",
    650,
    ["best-sellers", "jacquard-abayas"],
  ],
  ["c-2101-black-floral-abaya", "C 2101 Black Floral Abaya", 500, ["best-sellers", "nada-abayas"]],
  ["c-1729-black-lace-abaya", "C 1729 Black Lace Abaya", 560, ["best-sellers", "dantel-abayas"]],
  ["c-2272-black-floral-abaya", "C 2272 Black Floral Abaya", 500, ["best-sellers", "nada-abayas"]],
  [
    "c-2454-black-striped-abaya",
    "C 2454 Black Striped Abaya",
    450,
    ["best-sellers", "linen-abayas"],
  ],
  [
    "c-2595-black-embroidered-flowers-abaya",
    "C 2595 Black Embroidered Flowers Abaya",
    550,
    ["best-sellers", "jacquard-abayas"],
  ],
  [
    "c-2510-139-pistachio-dust-lace-abaya",
    "C 2510/139 Pistachio Dust Lace Abaya",
    550,
    ["best-sellers", "dantel-abayas"],
  ],
  [
    "c-2940-02-black-heritage-abaya",
    "C 2940-02 Black Heritage Abaya",
    550,
    ["new-in", "black-abayas", "nada-abayas"],
  ],
  [
    "c-2555-02-dark-orange-stripe-printed-abaya",
    "C 2555-02 Dark Orange Stripe Printed Abaya",
    500,
    ["new-in", "printed-abayas", "linen-abayas"],
  ],
  [
    "c-3046-black-velvet-rose-lace-abaya",
    "C 3046 Black Velvet Rose Lace Abaya",
    550,
    ["new-in", "black-abayas", "dantel-abayas"],
  ],
  [
    "c-3045-black-velvet-patches-abaya",
    "C 3045 Black Velvet Patches Abaya",
    550,
    ["new-in", "black-abayas", "crepe-abayas"],
  ],
  [
    "c-3044-black-velvet-lace-abaya",
    "C 3044 Black Velvet Lace Abaya",
    550,
    ["new-in", "black-abayas", "dantel-abayas"],
  ],
  [
    "c-3043-black-velvet-lace-abaya",
    "C 3043 Black Velvet Lace Abaya",
    550,
    ["new-in", "black-abayas", "dantel-abayas"],
  ],
  [
    "c-3042-black-velvet-lace-abaya",
    "C 3042 Black Velvet Lace Abaya",
    550,
    ["new-in", "black-abayas", "dantel-abayas"],
  ],
  [
    "c-3041-black-floral-velvet-lace-abaya",
    "C 3041 Black Floral Velvet Lace Abaya",
    550,
    ["new-in", "black-abayas", "dantel-abayas"],
  ],
  [
    "c-2851-premium-bakhoor-mist-abaya",
    "C 2851 Premium Bakhoor Mist Abaya",
    650,
    ["oud-and-coffee", "nada-abayas"],
  ],
  [
    "c-2845-premium-powdered-rose-abaya",
    "C 2845 Premium Powdered Rose Abaya",
    650,
    ["oud-and-coffee", "nada-abayas"],
  ],
  [
    "c-2841-premium-midnight-muse-abaya",
    "C 2841 Premium Midnight Muse Abaya",
    650,
    ["oud-and-coffee", "nada-abayas"],
  ],
  ["c-2858-emerald-oud-abaya", "C 2858 Emerald Oud Abaya", 550, ["oud-and-coffee", "nada-abayas"]],
  [
    "c-2855-patchouli-oud-abaya",
    "C 2855 Patchouli Oud Abaya",
    550,
    ["oud-and-coffee", "nada-abayas"],
  ],
  [
    "c-2849-premium-silk-noir-abaya",
    "C 2849 Premium Silk Noir Abaya",
    650,
    ["oud-and-coffee", "satin-abayas"],
  ],
  [
    "c-2857-smoked-sapphire-abaya",
    "C 2857 Smoked Sapphire Abaya",
    550,
    ["oud-and-coffee", "nada-abayas"],
  ],
  [
    "c-2850-premium-ink-musk-abaya",
    "C 2850 Premium Ink Musk Abaya",
    650,
    ["oud-and-coffee", "nada-abayas"],
  ],
  [
    "c-3025-3-premium-black-turkish-cupro-abaya",
    "C 3025-3 Premium Black Turkish Cupro Abaya",
    650,
    ["premium-abayas", "satin-abayas"],
  ],
  [
    "c-3025-2-premium-navy-blue-turkish-cupro-abaya",
    "C 3025-2 Premium Navy Blue Turkish Cupro Abaya",
    650,
    ["premium-abayas", "satin-abayas"],
  ],
  [
    "c-3025-1-premium-charcoal-turkish-cupro-abaya",
    "C 3025-1 Premium Charcoal Turkish Cupro Abaya",
    650,
    ["premium-abayas", "satin-abayas"],
  ],
  [
    "c-3021-premium-midnight-blue-turkish-cupro-abaya",
    "C 3021 Premium Midnight Blue Turkish Cupro Abaya",
    650,
    ["premium-abayas", "satin-abayas"],
  ],
  [
    "c-rtw-1707-02-amira-abaya",
    "C RTW 1707-02 Amira Abaya",
    550,
    ["premium-abayas", "nada-abayas"],
  ],
  [
    "c-rtw-2739-01-black-paris-silk-abaya",
    "C RTW 2739-01 Black Paris Silk Abaya",
    550,
    ["premium-abayas", "satin-abayas"],
    true,
  ],
  [
    "c-2845-05-premium-black-abaya",
    "C 2845-05 Premium Black Abaya",
    650,
    ["premium-abayas", "nada-abayas"],
  ],
  [
    "c-2987-black-deer-printed-velvet-abaya",
    "C 2987 Black Deer Printed Velvet Abaya",
    550,
    ["printed-abayas", "crepe-abayas"],
  ],
  [
    "c-2986-black-printed-velvet-abaya",
    "C 2986 Black Printed Velvet Abaya",
    550,
    ["printed-abayas", "crepe-abayas"],
  ],
  [
    "c-2973-grey-marble-lace-abaya",
    "C 2973 Grey Marble Lace Abaya",
    550,
    ["printed-abayas", "dantel-abayas"],
  ],
  [
    "c-2968-brown-deer-velvet-abaya",
    "C 2968 Brown Deer Velvet Abaya",
    550,
    ["printed-abayas", "crepe-abayas"],
  ],
  [
    "c-rtw-2819-charcoal-beige-striped-printed-abaya",
    "C RTW 2819 Charcoal Beige Striped Printed Abaya",
    500,
    ["printed-abayas", "linen-abayas"],
    true,
  ],
  [
    "c-2928-03-orange-lilac-blend-printed-abaya",
    "C 2928-03 Orange Lilac Blend Printed Abaya",
    500,
    ["printed-abayas", "linen-abayas"],
  ],
  [
    "c-2928-02-dark-purple-blend-printed-abaya",
    "C 2928-02 Dark Purple Blend Printed Abaya",
    500,
    ["printed-abayas", "linen-abayas"],
  ],
  ["c-3039-black-dantel-abaya", "C 3039 Black Dantel Abaya", 550, ["dantel-abayas"]],
  ["c-3013-black-floral-dantel-abaya", "C 3013 Black Floral Dantel Abaya", 550, ["dantel-abayas"]],
  ["c-3011-black-floral-dantel-abaya", "C 3011 Black Floral Dantel Abaya", 550, ["dantel-abayas"]],
  ["c-3010-black-floral-dantel-abaya", "C 3010 Black Floral Dantel Abaya", 550, ["dantel-abayas"]],
  [
    "c-3008-black-crystal-dantel-abaya",
    "C 3008 Black Crystal Dantel Abaya",
    550,
    ["dantel-abayas"],
  ],
  ["c-3007-black-dantel-abaya", "C 3007 Black Dantel Abaya", 550, ["dantel-abayas"]],
  ["c-3006-black-floral-dantel-abaya", "C 3006 Black Floral Dantel Abaya", 550, ["dantel-abayas"]],
  [
    "c-3005-black-crystal-floral-dantel-abaya",
    "C 3005 Black Crystal Floral Dantel Abaya",
    550,
    ["dantel-abayas"],
  ],
  [
    "c-3040-black-floral-velvet-lace-abaya",
    "C 3040 Black Floral Velvet Lace Abaya",
    550,
    ["black-abayas", "dantel-abayas"],
  ],
];

export const NOOR_PRODUCTS: SampleProduct[] = CATALOG.map(
  ([handle, title, price, collections, soldOut]) => {
    const fabric = collections.map((c) => FABRIC[c]).find(Boolean) ?? "nada";
    const name = title.replace(/^C (RTW )?[\d/-]+ /, "");
    return {
      handle,
      title,
      price,
      collections,
      tags: ["abaya", fabric.split(" ")[0]!],
      photo: `${handle}.jpg`,
      description: `<p>The ${name}: a relaxed, flowing abaya in ${fabric}, made to your size and paired with a matching sheila.</p><ul><li>Fabric: ${fabric}</li><li>Comes with a matching sheila</li><li>Open front with an inside snap</li><li>Sizes in inches, from 52 to 60 (shoulder to floor)</li></ul><p><strong>Care:</strong> Dry clean, or hand wash cold and hang to dry.</p>`,
      options: ABAYA_OPTIONS,
      ...(soldOut ? { sold_out: true } : {}),
    };
  },
);

/** Pictures for the theme's banners: assets/noor. */
export const NOOR_HERO = "hero.jpg";

/** A sample add-on group (Products → Add-ons); prices in AED, converted like product prices. */
export interface SampleAddon {
  name: string;
  heading: string;
  options: { label: string; description: string; tag: string; price: number }[];
}

/** Every Noor abaya comes with a sheila: the standard one, or made to measure for a little more. */
export const NOOR_ADDONS: SampleAddon[] = [
  {
    name: "Sheila",
    heading: "Choose your sheila",
    options: [
      { label: "Standard sheila", description: "2.25 yards", tag: "Complimentary", price: 0 },
      { label: "Customized sheila", description: "Your custom size", tag: "", price: 50 },
    ],
  },
];

/** Dirhams to the store's currency, rounded to a price that looks natural there. */
export function localPrice(aed: number, currency: string): number {
  if (aed <= 0) return 0; // free stays free (the complimentary sheila)
  switch (currency) {
    case "AED":
    case "SAR":
    case "QAR":
      return aed;
    case "PKR":
      return Math.round((aed * 76) / 100) * 100;
    case "INR":
      return Math.round((aed * 23) / 50) * 50 - 1;
    case "GBP":
      return Math.max(1, Math.round(aed / 4.7)) - 0.01;
    case "EUR":
      return Math.max(1, Math.round(aed / 4)) - 0.01;
    default:
      return Math.max(1, Math.round(aed / 3.67)) - 0.01;
  }
}

/** Sample labels (Products → Labels): turned on, and shown on whole collections. */
export interface SampleLabels {
  /** Automatic labels to switch on. */
  enable: string[];
  /** Label key → collection handle. */
  rules: { label: string; collection: string }[];
}

export const NOOR_LABELS: SampleLabels = {
  enable: ["new", "new_to_sale"],
  rules: [
    { label: "most_desired", collection: "best-sellers" },
    { label: "exclusive", collection: "premium-abayas" },
  ],
};
