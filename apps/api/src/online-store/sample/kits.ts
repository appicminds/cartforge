import {
  NOOR_ADDONS,
  NOOR_COLLECTIONS,
  NOOR_PRODUCTS,
  type SampleAddon,
  type SampleCollection,
  type SampleProduct,
} from "./noor-kit";

/** Themes (by preset) that come with sample collections and products. */
export const SAMPLE_KITS: Record<
  string,
  { collections: SampleCollection[]; products: SampleProduct[]; addons: SampleAddon[] }
> = { noor: { collections: NOOR_COLLECTIONS, products: NOOR_PRODUCTS, addons: NOOR_ADDONS } };

export const hasSampleContent = (preset: string) => Object.hasOwn(SAMPLE_KITS, preset);
