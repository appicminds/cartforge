-- AlterTable
ALTER TABLE "cart_lines" ADD COLUMN     "parent_line_id" UUID;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "parent_item_id" UUID;

-- CreateTable
CREATE TABLE "addon_groups" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "heading" VARCHAR(120) NOT NULL DEFAULT '',
    "style" VARCHAR(10) NOT NULL DEFAULT 'cards',
    "applies_to" VARCHAR(12) NOT NULL DEFAULT 'all',
    "collection_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "product_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "excluded_product_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "addon_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "addon_options" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "group_id" UUID NOT NULL,
    "label" VARCHAR(80) NOT NULL,
    "description" VARCHAR(200) NOT NULL DEFAULT '',
    "tag" VARCHAR(40) NOT NULL DEFAULT '',
    "kind" VARCHAR(10) NOT NULL DEFAULT 'fixed',
    "price_minor" BIGINT,
    "linked_variant_id" UUID,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "addon_options_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "addon_groups_store_id_position_idx" ON "addon_groups"("store_id", "position");

-- CreateIndex
CREATE INDEX "addon_options_group_id_position_idx" ON "addon_options"("group_id", "position");

-- AddForeignKey
ALTER TABLE "cart_lines" ADD CONSTRAINT "cart_lines_parent_line_id_fkey" FOREIGN KEY ("parent_line_id") REFERENCES "cart_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addon_groups" ADD CONSTRAINT "addon_groups_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addon_options" ADD CONSTRAINT "addon_options_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "addon_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "addon_options" ADD CONSTRAINT "addon_options_linked_variant_id_fkey" FOREIGN KEY ("linked_variant_id") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- Add-on lines are looked up by their parent.
CREATE INDEX "cart_lines_parent_line_id_idx" ON "cart_lines"("parent_line_id");

