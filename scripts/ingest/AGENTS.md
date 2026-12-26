# Patch-Day Data Ingestion (`scripts/ingest/`)

## Pipeline Rules

- Run with **Bun** (`bun run ...`) and validate every ingested entity with **Effect `Schema`** definitions matching `packages/shared-types` before uploading to Convex or R2.
- Send idempotent writes through `POST /api/ingest/batch`, one table per batch. Key `gameVersions` by `version`, `gameEntities` by `(version, kind, gameId)`, `metaGuides` by `(resonatorSlug, source)`, `endgameCycles` by `(mode, cycleId)`, and `banners` by `(cardPoolType, startsAt)`.
- Publish the versioned game-data JSON bundle beside the scanner manifest in R2. Call `POST /api/ingest/activate` only after uploading all assets and rows.
- **Sources:**
  - Core multipliers & roll tables: `Arikatsu/WutheringWaves_Data` (active patch branch).
  - Live endgame cycles (ToA, Whimpering Wastes, Doubled Pawns Matrix): `api-v2.encore.moe`.
  - Icons & perceptual hash manifest: `alt3ri/WW_Asset_Webp`. Generate icon hashes with the Rust binary in `crates/wuwa-vision`, upload to R2 bucket `wuwakit-assets` (`cdn.wuwakit.com`) and emit `scanner-manifest.json`.
  - Meta guides: `TheInternetUse7/wuwa-character-build-db` + `prydwen.gg/wuthering-waves` + `tethys.gg`. Strip all HTML boilerplate and cap each `metaGuides` record under 400 tokens for AI context efficiency.

## Etiquette & Safety

- The owner has permission to publish the data and artwork of the sources in `docs/backend/game-data.md`. Publish only from sources with a credit line in `sources.json`, and ask before adding a new one.
- Never expose raw datamine repo URLs in public-facing strings or UI metadata.
- WuwaLAB frame data may be used, with credit in the app. Take it from the pinned Wuthering Tools `frames.ts` files. Do not call WuwaLAB's API, which answers only its own site.
- Target the dev Convex deployment (`CONVEX_SITE_URL`) by default; require an explicit `--prod` flag for production pushes.

## Verification

- Dry-run locally with `bun run ingest:dry-run` and assert zero schema validation errors and token-budget compliance (<400 tokens per character guide) before pushing to Convex.

### Bundle dry run (repository root)

- Run `bun run ingest:dry-run`. Missing pinned files download anonymously. A populated cache works offline. The command checks rows, credits and leaks, then passes the exact JSON to Rust before writing `dist/<version>/game-data.json` and `report.json`. It never uploads.
- Set `version` in `scripts/ingest/patch.json` to the resource version plus publication number, e.g. `4.0.8-1`. Only the first build uses `previousVersion: null`. For later builds set it to the last publication and keep that bundle under `dist/<previousVersion>/`. List approved removals in `removedEntities` as collection and game ID, e.g. `["items:88"]`. Review changes, coverage and owner approval before publication.
- Run `bun run test scripts/ingest/src/bundle.test.ts` without a cache. Run `GAME_DATA_BUNDLE="$PWD/dist/4.0.8-1/game-data.json" cargo test -p wuwakit-schema --example check_bundle` with the current version to test the output and CORE golden files. Without the variable the native test uses the valid golden file.
