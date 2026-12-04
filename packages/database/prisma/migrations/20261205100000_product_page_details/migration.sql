-- Product page details set per product (fall back to tag-based theme settings).
-- IF NOT EXISTS: the columns may already be there from an earlier preview build.
ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "badge" VARCHAR(24),
  ADD COLUMN IF NOT EXISTS "highlights" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN IF NOT EXISTS "fit_note" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "model_note" VARCHAR(120),
  ADD COLUMN IF NOT EXISTS "care_html" TEXT NOT NULL DEFAULT '';

ALTER TABLE "product_media" ADD COLUMN IF NOT EXISTS "label" VARCHAR(30);

ALTER TABLE "product_option_values" ADD COLUMN IF NOT EXISTS "swatch" CHAR(7);
