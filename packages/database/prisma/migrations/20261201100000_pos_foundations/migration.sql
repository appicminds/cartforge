-- POS-0 (docs/POS.md): shop/warehouse locations, stock transfers, the Point of Sale tables,
-- POS columns on orders and payments, POS permissions and roles.

-- CreateEnum
CREATE TYPE "InventoryLocationKind" AS ENUM ('warehouse', 'shop');

-- CreateEnum
CREATE TYPE "PosRegisterStatus" AS ENUM ('active', 'archived');

-- CreateEnum
CREATE TYPE "PosShiftStatus" AS ENUM ('open', 'closed');

-- CreateEnum
CREATE TYPE "PosCashMovementKind" AS ENUM ('cash_in', 'cash_out');

-- AlterEnum
ALTER TYPE "StockMovementType" ADD VALUE 'transfer_out';
ALTER TYPE "StockMovementType" ADD VALUE 'transfer_in';

-- AlterTable
ALTER TABLE "inventory_locations" ADD COLUMN     "address" JSONB,
ADD COLUMN     "code" VARCHAR(12),
ADD COLUMN     "kind" "InventoryLocationKind" NOT NULL DEFAULT 'warehouse';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "client_id" UUID,
ADD COLUMN     "location_id" UUID,
ADD COLUMN     "pos_register_id" UUID,
ADD COLUMN     "pos_shift_id" UUID,
ADD COLUMN     "receipt_number" VARCHAR(40),
ADD COLUMN     "sold_at" TIMESTAMPTZ(3),
ADD COLUMN     "staff_id" UUID;

-- AlterTable
ALTER TABLE "payments" ADD COLUMN     "change_minor" BIGINT NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "stock_transfers" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "number" INTEGER NOT NULL,
    "from_location_id" UUID NOT NULL,
    "to_location_id" UUID NOT NULL,
    "note" VARCHAR(500),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfer_items" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "transfer_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "quantity" INTEGER NOT NULL,

    CONSTRAINT "stock_transfer_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_registers" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "location_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "code" VARCHAR(12) NOT NULL,
    "receipt_header" VARCHAR(500),
    "receipt_footer" VARCHAR(500),
    "tenders" TEXT[] DEFAULT ARRAY['cash', 'card', 'wallet']::TEXT[],
    "wallet_details" JSONB NOT NULL DEFAULT '{}',
    "default_float_minor" BIGINT NOT NULL DEFAULT 0,
    "status" "PosRegisterStatus" NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pos_registers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_devices" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "register_id" UUID NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "user_agent" VARCHAR(300),
    "app_version" VARCHAR(40),
    "paired_by" UUID,
    "paired_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMPTZ(3),
    "revoked_at" TIMESTAMPTZ(3),

    CONSTRAINT "pos_devices_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_pairing_codes" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "register_id" UUID NOT NULL,
    "code_hash" CHAR(64) NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "used_at" TIMESTAMPTZ(3),
    "created_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_pairing_codes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_staff" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "pin_hash" VARCHAR(200) NOT NULL,
    "pin_set_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "register_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "failed_attempts" INTEGER NOT NULL DEFAULT 0,
    "locked_until" TIMESTAMPTZ(3),
    "disabled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pos_staff_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_shifts" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "register_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "status" "PosShiftStatus" NOT NULL DEFAULT 'open',
    "opened_by" UUID,
    "closed_by" UUID,
    "opened_at" TIMESTAMPTZ(3) NOT NULL,
    "closed_at" TIMESTAMPTZ(3),
    "opening_float_minor" BIGINT NOT NULL DEFAULT 0,
    "expected_cash_minor" BIGINT,
    "counted_cash_minor" BIGINT,
    "difference_minor" BIGINT,
    "note" VARCHAR(500),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pos_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_cash_movements" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "client_id" UUID NOT NULL,
    "kind" "PosCashMovementKind" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "staff_id" UUID,
    "occurred_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_sync_flags" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "order_id" UUID,
    "shift_id" UUID,
    "kind" VARCHAR(40) NOT NULL,
    "details" JSONB NOT NULL DEFAULT '{}',
    "resolved_at" TIMESTAMPTZ(3),
    "resolved_by" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_sync_flags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_transfers_store_id_created_at_idx" ON "stock_transfers"("store_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "stock_transfers_store_id_number_key" ON "stock_transfers"("store_id", "number");

-- CreateIndex
CREATE INDEX "stock_transfer_items_transfer_id_idx" ON "stock_transfer_items"("transfer_id");

-- CreateIndex
CREATE INDEX "stock_transfer_items_variant_id_idx" ON "stock_transfer_items"("variant_id");

-- CreateIndex
CREATE INDEX "pos_registers_store_id_idx" ON "pos_registers"("store_id");

-- CreateIndex
CREATE UNIQUE INDEX "pos_registers_store_id_code_key" ON "pos_registers"("store_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "pos_devices_token_hash_key" ON "pos_devices"("token_hash");

-- CreateIndex
CREATE INDEX "pos_devices_store_id_idx" ON "pos_devices"("store_id");

-- CreateIndex
CREATE INDEX "pos_devices_register_id_idx" ON "pos_devices"("register_id");

-- CreateIndex
CREATE UNIQUE INDEX "pos_pairing_codes_code_hash_key" ON "pos_pairing_codes"("code_hash");

-- CreateIndex
CREATE INDEX "pos_pairing_codes_register_id_idx" ON "pos_pairing_codes"("register_id");

-- CreateIndex
CREATE UNIQUE INDEX "pos_staff_store_id_user_id_key" ON "pos_staff"("store_id", "user_id");

-- CreateIndex
CREATE INDEX "pos_shifts_register_id_opened_at_idx" ON "pos_shifts"("register_id", "opened_at");

-- CreateIndex
CREATE UNIQUE INDEX "pos_shifts_store_id_client_id_key" ON "pos_shifts"("store_id", "client_id");

-- CreateIndex
CREATE INDEX "pos_cash_movements_shift_id_idx" ON "pos_cash_movements"("shift_id");

-- CreateIndex
CREATE UNIQUE INDEX "pos_cash_movements_store_id_client_id_key" ON "pos_cash_movements"("store_id", "client_id");

-- CreateIndex
CREATE INDEX "pos_sync_flags_store_id_resolved_at_created_at_idx" ON "pos_sync_flags"("store_id", "resolved_at", "created_at");

-- CreateIndex
CREATE INDEX "orders_pos_register_id_placed_at_idx" ON "orders"("pos_register_id", "placed_at");

-- CreateIndex
CREATE UNIQUE INDEX "orders_store_id_client_id_key" ON "orders"("store_id", "client_id");

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_from_location_id_fkey" FOREIGN KEY ("from_location_id") REFERENCES "inventory_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_to_location_id_fkey" FOREIGN KEY ("to_location_id") REFERENCES "inventory_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "stock_transfers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfer_items" ADD CONSTRAINT "stock_transfer_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "inventory_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_pos_register_id_fkey" FOREIGN KEY ("pos_register_id") REFERENCES "pos_registers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_registers" ADD CONSTRAINT "pos_registers_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_registers" ADD CONSTRAINT "pos_registers_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "inventory_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_devices" ADD CONSTRAINT "pos_devices_register_id_fkey" FOREIGN KEY ("register_id") REFERENCES "pos_registers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_pairing_codes" ADD CONSTRAINT "pos_pairing_codes_register_id_fkey" FOREIGN KEY ("register_id") REFERENCES "pos_registers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_staff" ADD CONSTRAINT "pos_staff_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_shifts" ADD CONSTRAINT "pos_shifts_register_id_fkey" FOREIGN KEY ("register_id") REFERENCES "pos_registers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_cash_movements" ADD CONSTRAINT "pos_cash_movements_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "pos_shifts"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Location names are unique per store among active locations.
CREATE UNIQUE INDEX "inventory_locations_store_name_active_key"
  ON "inventory_locations" ("store_id", lower("name")) WHERE "status" = 'active';

-- New permissions for owners and administrators.
UPDATE "roles" SET "permissions" = ARRAY(
  SELECT DISTINCT unnest("permissions" || ARRAY['locations.write', 'pos.sell', 'pos.discount',
    'pos.refund', 'pos.cash_drawer', 'pos.manage'])
)
WHERE "key" IN ('owner', 'admin');

-- POS roles for existing stores (new stores get them from SYSTEM_ROLES).
INSERT INTO "roles" ("id", "store_id", "key", "name", "is_system", "permissions", "updated_at")
SELECT gen_random_uuid(), s."id", 'pos_cashier', 'POS Cashier', true,
       ARRAY['store.read', 'products.read', 'inventory.read', 'customers.read', 'pos.sell'], now()
FROM "stores" s
ON CONFLICT ("store_id", "key") DO NOTHING;

INSERT INTO "roles" ("id", "store_id", "key", "name", "is_system", "permissions", "updated_at")
SELECT gen_random_uuid(), s."id", 'pos_manager', 'POS Manager', true,
       ARRAY['store.read', 'products.read', 'inventory.read', 'inventory.adjust', 'customers.read',
             'customers.write', 'orders.read', 'pos.sell', 'pos.discount', 'pos.refund',
             'pos.cash_drawer', 'pos.manage'], now()
FROM "stores" s
ON CONFLICT ("store_id", "key") DO NOTHING;
