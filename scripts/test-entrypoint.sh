#!/usr/bin/env bash
# Checks infrastructure/docker/entrypoint.sh without Docker: runs its roles against a fake
# secrets folder and a fake app that prints the settings it was started with.
# (Dec 2026: reading extra.env overwrote `app popups`' key, so app-popups never started.)
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

mkdir -p "$tmp/secrets" "$tmp/app/apps/api/dist" "$tmp/bin"
printf 'SESSION_SECRET=s\nPOSTGRES_PASSWORD=pw\n' >"$tmp/secrets/secrets.env"
# The last line's name used to replace the app's key.
printf '# comment\nEMAIL_FROM="Shop <no-reply@example.com>"\nCARTFORGE_PREVIEW_APPS=wishlist\n' >"$tmp/secrets/extra.env"
cat >"$tmp/app/apps/api/dist/main.js" <<'JS'
const e = process.env;
console.log(JSON.stringify({ APP_ONLY: e.APP_ONLY ?? null, EXTERNAL_APPS: e.EXTERNAL_APPS ?? null,
  EMAIL_FROM: e.EMAIL_FROM ?? null, CARTFORGE_PREVIEW_APPS: e.CARTFORGE_PREVIEW_APPS ?? null,
  DATABASE_URL: e.DATABASE_URL ?? null }));
JS
# Stand-in for setpriv (there's no `node` user here): drop its options, run the rest.
cat >"$tmp/bin/setpriv" <<'SH'
#!/usr/bin/env bash
while [[ "${1:-}" == --* ]]; do shift; done
exec "$@"
SH
chmod +x "$tmp/bin/setpriv"

run() {
  PATH="$tmp/bin:$PATH" SHOPSYARD_SECRETS_DIR="$tmp/secrets" SHOPSYARD_APP_DIR="$tmp/app" \
    EXTERNAL_APPS=popups bash "$here/infrastructure/docker/entrypoint.sh" "$@"
}
fail() { echo "FAIL: $*" >&2; exit 1; }
expect() { # json key value
  got="$(node -e 'const o=JSON.parse(process.argv[1]); process.stdout.write(String(o[process.argv[2]]))' "$1" "$2")"
  [[ "$got" == "$3" ]] || fail "$2: expected '$3', got '$got'"
}

out="$(run app popups)"
expect "$out" APP_ONLY popups
expect "$out" EXTERNAL_APPS null
expect "$out" CARTFORGE_PREVIEW_APPS wishlist
expect "$out" EMAIL_FROM "Shop <no-reply@example.com>"
expect "$out" DATABASE_URL "postgresql://shopsyard:pw@postgres:5432/shopsyard"

# Popups and Wishlist sign in with their own logins once init has made their passwords;
# Reviews doesn't yet.
printf 'APP_POPUPS_DB_PASSWORD=abc123\nAPP_WISHLIST_DB_PASSWORD=def456\nAPP_REVIEWS_DB_PASSWORD=789abc\n' >>"$tmp/secrets/secrets.env"
out="$(run app popups)"
expect "$out" DATABASE_URL "postgresql://app_popups:abc123@postgres:5432/shopsyard"
out="$(run app wishlist)"
expect "$out" DATABASE_URL "postgresql://app_wishlist:def456@postgres:5432/shopsyard"
out="$(run app reviews)"
expect "$out" DATABASE_URL "postgresql://shopsyard:pw@postgres:5432/shopsyard"
sed -i '/^APP_POPUPS_DB_PASSWORD=/d' "$tmp/secrets/secrets.env"
out="$(run app popups 2>/dev/null)"
expect "$out" DATABASE_URL "postgresql://shopsyard:pw@postgres:5432/shopsyard"

if run app 'Bad Key' >/dev/null 2>&1; then fail "app with a bad key should refuse to start"; fi
if run app >/dev/null 2>&1; then fail "app without a key should refuse to start"; fi

echo "entrypoint checks passed"
