# Endgame cycles

Run `bun --no-env-file scripts/ingest/src/cycles.ts` from the repository root.
It prints the stages, HP observations, missing values, errors and eligible rows.
A broken season exits nonzero. The other seasons still appear.

Edit `content/cycle-dates.json` after checking the game.

- Set `confirmedServerReset.toa` and `confirmedServerReset.whiwa` to `HH:mm` only if all regions reset at that same server-local time for that mode. Otherwise leave the entry out. A single Convex cycle cannot encode different regional wall times.
- Under `dpmatrix`, use the Encore `Season` number as the key. Each value has `start` and exclusive `finish` strings in server-local `YYYY-MM-DDTHH:mm`. The latest listed season is previewed even without dates. Only dated seasons are eligible.
- Check stage HP in the report. The Convex stage contract has no HP field. Wastes uses the pinned dungeon EntityLevel and shows monster base stats under otherEnemies. Stage HP is unknown, so there is no verified primary enemy to send to the solver.

For an authorized upload, `bun --env-file=scripts/ingest/.env scripts/ingest/src/cycle-upload.ts` refreshes the pages and posts eligible rows per mode to the configured dev site. Production requires `--prod --confirm-production=cycles` and the PROD-prefixed settings. A failure can leave other batches successfully published. Replaying a batch upserts by mode and cycle ID.
