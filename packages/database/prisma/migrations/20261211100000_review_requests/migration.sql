-- Reviews app step 4 (docs/APPS.md §3.3): review-request emails, unsubscribes, and review photos kept out of the media library.
-- CreateEnum
CREATE TYPE "ReviewRequestStatus" AS ENUM ('scheduled', 'sent', 'completed', 'skipped');

-- AlterTable
ALTER TABLE "media_assets" ADD COLUMN     "origin" VARCHAR(20) NOT NULL DEFAULT 'library';

-- CreateTable
CREATE TABLE "review_requests" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "order_id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "status" "ReviewRequestStatus" NOT NULL DEFAULT 'scheduled',
    "trigger" VARCHAR(20) NOT NULL,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "sent_at" TIMESTAMPTZ(3),
    "reminder_due_at" TIMESTAMPTZ(3),
    "reminder_sent_at" TIMESTAMPTZ(3),
    "completed_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "skip_reason" VARCHAR(40),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "review_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_unsubscribes" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_unsubscribes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "review_requests_order_id_key" ON "review_requests"("order_id");

-- CreateIndex
CREATE INDEX "review_requests_status_due_at_idx" ON "review_requests"("status", "due_at");

-- CreateIndex
CREATE INDEX "review_requests_status_reminder_due_at_idx" ON "review_requests"("status", "reminder_due_at");

-- CreateIndex
CREATE INDEX "review_requests_store_id_created_at_idx" ON "review_requests"("store_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "review_unsubscribes_store_id_email_key" ON "review_unsubscribes"("store_id", "email");

-- AddForeignKey
ALTER TABLE "review_requests" ADD CONSTRAINT "review_requests_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_unsubscribes" ADD CONSTRAINT "review_unsubscribes_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

