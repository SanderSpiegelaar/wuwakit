# Confirmed Convene schedule

Coverage starts on 2026-06-08, the beginning of the patch containing the oldest pulls in the roughly six-month history on 2026-12-27. The last confirmed window closes on 2027-02-01 at noon server time. Leave gaps empty. Have the owner confirm each patch before upload.

Each row is one window in which a history pool's featured five-stars stay the same. Use the complete illustrated schedule when the text notice only lists reruns. The solver cannot use two rows that cover one pull, so start a new row when a pool's featured set changes. In 3.4 the Lucilla row stops when Cartethyia joins on June 18, and the next row lists both until July 9.

Kuro lists the final minute inclusively. Store the next minute as the exclusive end, so 09:59 hands off to 10:00. Encode server wall times as UTC milliseconds. For update openings use the scheduled end of maintenance at 11:00 UTC+8 (03:00 UTC), per Kuro's notices for [4.0](https://wutheringwaves.kurogames.com/en/main/news/detail/5930), [3.8](https://wutheringwaves.kurogames.com/en/main/news/detail/5705), [3.7](https://wutheringwaves.kurogames.com/en/main/news/detail/5476), [3.6](https://wutheringwaves.kurogames.com/en/main/news/detail/5281), [3.5](https://wutheringwaves.kurogames.com/en/main/news/detail/4973) and [3.4](https://wutheringwaves.kurogames.com/en/main/news/detail/4765).

From the repository root, run `bun --no-env-file scripts/ingest/src/banners.ts check dist/4.0.8-4/game-data.json` with the current bundle. Pass the last uploaded JSON as an optional final argument to see obsolete keys.

For an authorized dev upload, run `bun --env-file=scripts/ingest/.env scripts/ingest/src/banners.ts upload dist/4.0.8-4/game-data.json previous.json`. Use the last uploaded schedule for that environment, or a file containing `[]` for an empty table. Production also requires `--prod --confirm-production=banners` and PROD-prefixed settings. Keep the uploaded file for the next comparison. A changed start leaves the old key in Convex. Review printed keys with the owner for manual removal after a successful upload.
