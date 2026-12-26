-- Wishlist app emails (docs/APPS.md §8): who asked for no more price-drop, low-stock and
-- reminder emails from a store. One new table. Safe to re-run (docs/RELEASE-CHECKS.md 1.3).

-- CreateTable
CREATE TABLE IF NOT EXISTS "wishlist_unsubscribes" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wishlist_unsubscribes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "wishlist_unsubscribes_store_id_email_key" ON "wishlist_unsubscribes"("store_id", "email");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "wishlist_unsubscribes" ADD CONSTRAINT "wishlist_unsubscribes_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
