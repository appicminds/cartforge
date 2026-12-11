-- Reviews app step 5 (docs/APPS.md §3.6): thank-you discounts and per-IP limits on the product-page form.
-- AlterTable
ALTER TABLE "reviews" ADD COLUMN     "reward_discount_id" UUID;

-- CreateIndex
CREATE INDEX "reviews_store_id_product_id_submitted_ip_hash_submitted_at_idx" ON "reviews"("store_id", "product_id", "submitted_ip_hash", "submitted_at");

