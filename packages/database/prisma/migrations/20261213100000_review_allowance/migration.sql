-- Reviews app step 9 (docs/APPS.md §6.3): monthly request allowance, manual requests, private replies.
-- AlterEnum
ALTER TYPE "ReviewRequestStatus" ADD VALUE 'waiting';

-- AlterTable
ALTER TABLE "review_requests" ADD COLUMN     "counted_month" CHAR(7),
ADD COLUMN     "manual" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "product_ids" UUID[] DEFAULT ARRAY[]::UUID[];

-- AlterTable
ALTER TABLE "reviews" ADD COLUMN     "private_replied_at" TIMESTAMPTZ(3);

-- CreateIndex
CREATE INDEX "review_requests_store_id_counted_month_idx" ON "review_requests"("store_id", "counted_month");

