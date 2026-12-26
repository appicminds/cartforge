-- Videos are compressed in the background after upload (smaller MP4, at most 1080p).
-- Re-runnable: every statement checks first.
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "compress_claimed_at" TIMESTAMPTZ(3);
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "compressed_at" TIMESTAMPTZ(3);
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "compress_failed_at" TIMESTAMPTZ(3);
ALTER TABLE "media_assets" ADD COLUMN IF NOT EXISTS "original_size_bytes" INTEGER;

-- Only videos still waiting: keeps the "next video to compress" lookup small.
CREATE INDEX IF NOT EXISTS "media_assets_video_pending_idx" ON "media_assets" ("created_at")
  WHERE "compressed_at" IS NULL AND "compress_failed_at" IS NULL AND "deleted_at" IS NULL
    AND "mime_type" LIKE 'video/%';
