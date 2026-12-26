# Game data and references

[Project guide](../README.md) · PDF pages 1 to 5, 8 to 12, and 20

The links below are research leads from the Gemini thread. Verify availability, provenance, reuse terms, and patch coverage before integration. Game parameters, community opinions, and account observations have different sources. Keep them distinguishable.

## Ingestion schedule

The proposed pipeline runs Bun and TypeScript in `scripts/ingest/` via GitHub Actions. Validate normalized records with Zod against [shared types](../core/account.md). Use Cheerio only for permitted HTML extraction. Keep privileged writes in the ingestion environment.

| When | Candidate source | Extract |
| --- | --- | --- |
| Patch release | [Arikatsu/WutheringWaves_Data](https://github.com/Arikatsu/WutheringWaves_Data) on the matching branch | BinData and Textmaps, Resonator scaling, weapon passives, Echo skills, Sonata effects, items, and legal roll tiers |
| Daily and at cycle resets | [Encore v2 API](https://api-v2.encore.moe/_docs/scalar) | Localized entities and current Tower of Adversity, Whimpering Wastes, and Doubled Pawns Matrix stages, buffs, enemy HP, and resistances |
| Patch release | [alt3ri/WW_Asset_Webp](https://github.com/alt3ri/WW_Asset_Webp), with [Wuthering Tools assets](https://github.com/ryanbenson/wuthering-waves-assets) as a fallback | Echo, Resonator, weapon, and Sonata icons for display and recognition |
| Weekly and after banner changes | [Character build database](https://github.com/TheInternetUse7/wuwa-character-build-db), [Prydwen](https://www.prydwen.gg/wuthering-waves/), [Tethys](https://tethys.gg/) | Recommended sets, stat priorities, ER targets, weapon comparisons, rotations, synergies, and tier ratings |

Prefer available structured data before writing a scraper. [FahriAdison/wuwa_api](https://github.com/FahriAdison/wuwa_api) is an alternate schema reference. The thread questions the freshness of `Dimbreath/WutheringData`. Verify patch tags for any source. Encore's other modes, such as Fantasies of the Thousand Gateways, are outside the three proposed cycle records.

## Convex tables

`convex/schema.ts` defines the tables. `convex/gameData.ts` supplies queries. The earlier outline also suggests `convex/crons.ts`. If Actions owns a schedule, avoid duplicating it in Convex.

| Table | Proposed fields | Lookup |
| --- | --- | --- |
| `gameVersions` | `version`, `releasedAt`, `manifestHash`, `isActive` | `by_active(isActive)` |
| `gameEntities` | `version`, `kind`, `gameId`, `slug`, `payloadJson` for normalized stats, effects, and asset keys | `by_version_kind(version, kind)`, `by_slug(version, slug)` |
| `metaGuides` | `resonatorSlug`, `source`, `patchVersion`, `scrapedAt`, `recommendedSets`, `erThreshold`, `substatPriority`, `topWeapons` with slug and relative percent, `synergies`, `tierRatings`, `summaryNotes` | `by_resonator(resonatorSlug)`. Filter by source and patch. |
| `endgameCycles` | `mode`, `cycleId`, `startsAt`, `endsAt`, `buffsJson`, `stagesJson` | `by_mode_active(mode, endsAt)`. Check both time bounds. |

The entity draft covers `resonator`, `weapon`, `echo`, and `sonata`. Material and cost tables still need a representation. Guide sources are `build_db`, `prydwen`, and `tethys`. Preserve attribution and separate endgame, Whimpering Wastes, and value ratings. Aim for fewer than 400 tokens per character guide.

## Scanner manifest

Publish permitted WebP assets, `scanner-manifest.json`, and quantized PP-OCR ONNX weights to the proposed R2 store behind a CDN. The desktop downloads models on first use and caches them for offline recognition.

The [manifest endpoint](sync.md#http-contract) supplies game version, template bundle URL, icon hashes, and legal roll data. Validate the manifest hash, entity references, and template compatibility before activating a patch. Replaying a release should leave one active version. A missing asset or invalid record should leave the last working patch usable.

## Verification references

| Task | Reference from the thread |
| --- | --- |
| Combat and rotations | [Wuthering Tools](https://github.com/ryanbenson/wuthering-waves-optimizer) under `packages/formulas/` and `tests/fixtures/frames/abilities/`. Read the [frame timing ADR](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/master/docs/adr/0047-frame-data-rotation-timing.md) for swaps, cancels, and motion values. |
| Imports and recognition | [Scanner notes](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/master/docs/scanner.md), `packages/scanner-core/`, `scanner-data.json`, and `packages/build-card-scanner/` for icon metadata, formats, and Abby layouts |
| Watch Mode and grading | [WaveScan](https://www.wavescan.app/) for matching and attribution. [Tacet Lab](https://github.com/DJ12421/Tacet-Lab) for benchmark grades and ER targets. |
| Convene history | [WuWa local tracker](https://github.com/dyar7474/WuWa_local_tracker), [pull tracker local](https://github.com/Ikram001/wuwa-pull-tracker-local), and [shenghen analysis](https://github.com/hyjing/shenghen-wuwa-analysis) |
| Product comparisons | [Wuthering Tools scanners](https://www.wutheringtools.com/scanners), [The Wuwa Calculator](https://thewuwacalculator.com/optimizer), [Slyraf](https://slyraf.com/en/wuthering-waves), and [WuWaTracker](https://wuwatracker.com/) |

Treat WaveScan and Tacet Lab as behavioral references. The thread labels both GPL-3.0. Check licenses before reusing any code, fixtures, images, or models. Obtain permission and agree on credit before importing WuwaLAB Sims frame snapshots. Credit guide and cycle sources where displayed. Keep raw datamine links out of player-facing copy.

**Open · Banners.** The opening Shorekeeper and Augusta discussion contains predictions. The thread supplies no authoritative banner feed. Never turn its dates, patch numbers, or pity assumptions into live planner data.
