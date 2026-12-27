#!/usr/bin/env bash
# Checks scripts/images-to-build.sh on a throwaway git repository with two apps.
set -euo pipefail
script="$(cd "$(dirname "$0")" && pwd)/images-to-build.sh"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
cd "$tmp"
git init -q && git config user.email t@example.com && git config user.name t
put() { # file [content]; a controller keeps its @Controller line unless content is given
  mkdir -p "$(dirname "$1")"
  if [[ -z "${2:-}" && "$1" == *.controller.ts ]]; then
    printf '%s\n' "$(grep '@Controller' "$1" 2>/dev/null)" "// x$RANDOM" >"$1"
  else
    printf '%s\n' "${2:-x$RANDOM}" >"$1"
  fi
}

for f in apps/api/src/a.ts apps/admin/src/a.tsx apps/storefront/src/a.tsx packages/server-kit/src/a.ts \
  store-apps/popups/storefront/popups.tsx store-apps/popups/admin/index.ts \
  store-apps/reviews/api/a.ts infrastructure/docker/Dockerfile infrastructure/docker/compose.yml \
  infrastructure/docker/caddy/Caddyfile pnpm-lock.yaml store-apps/popups/README.md; do put "$f"; done
# Each app: index → data module → service (the main API runs these); app module → controllers.
for k in popups wishlist; do
  d="store-apps/$k/api"
  put "$d/index.ts" "export { D } from \"./$k-data.module\";
export { M } from \"./$k.module\";
export { help } from \"./$k-helpers\";"
  put "$d/$k-data.module.ts" "import { S } from \"./$k.service\";"
  put "$d/$k.service.ts" "import { x } from \"./$k-shared\";"
  put "$d/$k-shared.ts"
  put "$d/$k-helpers.ts"
  put "$d/$k.module.ts" "import { C } from \"./$k.controller\";
import { D } from \"./$k-data.module\";"
  put "$d/$k.controller.ts" "@Controller(\"$k\")"
  put "$d/$k-storefront.service.ts"
done
git add -A && git commit -qm base
base=$(git rev-parse HEAD)

fail=0
run() { "$script" app="$base" popups="$base" wishlist="$base" | tr '\n' ' '; }
check() { # description, expected "app popups wishlist", files to change...
  local what="$1" want="$2"
  shift 2
  git checkout -q "$base"
  for f in "$@"; do put "$f"; done
  git commit -qam "$what" --allow-empty
  local a p w got
  read -r a p w <<<"$want"
  got="$(run)"
  if [[ "$got" == "app=$a popups=$p wishlist=$w " ]]; then echo "ok   $what"; else
    echo "FAIL $what: got '$got', want app=$a popups=$p wishlist=$w"
    fail=1
  fi
}

W=store-apps/wishlist/api
P=store-apps/popups/api
check "Wishlist's controller only" "false false true" $W/wishlist.controller.ts
check "Wishlist's storefront service only" "false false true" $W/wishlist-storefront.service.ts
check "Wishlist's app module (its controller list)" "true false true" $W/wishlist.module.ts
check "Wishlist's data module" "true false true" $W/wishlist-data.module.ts
check "a service the data module uses" "true false true" $W/wishlist.service.ts
check "a file that service imports" "true false true" $W/wishlist-shared.ts
check "a helper the index exports" "true false true" $W/wishlist-helpers.ts
check "Wishlist's index" "true false true" $W/index.ts
check "Popups' controller only" "false true false" $P/popups.controller.ts
check "both apps' controllers" "false true true" $P/popups.controller.ts $W/wishlist.controller.ts
check "Popups' screens" "true false false" store-apps/popups/storefront/popups.tsx store-apps/popups/admin/index.ts
check "an app without its own image" "true false false" store-apps/reviews/api/a.ts
check "the admin" "true false false" apps/admin/src/a.tsx
check "the storefront" "true false false" apps/storefront/src/a.tsx
check "the main API" "true true true" apps/api/src/a.ts
check "a shared package" "true true true" packages/server-kit/src/a.ts
check "the Dockerfile" "true true true" infrastructure/docker/Dockerfile
check "compose.yml" "true false false" infrastructure/docker/compose.yml
check "the Caddyfile" "true false false" infrastructure/docker/caddy/Caddyfile
check "the lockfile" "true true true" pnpm-lock.yaml
check "Markdown only" "false false false" store-apps/popups/README.md
check "nothing" "false false false"

git checkout -q "$base"; put $W/wishlist.controller.ts '@Controller("wishlist-v2")'
git commit -qam prefix
got="$(run)"
[[ "$got" == "app=true popups=false wishlist=true " ]] && echo "ok   a route prefix" || { echo "FAIL prefix: $got"; fail=1; }

git checkout -q "$base"
got="$("$script" app= popups=deadbeef wishlist="$base" | tr '\n' ' ')"
[[ "$got" == "app=true popups=true wishlist=false " ]] && echo "ok   unknown live commits build" || { echo "FAIL unknown: $got"; fail=1; }

exit "$fail"
