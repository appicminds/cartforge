#!/usr/bin/env bash
# ShopsYard container entrypoint. One image, several roles:
#   init        create the server's secrets once (kept in the "secrets" volume)
#   migrate     apply database migrations; promote PLATFORM_ADMIN_EMAIL
#   api         the REST API (port 4000)
#   app <key>   one store app on its own, e.g. `app popups` (the API with APP_ONLY=<key>, port 4000)
#   admin       the website and merchant admin (port 3000)
#   storefront  every store (port 3100)
#   scheduler   timed jobs: starts and ends scheduled sales
set -euo pipefail

SECRETS_DIR="${SHOPSYARD_SECRETS_DIR:-/secrets}"
APP_DIR="${SHOPSYARD_APP_DIR:-/app}"
SECRETS="$SECRETS_DIR/secrets.env"
EXTRA="$SECRETS_DIR/extra.env"
role="${1:-api}"

as_node() { exec setpriv --reuid=node --regid=node --init-groups "$@"; }

load_env() {
  # Local, so reading extra.env can't overwrite the caller's variables (it once replaced
  # `app <key>`'s key with the last setting's name).
  local line key val
  if [[ ! -f "$SECRETS" ]]; then
    echo "Secrets not found in $SECRETS: the init container must run first." >&2
    exit 1
  fi
  set -a
  # shellcheck disable=SC1090
  . "$SECRETS"
  set +a
  # Settings added later by the operator (email, storage keys…): see docs/DEPLOY-SERVER.md.
  # Read as plain KEY=value lines, never run as shell, so a value like
  # EMAIL_FROM=Shop <no-reply@…> can't break the start. Surrounding quotes are dropped.
  if [[ -f "$EXTRA" ]]; then
    while IFS= read -r line || [[ -n "$line" ]]; do
      line="${line%$'\r'}"
      [[ -z "$line" || "$line" == \#* || "$line" != *=* ]] && continue
      key="${line%%=*}"
      val="${line#*=}"
      if [[ ${#val} -ge 2 && ( "$val" == \"*\" || "$val" == \'*\' ) ]]; then val="${val:1:${#val}-2}"; fi
      [[ "$key" =~ ^[A-Z_][A-Z0-9_]*$ ]] && export "$key=$val"
    done <"$EXTRA"
  fi
  # MIGRATE_DB: the updater's rehearsal runs the migrations on a copy (shopsyard_check).
  export DATABASE_URL="postgresql://shopsyard:${POSTGRES_PASSWORD}@${POSTGRES_HOST:-postgres}:5432/${MIGRATE_DB:-shopsyard}"
}

case "$role" in
  init)
    umask 077
    mkdir -p "$SECRETS_DIR"
    if [[ ! -f "$SECRETS" ]]; then
      rand() { node -e "process.stdout.write(require('crypto').randomBytes($1).toString('base64'))"; }
      hex() { node -e "process.stdout.write(require('crypto').randomBytes($1).toString('hex'))"; }
      {
        echo "# Created once on first start. Never change APP_ENCRYPTION_KEY: it unlocks"
        echo "# stored payment credentials and two-factor secrets. Back this file up."
        echo "SESSION_SECRET=$(hex 48)"
        echo "APP_ENCRYPTION_KEY=$(rand 32)"
        echo "CRON_SECRET=$(hex 24)"
        echo "STOREFRONT_REVALIDATE_SECRET=$(hex 24)"
        echo "POSTGRES_PASSWORD=$(hex 24)"
      } >"$SECRETS"
      echo "Created new server secrets."
    fi
    # Each store app's own database login (docs/DEPLOY-SERVER.md, "Database logins"): its
    # password is added once, to this same file, so it's kept and backed up with the rest.
    for key in REVIEWS POPUPS WISHLIST; do
      if ! grep -q "^APP_${key}_DB_PASSWORD=" "$SECRETS"; then
        echo "APP_${key}_DB_PASSWORD=$(node -e "process.stdout.write(require('crypto').randomBytes(24).toString('hex'))")" >>"$SECRETS"
        echo "Added the database password for app_${key,,}."
      fi
      # Its app secret for the app API (docs/APPS.md §9): swapped for a store's token.
      if ! grep -q "^APP_${key}_API_SECRET=" "$SECRETS"; then
        echo "APP_${key}_API_SECRET=$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))")" >>"$SECRETS"
        echo "Added the app API secret for ${key,,}."
      fi
    done
    # Postgres reads its password from its own file.
    grep '^POSTGRES_PASSWORD=' "$SECRETS" | cut -d= -f2- | tr -d '\n' >"$SECRETS_DIR/postgres_password"
    chown root:node "$SECRETS" && chmod 640 "$SECRETS"
    [[ -f "$EXTRA" ]] && chown root:node "$EXTRA" && chmod 640 "$EXTRA"
    chmod 644 "$SECRETS_DIR/postgres_password"
    mkdir -p /data/storage && chown -R node:node /data/storage
    exit 0
    ;;

  migrate)
    load_env
    cd /app/packages/database
    for attempt in 1 2 3 4 5; do
      if ./node_modules/.bin/prisma migrate deploy; then break; fi
      [[ $attempt == 5 ]] && { echo "Migrations failed." >&2; exit 1; }
      echo "Database not ready (attempt $attempt); retrying in 5s…" >&2
      sleep 5
    done
    # The store apps' own logins (created by the migrations, without a password) get theirs
    # from the secrets file and may now sign in. Not on the updater's rehearsal copy: logins
    # are shared by every database on the server.
    if [[ -z "${MIGRATE_DB:-}" ]]; then
      node -e '
        const { PrismaClient } = require("@prisma/client");
        const prisma = new PrismaClient();
        (async () => {
          for (const app of ["reviews", "popups", "wishlist"]) {
            const login = `app_${app}`;
            const pw = process.env[`APP_${app.toUpperCase()}_DB_PASSWORD`] ?? "";
            // Set by init, which an update may run after this one: then it is set next time.
            if (!/^[0-9a-f]{32,}$/.test(pw)) { console.log(`No password for ${login} yet: set on the next update.`); continue; }
            const [{ n }] = await prisma.$queryRaw`SELECT count(*)::int AS n FROM pg_roles WHERE rolname = ${login}`;
            if (!n) continue;
            const q = "\u0027"; // a single quote: this script sits inside one in the shell
            await prisma.$executeRawUnsafe(`ALTER ROLE "${login}" WITH LOGIN PASSWORD ${q}${pw}${q}`);
          }
        })()
          // Never stops an update: the logins are set again on the next migrate.
          .catch((e) => console.error("Could not set the app logins (tried again next time):", e.message))
          .finally(() => prisma.$disconnect());
      '
    fi
    # No seed: each store gets its roles when it is created (sign-up).
    if [[ -n "${PLATFORM_ADMIN_EMAIL:-}" && -z "${MIGRATE_DB:-}" ]]; then
      node -e '
        const { PrismaClient } = require("@prisma/client");
        const prisma = new PrismaClient();
        const email = process.env.PLATFORM_ADMIN_EMAIL.trim().toLowerCase();
        prisma.user
          .updateMany({ where: { email }, data: { is_platform_admin: true } })
          .then((r) => console.log(r.count ? `Platform admin: ${email}` : `No account yet for ${email}: sign up, then restart.`))
          .finally(() => prisma.$disconnect());
      '
    fi
    exit 0
    ;;

  api)
    load_env
    cd /app/apps/api
    as_node node dist/main.js
    ;;

  app)
    # One store app in its own container (plan: "Running apps apart from the main system").
    app_key="${2:-}"
    if [[ ! "$app_key" =~ ^[a-z][a-z0-9-]*$ ]]; then
      echo "Usage: app <key>, e.g. app popups" >&2
      exit 64
    fi
    load_env
    # Apps switched to their own database login (docs/DEPLOY-SERVER.md, "Database logins"),
    # one release at a time. Until init has made its password, the app keeps the main login.
    case " popups wishlist reviews " in
      *" $app_key "*)
        pw_var="APP_${app_key^^}_DB_PASSWORD"
        pw_var="${pw_var//-/_}"
        if [[ -n "${!pw_var:-}" ]]; then
          export DATABASE_URL="postgresql://app_${app_key//-/_}:${!pw_var}@${POSTGRES_HOST:-postgres}:5432/shopsyard"
        else
          echo "No $pw_var yet: app-$app_key signs in with the main login." >&2
        fi
        ;;
    esac
    export APP_ONLY="$app_key"
    unset EXTERNAL_APPS
    cd "$APP_DIR/apps/api"
    as_node node dist/main.js
    ;;

  admin)
    load_env
    cd /app/apps/admin
    as_node node_modules/.bin/next start --port 3000 --hostname 0.0.0.0
    ;;

  storefront)
    load_env
    cd /app/apps/storefront
    as_node node_modules/.bin/next start --port 3100 --hostname 0.0.0.0
    ;;

  scheduler)
    load_env
    # Scheduled jobs: sales every 15 minutes, video compression every 5 minutes, review-request
    # and wishlist emails hourly, and the data of apps uninstalled 30+ days ago once a day.
    as_node node -e '
      const run = (job) => async () => {
        try {
          const r = await fetch(`http://api:4000/api/v1/internal/cron/${job}`, {
            headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
          });
          console.log(new Date().toISOString(), job, r.status);
        } catch (e) {
          console.error(new Date().toISOString(), job, "failed:", e.message);
        }
      };
      const every = (job, minutes) => {
        setTimeout(run(job), 60_000);
        setInterval(run(job), minutes * 60_000);
      };
      every("sales", 15);
      every("videos", 5);
      every("reviews", 60);
      every("wishlist", 60);
      every("apps", 24 * 60);
    '
    ;;

  *)
    exec "$@"
    ;;
esac
