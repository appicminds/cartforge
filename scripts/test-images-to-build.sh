#!/usr/bin/env bash
# Checks scripts/images-to-build.sh on a throwaway git repository.
set -euo pipefail
script="$(cd "$(dirname "$0")" && pwd)/images-to-build.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q && git config user.email t@example.com && git config user.name t
put() { mkdir -p "$(dirname "$1")" && printf '%s\n' "${2:-x$RANDOM}" >"$1"; }
for f in apps/api/src/a.ts apps/admin/src/a.tsx apps/storefront/src/a.tsx packages/server-kit/src/a.ts \
  store-apps/popups/api/popups.service.ts store-apps/popups/api/popups.module.ts \
  store-apps/popups/storefront/popups.tsx store-apps/popups/admin/index.ts \
  store-apps/wishlist/api/a.ts infrastructure/docker/Dockerfile infrastructure/docker/compose.yml \
  infrastructure/docker/caddy/Caddyfile pnpm-lock.yaml store-apps/popups/README.md; do put "$f"; done
put store-apps/popups/api/popups.controller.ts '@Controller("popups")'
git add -A && git commit -qm base
base=$(git rev-parse HEAD)

fail=0
check() { # description, expected app, expected popups, files to change...
  local what="$1" app="$2" popups="$3"
  shift 3
  git checkout -q "$base"
  for f in "$@"; do put "$f"; done
  git commit -qam "$what" --allow-empty
  local got want
  got="$("$script" "$base" "$base" | tr '\n' ' ')"
  want="app=$app popups=$popups "
  if [[ "$got" == "$want" ]]; then echo "ok   $what"; else echo "FAIL $what: got '$got', want '$want'"; fail=1; fi
}

check "Popups' server code only" false true store-apps/popups/api/popups.service.ts
check "Popups' data module" true true store-apps/popups/api/popups.module.ts
git checkout -q "$base"; put store-apps/popups/api/popups.controller.ts '@Controller("popups-v2")'
git commit -qam prefix; got="$("$script" "$base" "$base" | tr '\n' ' ')"
[[ "$got" == "app=true popups=true " ]] && echo "ok   a Popups route prefix (changed)" || { echo "FAIL prefix: $got"; fail=1; }
check "Popups' storefront part" true false store-apps/popups/storefront/popups.tsx
check "Popups' admin part" true false store-apps/popups/admin/index.ts
check "the admin" true false apps/admin/src/a.tsx
check "the storefront" true false apps/storefront/src/a.tsx
check "the main API" true true apps/api/src/a.ts
check "a shared package" true true packages/server-kit/src/a.ts
check "another app's server code" true false store-apps/wishlist/api/a.ts
check "the Dockerfile" true true infrastructure/docker/Dockerfile
check "compose.yml" true false infrastructure/docker/compose.yml
check "the Caddyfile" true false infrastructure/docker/caddy/Caddyfile
check "the lockfile" true true pnpm-lock.yaml
check "Markdown only" false false store-apps/popups/README.md
check "nothing" false false

git checkout -q "$base"
got="$("$script" "" "deadbeef" | tr '\n' ' ')"
[[ "$got" == "app=true popups=true " ]] && echo "ok   unknown live commits build" || { echo "FAIL unknown: $got"; fail=1; }

exit "$fail"
