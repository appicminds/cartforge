-- POS-2 (docs/POS.md): phone-only customers, returns at registers, register discount limit
-- and auto print, SMS settings.

-- AlterTable
ALTER TABLE "customers" ALTER COLUMN "email" DROP NOT NULL;

-- AlterTable
ALTER TABLE "pos_registers" ADD COLUMN     "auto_print" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "max_discount_bps" INTEGER NOT NULL DEFAULT 1000;

-- AlterTable
ALTER TABLE "refunds" ADD COLUMN     "client_id" UUID,
ADD COLUMN     "location_id" UUID,
ADD COLUMN     "pos_register_id" UUID,
ADD COLUMN     "pos_shift_id" UUID;

-- CreateTable
CREATE TABLE "sms_settings" (
    "store_id" UUID NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "sender" VARCHAR(40) NOT NULL,
    "credentials" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" UUID,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "sms_settings_pkey" PRIMARY KEY ("store_id")
);

-- CreateIndex
CREATE INDEX "customers_store_id_phone_idx" ON "customers"("store_id", "phone");

-- CreateIndex
CREATE INDEX "refunds_pos_shift_id_idx" ON "refunds"("pos_shift_id");

-- CreateIndex
CREATE UNIQUE INDEX "refunds_store_id_client_id_key" ON "refunds"("store_id", "client_id");


