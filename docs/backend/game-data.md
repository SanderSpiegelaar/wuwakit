# Game data and references

[Project guide](../README.md) · PDF pages 1 to 5, 8 to 12, and 20

The links below are research leads from the Gemini thread. Verify availability, provenance, reuse terms, and patch coverage before integration. Game parameters, community opinions, and account observations have different sources. Keep them distinguishable.

## Ingestion schedule

The proposed pipeline runs Bun and TypeScript in `scripts/ingest/` via GitHub Actions. Validate normalized records with Zod against [shared types](../core/account.md). Use Cheerio only for permitted HTML extraction. Keep privileged writes in the ingestion environment, through the [ingestion route](#ingestion-route).

| When | Candidate source | Extract |
| --- | --- | --- |
| Patch release | [Arikatsu/WutheringWaves_Data](https://github.com/Arikatsu/WutheringWaves_Data) on the matching branch | BinData and Textmaps, Resonator scaling, weapon passives, Echo skills, Sonata effects, items, and legal roll tiers |
| Daily and at cycle resets | [Encore v2 API](https://api-v2.encore.moe/_docs/scalar) | Localized entities and current Tower of Adversity, Whimpering Wastes, and Doubled Pawns Matrix stages, buffs, enemy HP, and resistances |
| Patch release | [alt3ri/WW_Asset_Webp](https://github.com/alt3ri/WW_Asset_Webp), with [Wuthering Tools assets](https://github.com/ryanbenson/wuthering-waves-assets) as a fallback | Echo, Resonator, weapon, and Sonata icons for display and recognition |
| Weekly and after banner changes | [Character build database](https://github.com/TheInternetUse7/wuwa-character-build-db), [Prydwen](https://www.prydwen.gg/wuthering-waves/), [Tethys](https://tethys.gg/) | Recommended sets, stat priorities, ER targets, weapon comparisons, rotations, synergies, and tier ratings |

Prefer available structured data before writing a scraper. [FahriAdison/wuwa_api](https://github.com/FahriAdison/wuwa_api) is an alternate schema reference. The thread questions the freshness of `Dimbreath/WutheringData`. Verify patch tags for any source. Encore's other modes, such as Fantasies of the Thousand Gateways, are outside the three proposed cycle records.

## Convex tables

`convex/schema.ts` defines the tables. `convex/gameData.ts` supplies queries. GitHub Actions owns every ingestion schedule, so `convex/crons.ts` from the earlier outline is not needed.

| Table | Proposed fields | Lookup |
| --- | --- | --- |
| `gameVersions` | `version`, `releasedAt`, `manifestUrl`, `manifestHash`, `gameDataUrl`, `gameDataHash`, `isActive`. The manifest fields are optional until the Phase 2 scanner manifest exists. | `by_active(isActive)`, `by_version(version)` |
| `gameEntities` | `version`, `kind`, `gameId`, `slug`, `payloadJson` for normalized stats, effects, and asset keys | `by_version_kind_game_id(version, kind, gameId)`, `by_slug(version, slug)` |
| `metaGuides` | `resonatorSlug`, `source`, `patchVersion`, `scrapedAt`, `recommendedSets`, `erThreshold`, `substatPriority`, `topWeapons` with slug and relative percent, `synergies`, `tierRatings`, `summaryNotes` | `by_resonator_source(resonatorSlug, source)`. One row per pair, replaced on refresh. Check `patchVersion` before use. |
| `banners` | `cardPoolType`, `featuredIds`, `startsAt`, `startsBasis`, `endsAt`, `endsBasis`, `patchVersion`, `sourceUrl` | `by_pool_start(cardPoolType, startsAt)` |
| `endgameCycles` | `mode`, `cycleId`, `startsAt`, `endsAt`, `buffsJson`, `stagesJson` | `by_mode_active(mode, endsAt)`, `by_mode_cycle(mode, cycleId)`. Check both time bounds. `stagesJson` gives each stage `enemyLevel` and `resistances`. |

`kind` is `resonator`, `weapon`, `echo`, `sonata`, or `item` for materials. `mode` is `tower_of_adversity`, `whimpering_wastes`, or `doubled_pawns_matrix`. Guide sources are `build_db`, `prydwen`, and `tethys`. `build_db` is [generated from Prydwen](https://github.com/TheInternetUse7/wuwa-character-build-db), so agreement between those two is not independent evidence. Preserve attribution and separate endgame, Whimpering Wastes, and value ratings. Aim for fewer than 400 tokens per character guide.

### Ingestion route

`POST /api/ingest/batch` on `CONVEX_SITE_URL` uses `Authorization: Bearer <INGEST_API_SECRET>`. The body is `{ table, rows }` for one table above. Rows are validated and upserted by that table's unique key: `version`, `(version, kind, gameId)`, `(resonatorSlug, source)`, `(mode, cycleId)`, or `(cardPoolType, startsAt)`. An invalid row rejects the batch.

New `gameVersions` rows are inactive. `POST /api/ingest/activate` with `{ version }` runs last, after every asset and row is uploaded. It makes that version the only active one in one mutation.

## Game-data bundle

Each patch publishes one versioned JSON bundle to R2 beside the scanner manifest. Desktop and web calculations both load this file, so they share the same inputs, and the desktop can calculate offline without an account.

| Section | Contents |
| --- | --- |
| Entities | The five entity kinds |
| Echo tables | Main-stat curves, substat tiers and weights, level and tuning costs |
| Upgrade costs | Material IDs and quantities per Resonator, Forte, and weapon step |
| Yields | Per activity: ID, Waveplates per run, and expected quantity of each material per run, with source. Leave out unsourced yields. Mark materials obtainable without Waveplates as `free`. |
| Convene pools | Pool types, pity caps, guarantee rules, standard 5-star IDs |
| Scenarios | Written by hand: ID, team or Resonator, enemy level and resistances, ordered hits with multiplier reference and count, active buffs, duration in seconds |
| Resonator defaults | Default scenario, ER floor, Crit Rate floor, and score of `own_dps` or stat weights, per supported Resonator |

The bundle records the game patch and the WOS schema version it needs. `gameVersions.gameDataHash` holds the SHA-256 of the file, so the hash is not inside it. `gameEntities` is the browsable copy for web pages.

The R2 bucket must allow `GET` from the web origin, for this file and for browser OCR models. Download to a staging location, check the hash and schema version, then switch in one step. Keep the previous bundle for rollback. Test an interrupted download and an invalid bundle.

## Scanner manifest

Publish permitted WebP assets, `scanner-manifest.json`, and quantized PP-OCR ONNX weights to the proposed R2 store behind a CDN. The desktop downloads models on first use and caches them for offline recognition.

The manifest holds the game version, template bundle URL, icon hashes, `hashAlgorithm` with its version, legal roll data, and `models[]` with name, version, URL, and SHA-256. A Rust binary in `wuwa-vision` creates the hashes and ingestion calls it, so the scanner and the manifest use the same code. The [manifest endpoint](sync.md#http-contract) returns its location. Validate the manifest hash, entity references, and template compatibility before activating a patch. Replaying a release should leave one active version. A missing asset or invalid record should leave the last working patch usable.

## Verification references

| Task | Reference from the thread |
| --- | --- |
| Combat and rotations | [Wuthering Tools](https://github.com/ryanbenson/wuthering-waves-optimizer) under `packages/formulas/` and `tests/fixtures/frames/abilities/`. Read the [frame timing ADR](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/master/docs/adr/0047-frame-data-rotation-timing.md) for swaps, cancels, and motion values. |
| Imports and recognition | [Scanner notes](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/master/docs/scanner.md), `packages/scanner-core/`, `scanner-data.json`, and `packages/build-card-scanner/` for icon metadata, formats, and Abby layouts |
| Watch Mode and grading | [WaveScan](https://www.wavescan.app/) for matching and attribution. [Tacet Lab](https://github.com/DJ12421/Tacet-Lab) for benchmark grades and ER targets. |
| Convene history | [WuWa local tracker](https://github.com/dyar7474/WuWa_local_tracker), [pull tracker local](https://github.com/Ikram001/wuwa-pull-tracker-local), and [shenghen analysis](https://github.com/hyjing/shenghen-wuwa-analysis) |
| Product comparisons | [Wuthering Tools scanners](https://www.wutheringtools.com/scanners), [The Wuwa Calculator](https://thewuwacalculator.com/optimizer), [Slyraf](https://slyraf.com/en/wuthering-waves), and [WuWaTracker](https://wuwatracker.com/) |

Treat WaveScan and Tacet Lab as behavioral references and copy no code from them. Wuthering Tools may be [reused](#reusing-gpl-code). GitHub shows no licence for `Arikatsu/WutheringWaves_Data`, `alt3ri/WW_Asset_Webp`, `ryanbenson/wuthering-waves-assets`, or `FahriAdison/wuwa_api`, so permission to redistribute their content is unconfirmed. Obtain permission and agree on credit before importing WuwaLAB Sims frame snapshots. Credit guide and cycle sources where displayed. Keep raw datamine links out of player-facing copy.

### Reusing GPL code

wuwakit is GPL-3.0. That allows reuse of code and fixtures from [Wuthering Tools](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/master/LICENSE), which is GPL-3.0 too.

- Keep the original copyright and licence notices. At the top of a copied or ported file, name the source file, its commit, and the date and nature of the change.
- Offer the matching source to everyone who gets the desktop app or loads the web app, because the browser receives the WASM and JavaScript. Do this before the first public release. The repository may stay private until then.
- This covers code, not game data or artwork.

**Open · Banners.** The opening Shorekeeper and Augusta discussion contains predictions. The thread supplies no authoritative banner feed. Never turn its dates, patch numbers, or pity assumptions into live planner data.

**Confirmed.** Maintain confirmed banners by hand per patch in the `banners` table, including past ones needed to judge old pulls. A basis is `server` or `utc`. Mid-version banners [switch at 10:00 server time](https://wutheringwaves.kurogames.com/en/main/news/detail/5830), so compare those with the pull's raw server time. Banners that open after maintenance start at one moment worldwide, so store those in UTC. When no row covers today, banner advice says that no confirmed schedule is loaded.
