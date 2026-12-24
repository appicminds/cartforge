-- AlterTable
ALTER TABLE "products" ADD COLUMN     "hide_auto_labels" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "labels" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "key" VARCHAR(40) NOT NULL,
    "name" VARCHAR(40) NOT NULL,
    "style" VARCHAR(10) NOT NULL DEFAULT 'neutral',
    "position" INTEGER NOT NULL DEFAULT 0,
    "kind" VARCHAR(10) NOT NULL DEFAULT 'manual',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "translations" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "labels_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_labels" (
    "product_id" UUID NOT NULL,
    "label_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_labels_pkey" PRIMARY KEY ("product_id","label_id")
);

-- CreateTable
CREATE TABLE "label_collection_rules" (
    "label_id" UUID NOT NULL,
    "collection_id" UUID NOT NULL,
    "store_id" UUID NOT NULL,

    CONSTRAINT "label_collection_rules_pkey" PRIMARY KEY ("label_id","collection_id")
);

-- CreateIndex
CREATE INDEX "labels_store_id_position_idx" ON "labels"("store_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "labels_store_id_key_key" ON "labels"("store_id", "key");

-- CreateIndex
CREATE INDEX "product_labels_label_id_idx" ON "product_labels"("label_id");

-- CreateIndex
CREATE INDEX "label_collection_rules_collection_id_idx" ON "label_collection_rules"("collection_id");

-- AddForeignKey
ALTER TABLE "labels" ADD CONSTRAINT "labels_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_labels" ADD CONSTRAINT "product_labels_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_labels" ADD CONSTRAINT "product_labels_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_collection_rules" ADD CONSTRAINT "label_collection_rules_label_id_fkey" FOREIGN KEY ("label_id") REFERENCES "labels"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "label_collection_rules" ADD CONSTRAINT "label_collection_rules_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "collections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

