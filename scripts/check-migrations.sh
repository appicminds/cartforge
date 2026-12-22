#!/usr/bin/env bash
# Release check: database migrations are only ever added.
#
# A migration that has run on the live database must stay in the repository, unchanged in
# name. Deleting or renaming one (for example by reverting the commit that added it) leaves
# its changes in the live database while the code forgets them, and the next migration that
# touches the same table can fail there and stop every later update. That is what took the
# site down on 20 Dec 2026. To undo a migration, add a new one that reverses it.
#
# Usage: scripts/check-migrations.sh <base-commit>   (compares <base-commit>...HEAD)
# See docs/RELEASE-CHECKS.md.
set -euo pipefail

base="${1:-}"
dir="packages/database/prisma/migrations"
if [[ -z "$base" || "$base" =~ ^0+$ ]] || ! git cat-file -e "$base^{commit}" 2>/dev/null; then
  echo "No base commit to compare with; skipping the migration history check."
  exit 0
fi

fail=0
while IFS=$'\t' read -r status path rest; do
  [[ "$path" == "$dir/migration_lock.toml" ]] && continue
  case "$status" in
    D*)
      echo "::error file=$path::Migration deleted: $path. Migrations that may have run on the live database must stay; add a new migration that reverses it instead."
      fail=1
      ;;
    R*)
      echo "::error file=$path::Migration renamed: $path -> $rest. Prisma would run it again under the new name; keep the original name."
      fail=1
      ;;
    M*)
      echo "::warning file=$path::Migration edited: $path. Databases that already ran it won't run the new text. Make it safe to run on those too (e.g. IF NOT EXISTS) and say why in the PR."
      ;;
  esac
done < <(git diff --name-status -M "$base...HEAD" -- "$dir")

if [[ $fail == 1 ]]; then
  echo "Migration history check FAILED. See docs/RELEASE-CHECKS.md."
  exit 1
fi
echo "Migration history check passed."
