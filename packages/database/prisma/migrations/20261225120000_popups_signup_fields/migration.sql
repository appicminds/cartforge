-- Popups step 2: what a signup form asked for, double opt-in resends and the code's discount.
-- Only adds nullable columns, so it is safe on the live database and can be re-run.
ALTER TABLE "form_signups" ADD COLUMN IF NOT EXISTS "first_name" VARCHAR(100);
ALTER TABLE "form_signups" ADD COLUMN IF NOT EXISTS "phone" VARCHAR(30);
ALTER TABLE "form_signups" ADD COLUMN IF NOT EXISTS "birthday" DATE;
ALTER TABLE "form_signups" ADD COLUMN IF NOT EXISTS "confirm_sent_at" TIMESTAMPTZ(3);
ALTER TABLE "form_signups" ADD COLUMN IF NOT EXISTS "discount_id" UUID;
