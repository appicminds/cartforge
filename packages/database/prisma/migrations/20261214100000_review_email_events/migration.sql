-- Safe to re-run: every statement checks first (docs/RELEASE-CHECKS.md 1.3).
-- CreateTable
CREATE TABLE IF NOT EXISTS "review_email_events" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "request_id" UUID NOT NULL,
    "email" VARCHAR(20) NOT NULL,
    "kind" VARCHAR(20) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_email_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "review_email_events_store_id_kind_created_at_idx" ON "review_email_events"("store_id", "kind", "created_at");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "review_email_events_request_id_kind_idx" ON "review_email_events"("request_id", "kind");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "review_email_events" ADD CONSTRAINT "review_email_events_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "review_email_events" ADD CONSTRAINT "review_email_events_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "review_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

