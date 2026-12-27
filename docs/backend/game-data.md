# Game data and references

[Project guide](../README.md) · PDF pages 1 to 5, 8 to 12, and 20

The links below are research leads from the Gemini thread. Verify availability, provenance, reuse terms, and patch coverage before integration. Game parameters, community opinions, and account observations have different sources. Keep them distinguishable.

## Ingestion schedule

The proposed pipeline runs Bun and TypeScript in `scripts/ingest/` via GitHub Actions. Validate normalized records with [Effect `Schema`](../architecture.md#effect) against [shared types](../core/account.md). Use Cheerio only for permitted HTML extraction. Keep privileged writes in the ingestion environment, through the [ingestion route](#ingestion-route).

| When | Candidate source | Extract |
| --- | --- | --- |
| Patch release | [Arikatsu/WutheringWaves_Data](https://github.com/Arikatsu/WutheringWaves_Data) on the matching branch | BinData and Textmaps, Resonator scaling, weapon passives, Echo skills, Sonata effects, items, and legal roll tiers |
| Daily and at cycle resets | [Encore v2 API](https://api-v2.encore.moe/_docs/scalar) | Localized entities and current Tower of Adversity, Whimpering Wastes, and Doubled Pawns Matrix stages, buffs, enemy HP, and resistances |
| Patch release | [alt3ri/WW_Asset_Webp](https://github.com/alt3ri/WW_Asset_Webp), with [Wuthering Tools assets](https://github.com/ryanbenson/wuthering-waves-assets) as a fallback | Echo, Resonator, weapon, and Sonata icons for display and recognition |
| Weekly and after banner changes | [Character build database](https://github.com/TheInternetUse7/wuwa-character-build-db), [Prydwen](https://www.prydwen.gg/wuthering-waves/), [Tethys](https://tethys.gg/) | Recommended sets, stat priorities, ER targets, weapon comparisons, rotations, synergies, and tier ratings |

Prefer available structured data before writing a scraper. [FahriAdison/wuwa_api](https://github.com/FahriAdison/wuwa_api) is an alternate schema reference. The thread questions the freshness of `Dimbreath/WutheringData`. Verify patch tags for any source. Encore has no dates for Doubled Pawns Matrix and no enemy level for Whimpering Wastes. Enter the dates by hand and leave an unknown level out. If no guide source gives permission, ship the planner without guides. Encore's other modes, such as Fantasies of the Thousand Gateways, are outside the three proposed cycle records.

## Convex tables

`convex/schema.ts` defines the tables. `convex/gameData.ts` supplies queries. GitHub Actions owns every ingestion schedule, so `convex/crons.ts` from the earlier outline is not needed.

| Table | Proposed fields | Lookup |
| --- | --- | --- |
| `gameVersions` | `version`, `releasedAt`, `manifestUrl`, `manifestHash`, `gameDataUrl`, `gameDataHash`, `isActive`. `version` is unique per publication, such as `4.0.8-1`, because upstream data changes within a patch and rollback needs the earlier one. The manifest fields are optional until the Phase 2 scanner manifest exists. | `by_active(isActive)`, `by_version(version)` |
| `gameEntities` | `version`, `kind`, `gameId`, `slug`, `payloadJson` for normalized stats, effects, and asset keys | `by_version_kind_game_id(version, kind, gameId)`, `by_slug(version, slug)` |
| `metaGuides` | `resonatorSlug`, `source`, `patchVersion`, `scrapedAt`, `recommendedSets`, `erThreshold`, `substatPriority`, `topWeapons` with slug and relative percent, `synergies`, `tierRatings`, `summaryNotes` | `by_resonator_source(resonatorSlug, source)`. One row per pair, replaced on refresh. Check `patchVersion` before use. |
| `banners` | `cardPoolType`, `featuredIds`, `startsAt`, `startsBasis`, `endsAt`, `endsBasis`, `patchVersion`, `sourceUrl` | `by_pool_start(cardPoolType, startsAt)` |
| `endgameCycles` | `mode`, `cycleId`, `startsAt`, `startsBasis`, `endsAt`, `endsBasis`, `buffsJson`, `stagesJson` | `by_mode_active(mode, endsAt)`, `by_mode_cycle(mode, cycleId)`. Check both time bounds. `stagesJson` gives each stage `enemyLevel`, `resistances`, and optional `enemyBaseDef`. With several enemies, these belong to the one with the most HP. Keep the others for display. |

`kind` is `resonator`, `weapon`, `echo`, `sonata`, or `item` for materials. `mode` is `tower_of_adversity`, `whimpering_wastes`, or `doubled_pawns_matrix`. Guide sources are `build_db`, `prydwen`, and `tethys`. `build_db` is [generated from Prydwen](https://github.com/TheInternetUse7/wuwa-character-build-db), so agreement between those two is not independent evidence. Preserve attribution and separate endgame, Whimpering Wastes, and value ratings. Aim for fewer than 400 tokens per character guide, estimated as characters divided by four.

All times are stored in milliseconds. For a `server` basis, read the server's wall time as if it were UTC. A corrected `startsAt` creates a second banner row, so the owner deletes the wrong one in the Convex dashboard.

### Ingestion route

`POST /api/ingest/batch` on `CONVEX_SITE_URL` uses `Authorization: Bearer <INGEST_API_SECRET>`. The body is `{ table, rows }` for one table above. Rows are validated and upserted by that table's unique key: `version`, `(version, kind, gameId)`, `(resonatorSlug, source)`, `(mode, cycleId)`, or `(cardPoolType, startsAt)`. An invalid row rejects the batch. A batch holds at most 500 rows and 4 MiB. Send the `gameVersions` row last.

New `gameVersions` rows are inactive. `POST /api/ingest/activate` with `{ version }` runs last, after every asset and row is uploaded. It makes that version the only active one in one mutation.

## Game-data bundle

Each patch publishes one versioned JSON bundle to R2 beside the scanner manifest. Desktop and web calculations both load this file, so they share the same inputs, and the desktop can calculate offline without an account.

| Section | Contents |
| --- | --- |
| Entities | The five entity kinds, with combat effects typed in `wuwa-schema`. A conditional weapon, Sonata, or main-slot effect has a default state and stack count, which a scenario may override. Results list these assumptions. |
| Echo tables | Main-stat curves, substat tiers and weights, level and tuning costs |
| Upgrade costs | Material IDs and quantities per Resonator, Forte, and weapon step, synthesis recipes, and the value of each EXP item |
| Combat constants | Status and Tune Break tables by level, and the enemies used in scenarios and fixtures |
| Yields | Per activity: ID, Waveplates per run, and expected quantity of each material per run, with source, sample patch or inclusive range, claim count and SOL3 Phase. Show the sample patch and highest sourced phase alongside estimates. Leave out unsourced yields. Mark materials obtainable without Waveplates as `free`. |
| Convene | Pool types, pity caps, guarantee rules, standard 5-star IDs, and server IDs with region and UTC offset |
| Scenarios | Written by hand: ID, team or Resonator, enemy level, resistances, and optional `enemyBaseDef`, ordered hits with multiplier reference and count, active buffs, duration in seconds. A main Echo hit names its Echo, because the count differs per Echo. Without `enemyBaseDef`, calculate with 800 and say so. |
| Resonator defaults | Default scenario, ER floor, Crit Rate floor, and score of `own_dps` or stat weights, per supported Resonator. Optionally a required Sonata. |

The bundle records the game patch and the WOS schema version it needs. `gameVersions.gameDataHash` holds the SHA-256 of the file, so the hash is not inside it. `gameEntities` is the browsable copy for web pages.

**Historical Forgery estimates.** The [Data Gathering sample](../../scripts/ingest/content/yields.json) covers 550 Sword claims at domain level 90, Phase 7, patches 2.1–2.5. We assume the other four original families have the same rates because their packages match by rarity. Patch 4.0 Phase 8 has no observations. With zero inventory and all compatible weapons, SOLV-20 can price 156 of 2,481 Augusta steps, 140 of 2,386 Mortefi steps and 170 of 2,861 Verina steps in resource 4.0.8. Each includes 30 of 150 character steps. EXP, boss drops, weekly drops and later Forgery families still lack qualifying samples.

Shell Credits currently come only from Forgery. SOLV-20 breaks equal-cost ties by activity ID, so it prices credits at the Sword exchange even when another domain also pays them. For example, Augusta’s Forte Circuit level 6 costs four Sword runs for 16,000 credits plus two Broadblade runs for three purple materials at 934/550 per run. That gives 240 Waveplates. Four Broadblade runs would cover both requirements at the same mean rates for 160 Waveplates. Treat these estimates as potentially high.

The bundle keeps exact values. The game cuts displayed percentages to one decimal instead of rounding them: Thunderflare Dominion's 12.15% Crit Rate shows as 12.1%, checked on 2026-12-26 and equal to all labelled Echo stills. Do the same when showing a value, and calculate with the exact one.

**Confirmed · Base stats.** Cut the base ATK of the Resonator and of the weapon to whole numbers, each on its own, before adding bonuses. Treat base HP and DEF the same way. Three level 80 builds from the game (2026-12-26) fit this rule, and exact bases fit none of them: Augusta shows 2171 ATK (exact 2,172.8), Mortefi 1324 (exact 1,325.3), and Verina 1290 (exact 1,291.1). The screens do not show whether the game also cuts each bonus. That would change ATK by about one point.

The R2 bucket must allow `GET` from the web origin, for this file, the icons, and browser OCR models. Download to a staging location, check the hash and schema version, then switch in one step. Keep the previous bundle for rollback. Test an interrupted download and an invalid bundle.

## Scanner manifest

Publish permitted WebP assets, `scanner-manifest.json`, and quantized PP-OCR ONNX weights to the proposed R2 store behind a CDN. The desktop downloads models on first use and caches them for offline recognition.

The manifest holds the game version (the bundle's `patch`, such as `4.0`), an optional template bundle URL with its SHA-256, icon hashes, `hashAlgorithm` with its version, legal roll data, and `models[]` with name, version, URL, and SHA-256. Its type lives in `wuwa-schema`. The scanner reads entity names from the game-data bundle. A Rust binary in `wuwa-vision` creates the hashes and ingestion calls it, so the scanner and the manifest use the same code. The [manifest endpoint](sync.md#http-contract) returns its location. Validate the manifest hash, entity references, and template compatibility before activating a patch. Replaying a release should leave one active version. A missing asset or invalid record should leave the last working patch usable.

## Verification references

| Task | Reference from the thread |
| --- | --- |
| Combat and rotations | [Wuthering Tools](https://github.com/ryanbenson/wuthering-waves-optimizer) under `packages/formulas/` and `tests/fixtures/frames/abilities/`. Read the [frame timing ADR](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/master/docs/adr/0047-frame-data-rotation-timing.md) for swaps, cancels, and motion values. |
| Imports and recognition | [Scanner notes](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/master/docs/scanner.md), `packages/scanner-core/`, `scanner-data.json`, and `packages/build-card-scanner/` for icon metadata, formats, and Abby layouts |
| Watch Mode and grading | [WaveScan](https://www.wavescan.app/) for matching and attribution. [Tacet Lab](https://github.com/DJ12421/Tacet-Lab) for benchmark grades and ER targets. |
| Convene history | [WuWa local tracker](https://github.com/dyar7474/WuWa_local_tracker), [pull tracker local](https://github.com/Ikram001/wuwa-pull-tracker-local), and [shenghen analysis](https://github.com/hyjing/shenghen-wuwa-analysis) |
| Product comparisons | [Wuthering Tools scanners](https://www.wutheringtools.com/scanners), [The Wuwa Calculator](https://thewuwacalculator.com/optimizer), [Slyraf](https://slyraf.com/en/wuthering-waves), and [WuWaTracker](https://wuwatracker.com/) |

Treat WaveScan and Tacet Lab as behavioral references and copy no code from them. Wuthering Tools may be [reused](#reusing-gpl-code). GitHub shows no licence for `Arikatsu/WutheringWaves_Data`, `alt3ri/WW_Asset_Webp`, `ryanbenson/wuthering-waves-assets`, or `FahriAdison/wuwa_api`. The owner's permission below covers them. Credit guide and cycle sources where displayed. Keep raw datamine links out of player-facing copy.

**Confirmed · Permissions.** The owner has all permissions the project needs to publish game data, text, and artwork from these sources, stated on December 26, 2026. Credit every source.

**Confirmed · WuwaLAB.** The same permission covers [WuwaLAB](https://wuwalab.com) data. Use its frame data for scenario timing and credit WuwaLAB in the app. Wuthering Tools already carries it for all three Phase 1 Resonators in `src/characters/*/frames.ts`. Its [API answers only its own site](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/master/.claude/skills/import-frames/SKILL.md), so take the pinned files and do not work around that.

### Reusing GPL code

wuwakit is GPL-3.0. That allows reuse of code and fixtures from [Wuthering Tools](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/master/LICENSE), which is GPL-3.0 too.

- Keep the original copyright and licence notices. At the top of a copied or ported file, name the source file, its commit, and the date and nature of the change.
- Offer the matching source to everyone who gets the desktop app or loads the web app, because the browser receives the WASM and JavaScript. Do this before the first public release. The repository may stay private until then.
- The GPL covers code. Game data and artwork rest on the [owner's permissions](#verification-references).

**Open · Banners.** The opening Shorekeeper and Augusta discussion contains predictions. The thread supplies no authoritative banner feed. Never turn its dates, patch numbers, or pity assumptions into live planner data.

**Confirmed.** Maintain confirmed banners by hand per patch in the `banners` table, including past ones needed to judge old pulls. A basis is `server` or `utc`. Mid-version banners [switch at 10:00 server time](https://wutheringwaves.kurogames.com/en/main/news/detail/5830), so compare those with the pull's raw server time. Banners that open after maintenance start at one moment worldwide, so store those in UTC. When no row covers today, banner advice says that no confirmed schedule is loaded.
