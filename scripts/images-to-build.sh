#!/usr/bin/env bash
# Which server images a commit needs (images.yml). Each image is rebuilt only when a file it
# uses changed since the commit its live image was built from, so a change to one app
# rebuilds and restarts only that app (plan: "Running apps apart from the main system").
#
#   scripts/images-to-build.sh app=<live commit> <key>=<live commit>… [--head <commit>]
#
# `app` is shopsyard-app; each <key> is an app with its own image, shopsyard-app-<key>
# (store-apps/<key>). An empty or unknown live commit means "build it". Prints
# `<name>=true|false`, one per line, in the order given (for $GITHUB_OUTPUT).
#
# shopsyard-app (the API, admin and storefront) uses everything except an app's own server
# code, which runs in that app's container. It does use, from store-apps/<key>/api/, the
# files its index exports (the data module: purger and timed jobs, and helpers the main
# system calls) and what they import, but not the app module's own imports. It reads the
# app's route prefixes from the app module's controller list, so a change to <key>.module.ts
# or to a @Controller(...) line rebuilds it too.
# shopsyard-app-<key> (the API alone, with that app) doesn't use the admin, the storefront,
# the apps' screens or other apps' folders.
set -euo pipefail

head=HEAD
names=()
declare -A live=()
while (($#)); do
  case "$1" in
    --head) head="$2"; shift 2 ;;
    *=*) names+=("${1%%=*}"); live["${1%%=*}"]="${1#*=}"; shift ;;
    *) echo "usage: $0 app=<commit> <key>=<commit>… [--head <commit>]" >&2; exit 64 ;;
  esac
done

known() { [[ -n "$1" ]] && git cat-file -e "$1^{commit}" 2>/dev/null; }

changed() { # files changed between $1 and $head that an image may use (Markdown never counts)
  git diff --name-only "$1" "$head" -- \
    apps packages store-apps infrastructure/docker pnpm-lock.yaml pnpm-workspace.yaml \
    turbo.json package.json tsconfig.base.json |
    grep -v '\.md$' || true
}

# The files of store-apps/<key>/api/ that the main API runs, at $head: index.ts and what it
# imports, following relative imports, but not past the app module (<key>.module.ts).
main_files() {
  local key="$1" dir="store-apps/$1/api" todo=("index.ts") f g
  declare -A seen=()
  while ((${#todo[@]})); do
    f="${todo[0]}"; todo=("${todo[@]:1}")
    [[ -n "${seen[$f]:-}" ]] && continue
    seen[$f]=1
    [[ "$f" == "$key.module.ts" ]] && continue
    while IFS= read -r g; do
      g="${g#./}"
      [[ "$g" == *.ts ]] || g="$g.ts"
      todo+=("$g")
    done < <(git show "$head:$dir/$f" 2>/dev/null | grep -oE "from \"\./[^\"]+\"" | sed -E 's/from "(.*)"/\1/')
  done
  for f in "${!seen[@]}"; do echo "$dir/$f"; done
}

app_needs() {
  known "$1" || return 0
  local f key
  local -A own=() main=()
  for key in "${names[@]}"; do
    [[ "$key" == app ]] && continue
    own[$key]=1
    while IFS= read -r f; do main[$f]=1; done < <(main_files "$key")
  done
  local files
  files="$(changed "$1")"
  while IFS= read -r f; do
    [[ -z "$f" ]] && continue
    [[ -n "${main[$f]:-}" ]] && return 0
    key="${f#store-apps/}"; key="${key%%/*}"
    [[ "$f" == "store-apps/$key/api/"* && -n "${own[$key]:-}" ]] && continue
    return 0
  done <<<"$files"
  # Only apps' own server code: the main API needs it only if a route prefix moved.
  for key in "${!own[@]}"; do
    git diff "$1" "$head" -- "store-apps/$key/api/*.controller.ts" | grep -q '^[-+].*@Controller(' && return 0
  done
  return 1
}

app_image_needs() { # key, live commit
  known "$2" || return 0
  local f
  while IFS= read -r f; do
    [[ -z "$f" ]] && continue
    case "$f" in
      apps/admin/* | apps/storefront/* | apps/worker/*) ;;
      store-apps/*/admin/* | store-apps/*/storefront/*) ;;
      infrastructure/docker/caddy/* | infrastructure/docker/compose.yml) ;;
      "store-apps/$1/"*) return 0 ;;
      store-apps/*) ;; # another app's folder
      *) return 0 ;;
    esac
  done < <(changed "$2")
  return 1
}

for name in "${names[@]}"; do
  if [[ "$name" == app ]]; then
    if app_needs "${live[app]}"; then echo "app=true"; else echo "app=false"; fi
  elif app_image_needs "$name" "${live[$name]}"; then
    echo "$name=true"
  else
    echo "$name=false"
  fi
done
