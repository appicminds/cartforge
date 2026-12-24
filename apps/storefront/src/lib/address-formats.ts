/**
 * How a country's addresses are asked for. The UAE (no postal codes; deliveries go by
 * emirate, area and building) asks for its emirate as "City" and its area in the city field.
 */
export const ADDRESS_FORMATS: Record<
  string,
  {
    regionLabel: string;
    cityLabel: string;
    cityPlaceholder: string;
    address1: string;
    address2: string;
    address2Required: boolean;
  }
> = {
  AE: {
    regionLabel: "City",
    cityLabel: "Area",
    cityPlaceholder: "Search or select your area",
    address1: "Building name / street",
    address2: "Apartment / hotel room / villa",
    address2Required: true,
  },
};

/** Countries whose checkout asks for an apartment, villa or room as well as the building. */
export const ADDRESS2_REQUIRED = new Set(
  Object.entries(ADDRESS_FORMATS)
    .filter(([, f]) => f.address2Required)
    .map(([c]) => c),
);
