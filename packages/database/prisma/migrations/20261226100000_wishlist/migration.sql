-- Wishlist and Back in stock app (docs/APPS.md §8): wishlists, saved items, the app's
-- email log, and who asked on each stock alert. New tables and one new nullable column.
-- Safe to re-run: every statement checks first (docs/RELEASE-CHECKS.md 1.3).

-- AlterTable
ALTER TABLE "stock_alerts" ADD COLUMN IF NOT EXISTS "customer_id" UUID;

-- CreateTable
CREATE TABLE IF NOT EXISTS "wishlists" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "customer_id" UUID,
    "guest_key_hash" CHAR(64),
    "email" VARCHAR(254),
    "share_token" VARCHAR(32),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "wishlists_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "wishlist_items" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "wishlist_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_id" UUID,
    "saved_price_minor" BIGINT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "price_emailed_at" TIMESTAMPTZ(3),
    "low_emailed_at" TIMESTAMPTZ(3),
    "reminded_at" TIMESTAMPTZ(3),

    CONSTRAINT "wishlist_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "wishlist_emails" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "product_id" UUID,
    "token" VARCHAR(32) NOT NULL,
    "sent_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "opened_at" TIMESTAMPTZ(3),
    "clicked_at" TIMESTAMPTZ(3),

    CONSTRAINT "wishlist_emails_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "wishlists_share_token_key" ON "wishlists"("share_token");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "wishlists_store_id_customer_id_key" ON "wishlists"("store_id", "customer_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "wishlists_store_id_guest_key_hash_key" ON "wishlists"("store_id", "guest_key_hash");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "wishlist_items_store_id_product_id_idx" ON "wishlist_items"("store_id", "product_id");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "wishlist_items_store_id_created_at_idx" ON "wishlist_items"("store_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "wishlist_items_wishlist_id_product_id_key" ON "wishlist_items"("wishlist_id", "product_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "wishlist_emails_token_key" ON "wishlist_emails"("token");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "wishlist_emails_store_id_sent_at_idx" ON "wishlist_emails"("store_id", "sent_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "wishlist_emails_store_id_email_sent_at_idx" ON "wishlist_emails"("store_id", "email", "sent_at");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "wishlists" ADD CONSTRAINT "wishlists_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_wishlist_id_fkey" FOREIGN KEY ("wishlist_id") REFERENCES "wishlists"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "wishlist_items" ADD CONSTRAINT "wishlist_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "wishlist_emails" ADD CONSTRAINT "wishlist_emails_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Store owners and admins can email waiting shoppers and export requests.
UPDATE "roles" SET "permissions" = array_append("permissions", 'wishlist.manage')
WHERE "key" IN ('owner', 'admin') AND NOT ('wishlist.manage' = ANY("permissions"));
