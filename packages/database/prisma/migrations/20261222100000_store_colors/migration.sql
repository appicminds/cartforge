-- CreateTable
CREATE TABLE "store_colors" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "name_key" VARCHAR(80) NOT NULL,
    "hex" VARCHAR(7) NOT NULL,
    "base_colors" VARCHAR(20)[] DEFAULT ARRAY[]::VARCHAR(20)[],
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_colors_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "store_colors_store_id_name_key_key" ON "store_colors"("store_id", "name_key");

-- AddForeignKey
ALTER TABLE "store_colors" ADD CONSTRAINT "store_colors_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Colours already picked on products join the library (the latest pick per name wins).
INSERT INTO "store_colors" ("id", "store_id", "name", "name_key", "hex", "updated_at")
SELECT gen_random_uuid(), x.store_id, x.value, x.key, x.swatch, CURRENT_TIMESTAMP
  FROM (
    SELECT DISTINCT ON (v.store_id, lower(v.value))
           v.store_id, v.value, lower(v.value) AS key, lower(v.swatch) AS swatch
      FROM "product_option_values" v
     WHERE v.swatch IS NOT NULL
     ORDER BY v.store_id, lower(v.value), v.created_at DESC
  ) x
ON CONFLICT DO NOTHING;
