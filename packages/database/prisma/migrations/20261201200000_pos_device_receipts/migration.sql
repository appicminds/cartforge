-- POS-1: each paired device numbers its own receipts ("C1-2-000123").
ALTER TABLE "pos_registers" ADD COLUMN "devices_paired" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "pos_devices" ADD COLUMN "receipt_prefix" VARCHAR(20) NOT NULL;
