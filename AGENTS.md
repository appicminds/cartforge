# Instructions for AI coding agents

Read this first. It applies to every agent working in this repository (Claude Code, ChatGPT and
Codex, Copilot, Cursor, Gemini and others) and to people too.

ShopsYard (repository `cartforge`) is a live, multi-store commerce platform. Real merchants'
stores run on what the `production` branch builds. A mistake that reaches it takes every store
down. See `README.md` for the layout and `docs/PLAN.md` for decisions.

## Before you start anything: one uniform (یکساں) look

Top of the checklist for every task, before any design or code. Every part of ShopsYard
must look and work the same way. Nothing gets its own one-off version.

1. **Reuse the shared parts; don't make new ones.** App dashboards are built only from
   `apps/admin/src/components/apps/`:
   - `dashboard-parts.tsx`: greeting and date range (`PeriodHeader`), the "this week" card
     (`WeekCard`) and `Shortcut`
   - `kpi-strip.tsx`: the At a glance strip, with the change from the period before, a
     trend line and a daily chart
   - `reviews/getting-started.tsx`: the Getting started checklist (`SetupChecklist`)
   - the app header card and the tab menu (active tab: orange underline only)
2. **Change the shared part.** If a screen needs something different, change the shared
   part so every app gets it, then check each app that uses it. If Popups gets a better card,
   Reviews gets it too.
3. **Compare before you show.** Put the new screen side by side with an existing one (for
   example the Reviews and Popups dashboards) and fix every difference before you call it
   done.
4. **Shoppers see the store's theme, never ShopsYard** (docs/APPS.md §7.1).

## Every new app: count its running cost

Every plan for a new app has a "Running cost to ShopsYard" part: what new servers or services
it needs, and what one store costs each month on each plan (trial, starter, growth, scale) if it
uses its whole allowance. Use real prices from the provider's own pricing page (email goes
through Resend). Plan prices are decided together at the end, once all the apps are planned, so
write down the cost and don't change prices for one app alone.

## Build so a second server can be added at any time

ShopsYard will grow from one server to several behind a load balancer (the plan: "Running apps
apart from the main system", Scaling roadmap). Nothing a store needs may live on only one server:

- **Files go through the storage driver** (`StorageDriver`), never straight to the server's disk.
- **Sessions, rate limits and locks live in Redis**, never in a server's memory.
- **Timed jobs run once, whichever server picks them up**: claim the work in the database
  (`FOR UPDATE SKIP LOCKED`) or take a Redis lock; don't rely on there being one scheduler.
- **Heavy work runs in the background** (video compression, big imports, bulk emails), one item
  at a time, at low priority, so it never slows down the stores.
- **Each app keeps its data to its own tables** and reaches the main system's data through its
  services or API, so it can later move to its own schema and its own deploy.

## Show first, then build

When the owner says "show me first", show the mockups or the plan and wait for approval
before writing any code.

## Going live: the non-negotiable rules

The full list and the reasons are in **[docs/RELEASE-CHECKS.md](docs/RELEASE-CHECKS.md)**. Read it
before changing anything that goes live. In short:

1. **Nothing goes live until every release check is green.** Never skip, disable, weaken or
   work around a check (no skipped tests, no `--no-verify`, no hand-moved `live` image tag) to
   get a release out. If a check is wrong, fix the check in its own PR and say why.
2. **Migrations are only ever added.** Never delete, rename or revert a migration in
   `packages/database/prisma/migrations/`, not even by reverting the commit that added it. To
   undo one, add a new migration that reverses it. (Reverting one took every store down in Dec
   2026.)
3. **Write migrations for the live database, not a fresh one.** Use `IF NOT EXISTS` /
   `IF EXISTS`; give new `NOT NULL` columns a default; add unique indexes only where existing
   rows can't break them; drop or rename columns and tables in two releases.
4. **Fill in the release checklist** in the PR template (`.github/pull_request_template.md`)
   for every PR into `production`.
5. **Run the checks before you push**: `pnpm format:check`, `pnpm build`, `pnpm lint`,
   `pnpm typecheck`, `pnpm test`, and `scripts/check-migrations.sh origin/production` when you
   touched migrations.
6. **Changes to `infrastructure/docker/compose.yml`** must be called out in the PR: the server
   keeps its own copy and needs it copied over (`docs/DEPLOY-SERVER.md`).

## Branches

- `production` is the live branch (the repository's default branch; until it is renamed, that
  is `claude/wonderful-cray-usln7h`). Merging into it deploys to the server, once CI has passed.
- Work on your own branch and open a PR into `production`. Don't push to `production` directly.
