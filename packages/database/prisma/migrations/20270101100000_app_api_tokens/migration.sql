-- The app contract, release 1 (docs/APPS.md §9): short-lived app API tokens, one app for one
-- store. Only a hash of each token is stored. Re-runnable; nothing existing changes.

CREATE TABLE IF NOT EXISTS "public"."app_api_tokens" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "app_key" VARCHAR(40) NOT NULL,
    "token_hash" CHAR(64) NOT NULL,
    "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "last_used_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "app_api_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "app_api_tokens_token_hash_key" ON "public"."app_api_tokens"("token_hash");
CREATE INDEX IF NOT EXISTS "app_api_tokens_store_id_app_key_idx" ON "public"."app_api_tokens"("store_id", "app_key");
CREATE INDEX IF NOT EXISTS "app_api_tokens_expires_at_idx" ON "public"."app_api_tokens"("expires_at");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'app_api_tokens_store_id_fkey') THEN
    ALTER TABLE "public"."app_api_tokens" ADD CONSTRAINT "app_api_tokens_store_id_fkey"
      FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

-- The store apps' own logins must never read tokens.
REVOKE ALL ON "public"."app_api_tokens" FROM PUBLIC;
DO $$
DECLARE r TEXT;
BEGIN
  FOREACH r IN ARRAY ARRAY['app_reviews', 'app_popups', 'app_wishlist'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('REVOKE ALL ON "public"."app_api_tokens" FROM %I', r);
    END IF;
  END LOOP;
END $$;
