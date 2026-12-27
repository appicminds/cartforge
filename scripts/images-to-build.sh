#!/usr/bin/env bash
# Which server images a commit needs (images.yml). Each image is rebuilt only when a file it
# uses changed since the commit its live image was built from, so a change to one app
# rebuilds and restarts only that app (plan: "Running apps apart from the main system").
#
#   scripts/images-to-build.sh <app-live-commit> <popups-live-commit> [<commit>]
#
# An empty or unknown live commit means "build it". Prints `app=true|false` and
# `popups=true|false`, one per line (for $GITHUB_OUTPUT).
#
# shopsyard-app (the API, admin and storefront) uses everything except Popups' server code,
# which runs in app-popups. It still has Popups' data module (the 30-day purge) and reads
# Popups' route prefixes, so a change to popups.module.ts, its index or a @Controller(...)
# line rebuilds it too.
# shopsyard-app-popups (the API alone, with Popups) doesn't use the admin, the storefront,
# the apps' screens or other apps' folders.
set -euo pipefail

head="${3:-HEAD}"

known() { [[ -n "$1" ]] && git cat-file -e "$1^{commit}" 2>/dev/null; }

changed() { # files changed between $1 and $head that an image may use (Markdown never counts)
  git diff --name-only "$1" "$head" -- \
    apps packages store-apps infrastructure/docker pnpm-lock.yaml pnpm-workspace.yaml \
    turbo.json package.json tsconfig.base.json |
    grep -v '\.md$' || true
}

app_needs() {
  known "$1" || return 0
  local f popups_api=0
  while IFS= read -r f; do
    [[ -z "$f" ]] && continue
    case "$f" in
      store-apps/popups/api/popups.module.ts | store-apps/popups/api/index.ts) return 0 ;;
      store-apps/popups/api/*) popups_api=1 ;;
      *) return 0 ;;
    esac
  done < <(changed "$1")
  # Popups' own server code only: the main API needs it only if a route prefix moved.
  [[ "$popups_api" == 1 ]] &&
    git diff "$1" "$head" -- 'store-apps/popups/api/*.controller.ts' | grep -q '^[-+].*@Controller(' &&
    return 0
  return 1
}

popups_needs() {
  known "$1" || return 0
  local f
  while IFS= read -r f; do
    [[ -z "$f" ]] && continue
    case "$f" in
      apps/admin/* | apps/storefront/* | apps/worker/*) ;;
      store-apps/*/admin/* | store-apps/*/storefront/*) ;;
      infrastructure/docker/caddy/* | infrastructure/docker/compose.yml) ;;
      store-apps/popups/*) return 0 ;;
      store-apps/*) ;; # another app's folder
      *) return 0 ;;
    esac
  done < <(changed "$1")
  return 1
}

if app_needs "$1"; then echo "app=true"; else echo "app=false"; fi
if popups_needs "$2"; then echo "popups=true"; else echo "popups=false"; fi
