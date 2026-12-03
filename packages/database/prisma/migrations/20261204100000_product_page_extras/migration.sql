-- WhatsApp number for the product page's "Chat with us" link.
ALTER TABLE "stores" ADD COLUMN "whatsapp" VARCHAR(20);

-- "Notify me when it's back" requests.
CREATE TABLE "stock_alerts" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "variant_id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "notified_at" TIMESTAMPTZ(3),

    CONSTRAINT "stock_alerts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "stock_alerts_variant_id_email_key" ON "stock_alerts"("variant_id", "email");
CREATE INDEX "stock_alerts_store_id_notified_at_idx" ON "stock_alerts"("store_id", "notified_at");

ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "stock_alerts" ADD CONSTRAINT "stock_alerts_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE CASCADE ON UPDATE CASCADE;
