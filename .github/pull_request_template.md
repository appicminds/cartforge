## What and why

## Release checklist

Nothing goes live until every box is ticked, or says why it doesn't apply:
[docs/RELEASE-CHECKS.md](../docs/RELEASE-CHECKS.md).

- [ ] CI is green on this PR
- [ ] No migration deleted, renamed or reverted (a new migration undoes one)
- [ ] New migrations are safe on the live database (`IF NOT EXISTS`, defaults for `NOT NULL`, unique only where existing rows can't break it)
- [ ] Nothing destructive in one step (columns and tables are dropped a release after the code stops using them)
- [ ] Any edited existing migration is still safe where the old text already ran, and the reason is given here
- [ ] New settings or secrets are listed here and added on the server before merging
- [ ] `infrastructure/docker/compose.yml` unchanged, or noted here and copied to the server after merging
- [ ] Tried in the running app (admin and storefront), not only in tests
- [ ] Screens use the shared parts (one uniform look, `AGENTS.md`) and were compared side by side with an existing screen

## How it was tested
