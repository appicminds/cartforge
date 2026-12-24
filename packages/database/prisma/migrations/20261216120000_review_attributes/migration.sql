-- Safe to re-run: every statement checks first (docs/RELEASE-CHECKS.md 1.3).
-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "ReviewAttributeKind" AS ENUM ('recommend', 'scale', 'choice');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "review_attributes" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "kind" "ReviewAttributeKind" NOT NULL,
    "question" VARCHAR(120) NOT NULL,
    "labels" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "required" BOOLEAN NOT NULL DEFAULT false,
    "product_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "review_attributes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "review_attribute_values" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "review_id" UUID NOT NULL,
    "attribute_id" UUID NOT NULL,
    "value_int" INTEGER,
    "value_text" VARCHAR(40),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_attribute_values_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "review_attributes_store_id_position_idx" ON "review_attributes"("store_id", "position");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "review_attribute_values_attribute_id_idx" ON "review_attribute_values"("attribute_id");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "review_attribute_values_review_id_attribute_id_key" ON "review_attribute_values"("review_id", "attribute_id");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "review_attributes" ADD CONSTRAINT "review_attributes_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "review_attribute_values" ADD CONSTRAINT "review_attribute_values_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "review_attribute_values" ADD CONSTRAINT "review_attribute_values_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "review_attribute_values" ADD CONSTRAINT "review_attribute_values_attribute_id_fkey" FOREIGN KEY ("attribute_id") REFERENCES "review_attributes"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

