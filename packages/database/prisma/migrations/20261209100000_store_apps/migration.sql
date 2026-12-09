-- Apps (docs/APPS.md): which first-party apps each store has installed.
CREATE TYPE "StoreAppStatus" AS ENUM ('installed', 'uninstalled');

CREATE TABLE "store_apps" (
    "id" UUID NOT NULL,
    "store_id" UUID NOT NULL,
    "app_key" VARCHAR(40) NOT NULL,
    "status" "StoreAppStatus" NOT NULL DEFAULT 'installed',
    "settings" JSONB NOT NULL DEFAULT '{}',
    "installed_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "installed_by" UUID,
    "uninstalled_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "store_apps_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "store_apps_store_id_app_key_key" ON "store_apps"("store_id", "app_key");
CREATE INDEX "store_apps_status_uninstalled_at_idx" ON "store_apps"("status", "uninstalled_at");

ALTER TABLE "store_apps" ADD CONSTRAINT "store_apps_store_id_fkey" FOREIGN KEY ("store_id") REFERENCES "stores"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- New permission: install apps and change their settings (owners and administrators get it).
UPDATE "roles" SET "permissions" = array_append("permissions", 'apps.manage')
WHERE "key" IN ('owner', 'admin') AND NOT ('apps.manage' = ANY("permissions"));
