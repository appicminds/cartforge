-- Settings → Email: a store's own verified sending domain. Nullable columns only, so the
-- live table needs no default and no rewrite.
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "email_domain" VARCHAR(253);
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "email_domain_ref" VARCHAR(100);
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "email_domain_status" VARCHAR(20);
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "email_domain_records" JSONB;
ALTER TABLE "stores" ADD COLUMN IF NOT EXISTS "email_domain_checked_at" TIMESTAMPTZ(3);
