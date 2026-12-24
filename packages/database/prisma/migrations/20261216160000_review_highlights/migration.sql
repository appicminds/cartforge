-- Safe to re-run: every statement checks first (docs/RELEASE-CHECKS.md 1.3).
-- CreateTable
CREATE TABLE IF NOT EXISTS "review_highlights" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "review_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "text" VARCHAR(300) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_highlights_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "review_highlights_store_id_product_id_created_at_idx" ON "review_highlights"("store_id", "product_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "review_highlights_review_id_text_key" ON "review_highlights"("review_id", "text");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "review_highlights" ADD CONSTRAINT "review_highlights_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "review_highlights" ADD CONSTRAINT "review_highlights_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "review_highlights" ADD CONSTRAINT "review_highlights_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

