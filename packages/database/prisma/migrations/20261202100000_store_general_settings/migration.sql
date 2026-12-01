-- Settings → General
ALTER TABLE "stores" ADD COLUMN "phone" VARCHAR(30);
ALTER TABLE "stores" ADD COLUMN "legal_name" VARCHAR(200);
ALTER TABLE "stores" ADD COLUMN "business_country" CHAR(2);
ALTER TABLE "stores" ADD COLUMN "address" JSONB;
ALTER TABLE "stores" ADD COLUMN "unit_system" VARCHAR(10) NOT NULL DEFAULT 'metric';
ALTER TABLE "stores" ADD COLUMN "weight_unit" VARCHAR(4) NOT NULL DEFAULT 'kg';
ALTER TABLE "stores" ADD COLUMN "order_prefix" VARCHAR(20) NOT NULL DEFAULT '#';
ALTER TABLE "stores" ADD COLUMN "order_suffix" VARCHAR(20) NOT NULL DEFAULT '';

-- Order ID as shown (prefix + number + suffix); existing orders keep "#1001".
ALTER TABLE "orders" ADD COLUMN "name" VARCHAR(80);
UPDATE "orders" SET "name" = '#' || "number";
ALTER TABLE "orders" ALTER COLUMN "name" SET NOT NULL;
