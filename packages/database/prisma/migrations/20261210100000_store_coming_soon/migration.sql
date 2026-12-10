-- Coming-soon mode (Settings → Coming soon). IF NOT EXISTS keeps re-runs on hosted databases safe.
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "coming_soon" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "coming_soon_password" VARCHAR(100);
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "launch_at" TIMESTAMPTZ(3);
