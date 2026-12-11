-- Reviews app (docs/APPS.md §3): reviews, their photos, and a rating cache on products.
-- CreateEnum
CREATE TYPE "ReviewStatus" AS ENUM ('pending', 'published', 'hidden', 'spam');

-- CreateEnum
CREATE TYPE "ReviewSource" AS ENUM ('email_request', 'storefront', 'import', 'admin');

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "rating_avg" DECIMAL(3,2) NOT NULL DEFAULT 0,
ADD COLUMN     "rating_count" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "reviews" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "variant_title" VARCHAR(200),
    "order_id" UUID,
    "customer_id" UUID,
    "rating" SMALLINT NOT NULL,
    "title" VARCHAR(120),
    "body" VARCHAR(5000) NOT NULL DEFAULT '',
    "author_name" VARCHAR(80) NOT NULL,
    "author_email" VARCHAR(254),
    "author_country" CHAR(2),
    "status" "ReviewStatus" NOT NULL DEFAULT 'pending',
    "source" "ReviewSource" NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "featured" BOOLEAN NOT NULL DEFAULT false,
    "reply_body" VARCHAR(2000),
    "replied_at" TIMESTAMPTZ(3),
    "replied_by" UUID,
    "published_at" TIMESTAMPTZ(3),
    "submitted_ip_hash" CHAR(64),
    "submitted_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_media" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "review_id" UUID NOT NULL,
    "media_asset_id" UUID NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "review_media_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "reviews_store_id_product_id_status_published_at_idx" ON "reviews"("store_id", "product_id", "status", "published_at" DESC);

-- CreateIndex
CREATE INDEX "reviews_store_id_status_submitted_at_idx" ON "reviews"("store_id", "status", "submitted_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "reviews_order_id_product_id_key" ON "reviews"("order_id", "product_id");

-- CreateIndex
CREATE INDEX "review_media_review_id_position_idx" ON "review_media"("review_id", "position");

-- CreateIndex
CREATE UNIQUE INDEX "review_media_review_id_media_asset_id_key" ON "review_media"("review_id", "media_asset_id");

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_media" ADD CONSTRAINT "review_media_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_media" ADD CONSTRAINT "review_media_media_asset_id_fkey" FOREIGN KEY ("media_asset_id") REFERENCES "media_assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Stars are whole numbers from 1 to 5.
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_check" CHECK ("rating" BETWEEN 1 AND 5);

-- New permission: approve, hide, reply to and delete reviews (owners and administrators).
UPDATE "roles" SET "permissions" = array_append("permissions", 'reviews.moderate')
WHERE "key" IN ('owner', 'admin') AND NOT ('reviews.moderate' = ANY("permissions"));
