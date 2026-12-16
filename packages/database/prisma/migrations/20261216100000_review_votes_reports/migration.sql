-- AlterTable
ALTER TABLE "reviews" ADD COLUMN     "helpful_count" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "report_count" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "review_votes" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "review_id" UUID NOT NULL,
    "voter_hash" CHAR(64) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_votes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_reports" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "review_id" UUID NOT NULL,
    "reporter_hash" CHAR(64) NOT NULL,
    "reason" VARCHAR(20) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_reports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "review_votes_store_id_created_at_idx" ON "review_votes"("store_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "review_votes_review_id_voter_hash_key" ON "review_votes"("review_id", "voter_hash");

-- CreateIndex
CREATE INDEX "review_reports_store_id_created_at_idx" ON "review_reports"("store_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "review_reports_review_id_reporter_hash_key" ON "review_reports"("review_id", "reporter_hash");

-- AddForeignKey
ALTER TABLE "review_votes" ADD CONSTRAINT "review_votes_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_votes" ADD CONSTRAINT "review_votes_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_reports" ADD CONSTRAINT "review_reports_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

