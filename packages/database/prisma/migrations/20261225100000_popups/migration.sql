-- Popups app (docs/APPS.md §7): signup forms, signups and daily stats. New tables only.
-- Safe to re-run: every statement checks first (docs/RELEASE-CHECKS.md 1.3).

-- CreateTable
CREATE TABLE IF NOT EXISTS "signup_forms" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "type" VARCHAR(12) NOT NULL DEFAULT 'popup',
    "status" VARCHAR(8) NOT NULL DEFAULT 'draft',
    "design" JSONB NOT NULL,
    "elements" JSONB NOT NULL DEFAULT '[]',
    "success" JSONB NOT NULL DEFAULT '[]',
    "teaser" JSONB NOT NULL DEFAULT '{}',
    "offer" JSONB NOT NULL DEFAULT '{}',
    "trigger" JSONB NOT NULL DEFAULT '{}',
    "target" JSONB NOT NULL DEFAULT '{}',
    "wait_days" INTEGER NOT NULL DEFAULT 7,
    "discount_id" UUID,
    "published_at" TIMESTAMPTZ(3),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "signup_forms_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "form_signups" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "form_id" UUID,
    "customer_id" UUID,
    "email" VARCHAR(254) NOT NULL,
    "consent_text" VARCHAR(600) NOT NULL,
    "consented_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmed_at" TIMESTAMPTZ(3),
    "code" VARCHAR(40),
    "code_order_id" UUID,
    "market_id" UUID,
    "ip_hash" CHAR(64),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "form_signups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "form_daily_stats" (
    "form_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "views" INTEGER NOT NULL DEFAULT 0,
    "closes" INTEGER NOT NULL DEFAULT 0,
    "signups" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "form_daily_stats_pkey" PRIMARY KEY ("form_id","day")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "signup_forms_store_id_status_idx" ON "signup_forms"("store_id", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "signup_forms_store_id_created_at_idx" ON "signup_forms"("store_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "form_signups_store_id_created_at_idx" ON "form_signups"("store_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "form_signups_form_id_created_at_idx" ON "form_signups"("form_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "form_signups_store_id_email_key" ON "form_signups"("store_id", "email");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "form_daily_stats_store_id_day_idx" ON "form_daily_stats"("store_id", "day");

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "signup_forms" ADD CONSTRAINT "signup_forms_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "form_signups" ADD CONSTRAINT "form_signups_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "form_signups" ADD CONSTRAINT "form_signups_form_id_fkey" FOREIGN KEY ("form_id") REFERENCES "signup_forms"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "form_signups" ADD CONSTRAINT "form_signups_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
  ALTER TABLE "form_daily_stats" ADD CONSTRAINT "form_daily_stats_form_id_fkey" FOREIGN KEY ("form_id") REFERENCES "signup_forms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;


-- Store owners and admins can manage forms.
UPDATE "roles" SET "permissions" = array_append("permissions", 'popups.manage')
WHERE "key" IN ('owner', 'admin') AND NOT ('popups.manage' = ANY("permissions"));
