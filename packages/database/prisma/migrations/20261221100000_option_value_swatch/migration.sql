-- A colour the merchant picked for an option value ("#1f4fd6"), shown as its swatch.
-- A database can already have the column, as CHAR(7), from the reverted
-- 20261205100000_product_page_details migration: it's kept and given this type.
ALTER TABLE "product_option_values" ADD COLUMN IF NOT EXISTS "swatch" VARCHAR(7);
ALTER TABLE "product_option_values" ALTER COLUMN "swatch" TYPE VARCHAR(7);
UPDATE "product_option_values" SET "swatch" = lower("swatch")
 WHERE "swatch" IS NOT NULL AND "swatch" ~* '^#[0-9a-f]{6}$';
UPDATE "product_option_values" SET "swatch" = NULL
 WHERE "swatch" IS NOT NULL AND "swatch" !~ '^#[0-9a-f]{6}$';
