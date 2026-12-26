# Patch-Day Data Ingestion (`scripts/ingest/`)

## Pipeline Rules

- Run with **Bun** (`bun run ...`) and validate every ingested entity with **Zod** schemas matching `packages/shared-types` before uploading to Convex or R2.
- All ingestion writes must be idempotent and keyed by `(version, kind, gameId)` or `(resonatorSlug, source)` so re-running after a partial failure never creates duplicates.
- **Sources:**
  - Core multipliers & roll tables: `Arikatsu/WutheringWaves_Data` (active patch branch).
  - Live endgame cycles (ToA, Whimpering Wastes, Doubled Pawns Matrix): `api-v2.encore.moe`.
  - Icons & perceptual hash manifest: `alt3ri/WW_Asset_Webp` -> upload to R2 bucket `wuwakit-assets` (`cdn.wuwakit.com`) and emit `scanner-manifest.json`.
  - Meta guides: `TheInternetUse7/wuwa-character-build-db` + `prydwen.gg/wuthering-waves`. Strip all HTML boilerplate and cap each `metaGuides` record under 400 tokens for AI context efficiency.

## Etiquette & Safety

- Never expose raw datamine repo URLs in public-facing strings or UI metadata.
- Do not scrape or ingest WuwaLAB frame data without explicit permission/credit configured.
- Target the dev Convex deployment (`CONVEX_SITE_URL`) by default; require an explicit `--prod` flag for production pushes.

## Verification

- Dry-run locally with `bun run ingest:dry-run` and assert zero Zod validation errors and token-budget compliance (<400 tokens per character guide) before pushing to Convex.
