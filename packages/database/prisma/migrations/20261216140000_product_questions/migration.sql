-- Safe to re-run: every statement checks first (docs/RELEASE-CHECKS.md 1.3).
-- CreateEnum
DO $$ BEGIN
  CREATE TYPE "ProductQuestionStatus" AS ENUM ('pending', 'answered', 'hidden');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateTable
CREATE TABLE IF NOT EXISTS "product_questions" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "customer_id" UUID,
    "asker_name" VARCHAR(80) NOT NULL,
    "asker_email" VARCHAR(254),
    "body" VARCHAR(1000) NOT NULL,
    "status" "ProductQuestionStatus" NOT NULL DEFAULT 'pending',
    "answer" VARCHAR(3000),
    "answered_at" TIMESTAMPTZ(3),
    "answered_by" UUID,
    "added_by_store" BOOLEAN NOT NULL DEFAULT false,
    "answer_emailed_at" TIMESTAMPTZ(3),
    "submitted_ip_hash" CHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "product_questions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "product_questions_store_id_status_created_at_idx" ON "product_questions"("store_id", "status", "created_at" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "product_questions_store_id_product_id_status_answered_at_idx" ON "product_questions"("store_id", "product_id", "status", "answered_at" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "product_questions_store_id_product_id_submitted_ip_hash_cre_idx" ON "product_questions"("store_id", "product_id", "submitted_ip_hash", "created_at");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "product_questions" ADD CONSTRAINT "product_questions_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


