-- Standard product category (Shopify Standard Product Taxonomy id, e.g. "aa-1-23-9").
ALTER TABLE "products" ADD COLUMN "taxonomy_category" VARCHAR(40);
