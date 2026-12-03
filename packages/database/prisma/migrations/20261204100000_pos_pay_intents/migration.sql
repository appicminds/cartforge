-- CreateTable
CREATE TABLE "pos_pay_intents" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "register_id" UUID NOT NULL,
    "device_id" UUID NOT NULL,
    "sale_client_id" UUID NOT NULL,
    "order_id" UUID,
    "provider" VARCHAR(20) NOT NULL,
    "mode" VARCHAR(10) NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "key_hash" CHAR(64) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'pending',
    "references" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "charge_id" VARCHAR(200),
    "failure_reason" VARCHAR(500),
    "message_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "paid_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "pos_pay_intents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pos_pay_intents_store_id_created_at_idx" ON "pos_pay_intents"("store_id", "created_at");

-- CreateIndex
CREATE INDEX "pos_pay_intents_references_idx" ON "pos_pay_intents" USING GIN ("references");

