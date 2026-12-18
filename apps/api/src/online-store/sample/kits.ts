import {
  NOOR_ADDONS,
  NOOR_COLLECTIONS,
  NOOR_LABELS,
  NOOR_PRODUCTS,
  type SampleAddon,
  type SampleCollection,
  type SampleLabels,
  type SampleProduct,
} from "./noor-kit";

/** Themes (by preset) that come with sample collections and products. */
export const SAMPLE_KITS: Record<
  string,
  {
    collections: SampleCollection[];
    products: SampleProduct[];
    addons: SampleAddon[];
    labels?: SampleLabels;
  }
> = {
  noor: {
    collections: NOOR_COLLECTIONS,
    products: NOOR_PRODUCTS,
    addons: NOOR_ADDONS,
    labels: NOOR_LABELS,
  },
};

export const hasSampleContent = (preset: string) => Object.hasOwn(SAMPLE_KITS, preset);
