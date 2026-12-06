-- Product page details set per product (fall back to tag-based theme settings).
ALTER TABLE "products"
  ADD COLUMN "badge" VARCHAR(24),
  ADD COLUMN "highlights" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "fit_note" VARCHAR(120),
  ADD COLUMN "model_note" VARCHAR(120),
  ADD COLUMN "care_html" TEXT NOT NULL DEFAULT '';

ALTER TABLE "product_media" ADD COLUMN "label" VARCHAR(30);

ALTER TABLE "product_option_values" ADD COLUMN "swatch" CHAR(7);
