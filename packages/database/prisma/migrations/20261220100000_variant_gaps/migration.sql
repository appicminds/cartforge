-- Category-linked options, variant shipping details, more than one stock location.

ALTER TABLE "product_options" ADD COLUMN "linked_attribute" VARCHAR(80);

CREATE TYPE "WeightUnit" AS ENUM ('kg', 'g', 'lb', 'oz');
ALTER TABLE "product_variants"
  ADD COLUMN "weight" DECIMAL(12,3),
  ADD COLUMN "weight_unit" "WeightUnit" NOT NULL DEFAULT 'kg',
  ADD COLUMN "country_of_origin" CHAR(2),
  ADD COLUMN "hs_code" VARCHAR(13);

ALTER TABLE "inventory_locations"
  ADD COLUMN "address1" VARCHAR(255),
  ADD COLUMN "city" VARCHAR(255),
  ADD COLUMN "country_code" CHAR(2),
  ADD COLUMN "fulfills_online_orders" BOOLEAN NOT NULL DEFAULT true;

-- Location names are unique per store (case-insensitive).
CREATE UNIQUE INDEX "inventory_locations_store_name_key" ON "inventory_locations" ("store_id", lower("name"));
