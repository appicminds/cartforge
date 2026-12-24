-- Safe to re-run: every statement checks first (docs/RELEASE-CHECKS.md 1.3).
-- Reviews app step 9 (docs/APPS.md §6.3): monthly request allowance, manual requests, private replies.
-- AlterEnum
ALTER TYPE "ReviewRequestStatus" ADD VALUE IF NOT EXISTS 'waiting';

-- AlterTable
ALTER TABLE "review_requests" ADD COLUMN IF NOT EXISTS "counted_month" CHAR(7),
ADD COLUMN IF NOT EXISTS "manual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN IF NOT EXISTS "product_ids" UUID[] DEFAULT ARRAY[]::UUID[];

-- AlterTable
ALTER TABLE "reviews" ADD COLUMN IF NOT EXISTS "private_replied_at" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "review_requests_store_id_counted_month_idx" ON "review_requests"("store_id", "counted_month");

