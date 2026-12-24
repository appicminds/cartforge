# Release checks: what must pass before code goes live

**Rule: nothing goes live until every check below is green.** Live means the `production`
branch, built into the `live` images that the server (shopsyard.com, every client store) runs.
If one check fails, that version does not go live: the server keeps the last good version, and
the fix is a new commit, never a way around the check.

This applies to everyone who changes this repository, people and AI coding agents alike
(Claude, ChatGPT/Codex, Copilot, Cursor and others).

## Why these checks exist

Every store was down from 20 Dec 2026 06:04 UTC until 22 Dec 11:13 UTC:

1. On 3 Dec a migration added `product_option_values.swatch` (and other columns) to the live
   database. On 6 Dec the commit was reverted: the migration file left the repository, but its
   columns stayed in the live database.
2. On 20 Dec a new migration added `swatch` again. It failed on the live database ("column
   already exists"), so Prisma refused every later migration.
3. The updater had already replaced the running containers. The new ones waited for the
   migration, never started, and the site went dark. The updater still logged "updated".

Each check below closes one of those gaps, or one like them.

## The checks, in the order they run

### 1. Before merging: the PR checklist (manual, by the author)

Every PR into `production` has the checklist from `.github/pull_request_template.md`. Tick each
box, or write why it doesn't apply. Don't merge with an unticked box.

| #   | Scenario                                                                                                                                                                                                                                             | Why                                                                        |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 1.1 | CI is green on the PR (all of section 2)                                                                                                                                                                                                             | Red CI never goes live anyway (section 3), so don't merge it               |
| 1.2 | No migration was deleted, renamed or reverted. To undo one, a new migration reverses it                                                                                                                                                              | The 20 Dec cause. Also enforced by CI (2.1)                                |
| 1.3 | A new migration is safe on the live database: it works if run on a database where its change half exists (`IF NOT EXISTS`, `IF EXISTS`), adds `NOT NULL` columns with a default, and adds unique indexes only where existing rows can't violate them | Live data and leftovers differ from a fresh test database                  |
| 1.4 | Nothing destructive without a plan: dropping or renaming a column or table is done in two releases (stop using it first, drop it later)                                                                                                              | The old version keeps running until the update finishes, and on a rollback |
| 1.5 | An edited existing migration is still safe on databases that already ran the old text; the PR says why it was edited                                                                                                                                 | Those databases never run the new text                                     |
| 1.6 | New settings or secrets are listed in the PR and added on the server (`/secrets/extra.env`) before merging                                                                                                                                           | A missing setting can stop the API starting                                |
| 1.7 | If `infrastructure/docker/compose.yml` changed: the PR says so, and the new file is copied to the server after merging (`docs/DEPLOY-SERVER.md`)                                                                                                     | The server keeps its own copy                                              |
| 1.8 | The change was tried in the running app (admin and storefront), not only in tests                                                                                                                                                                    | Tests don't cover everything                                               |

### 2. On every PR and every push: CI (automatic, `.github/workflows/ci.yml`, job `verify`)

| #   | Check                                 | Command                                  | Catches                                                       |
| --- | ------------------------------------- | ---------------------------------------- | ------------------------------------------------------------- |
| 2.1 | Migration history: only ever added    | `scripts/check-migrations.sh <base>`     | A deleted or renamed migration (fails); an edited one (warns) |
| 2.2 | Formatting                            | `pnpm format:check`                      | Unformatted files                                             |
| 2.3 | Build every app and package           | `pnpm build`                             | Code that doesn't compile or bundle                           |
| 2.4 | Lint                                  | `pnpm lint`                              | Bugs and rule breaks found by ESLint                          |
| 2.5 | Typecheck                             | `pnpm typecheck`                         | Type errors                                                   |
| 2.6 | API loads as CommonJS                 | `pnpm --filter @cartforge/api check:cjs` | An ES-only dependency that would crash the API at start       |
| 2.7 | Migrations and seed on a new database | `pnpm db:migrate && pnpm db:seed`        | Broken SQL, migrations out of order                           |
| 2.8 | Unit and API integration tests        | `pnpm test`                              | Broken behaviour                                              |
| 2.9 | End-to-end tests (admin, storefront)  | `pnpm test:e2e`                          | Broken screens and flows                                      |

### 3. After merging: the release gate (automatic, `.github/workflows/images.yml`)

| #   | Check                                                                                                                                          | Job       |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| 3.1 | The server images build                                                                                                                        | `build`   |
| 3.2 | CI (all of section 2) passed on this exact commit. Only then do `live` and `latest` move to it. If CI fails or is cancelled, nothing goes live | `release` |

### 4. On the server, before switching (automatic, the `updater` in `compose.yml`)

| #   | Check                                                                                                                                                                                                                      | If it fails                                                                    |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| 4.1 | **Rehearsal**: the new migrations run on a copy of the live database (`shopsyard_check`: a full copy up to `REHEARSAL_MAX_MB`, 4096 by default, else its structure and migration history). This catches the 20 Dec failure | Log: `database rehearsal FAILED on a copy`. Live database and site not touched |
| 4.2 | The migrations run on the live database, while the old version keeps serving                                                                                                                                               | Log: `database update FAILED`. The site keeps running the old version          |
| 4.3 | The new containers replace the old ones, and every one of them is running                                                                                                                                                  | Log: `update FAILED, not running the new version`. Retried on the next check   |

### 5. After switching (automatic, `images.yml` job `server`)

| #   | Check                                                                                    | If it fails                                    |
| --- | ---------------------------------------------------------------------------------------- | ---------------------------------------------- |
| 5.1 | The server reports the new commit at `https://shopsyard.com/api/v1/health` within 20 min | The "Server images" run goes red: look at once |

If 5.1 is red: on the server, `cd /opt/shopsyard && docker compose ps -a` and
`docker compose logs --tail 40 updater migrate api`. Recovery steps are in
`docs/DEPLOY-SERVER.md` ("A migration failed").

## Making GitHub enforce it

Section 3 already stops red code going live. To also stop the merge button, a repository admin
turns on branch protection for `production`: Settings → Branches → Add rule → `production` →
"Require status checks to pass before merging" → select `verify`.

## Changing these checks

Add a check when an incident or near miss shows a gap. Never remove or weaken one to get a
release out. Change it in a PR that says why, and update this document in the same PR.
