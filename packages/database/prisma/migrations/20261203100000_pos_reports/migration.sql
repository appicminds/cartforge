-- POS-3 (docs/POS.md): register health and forced refresh, stock counts at shops.

-- AlterTable
ALTER TABLE "pos_devices" ADD COLUMN     "pending_events" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "pending_reported_at" TIMESTAMPTZ(3),
ADD COLUMN     "refresh_requested_at" TIMESTAMPTZ(3);

-- CreateTable
CREATE TABLE "pos_stock_counts" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "register_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "staff_id" UUID,
    "counted_at" TIMESTAMPTZ(3) NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_stock_counts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pos_stock_counts_location_id_counted_at_idx" ON "pos_stock_counts"("location_id", "counted_at");

-- CreateIndex
CREATE UNIQUE INDEX "pos_stock_counts_store_id_client_id_key" ON "pos_stock_counts"("store_id", "client_id");

-- Reports: POS sales by day and shop.
CREATE INDEX "orders_store_id_source_placed_at_idx" ON "orders"("store_id", "source", "placed_at");
