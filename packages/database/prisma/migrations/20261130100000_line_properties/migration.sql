-- Shopper choices on a cart line (e.g. "Sheila: Standard"), copied onto the order item.
ALTER TABLE "cart_lines" ADD COLUMN "properties" JSONB NOT NULL DEFAULT '[]';
-- The same variant with different choices is a separate line.
ALTER TABLE "cart_lines" ADD COLUMN "properties_key" CHAR(64) NOT NULL DEFAULT '';
DROP INDEX "cart_lines_cart_id_variant_id_key";
CREATE UNIQUE INDEX "cart_lines_cart_id_variant_id_properties_key_key" ON "cart_lines"("cart_id", "variant_id", "properties_key");

ALTER TABLE "order_items" ADD COLUMN "properties" JSONB NOT NULL DEFAULT '[]';
