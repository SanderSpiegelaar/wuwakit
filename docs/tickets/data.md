# Data tickets

Covers `scripts/ingest`: fetching and normalizing patch data, hand-written content, the [game-data bundle](../backend/game-data.md#game-data-bundle), icons and the scanner manifest on R2, guides, cycles, and banners. The Convex routes belong to [BACK](backend.md), the bundle types to [CORE](core.md), and the effect types to [SOLV](solver.md).

| ID | Title | Phase | Size (S/M/L) | Needs |
| --- | --- | --- | --- | --- |
| DATA-01 | Record every source and its credit line | 1 | S | none |
| DATA-02 | Fetch pinned upstream files | 1 | M | none |
| DATA-03 | Normalize Resonators and their hits | 1 | L | DATA-02, CORE-03 |
| DATA-04 | Normalize weapons and materials | 1 | M | DATA-02, CORE-03 |
| DATA-05 | Normalize Echoes, Sonatas, and Echo tables | 1 | L | DATA-02, CORE-03 |
| DATA-06 | Research: confirm substat tiers and odds | 1 | S | DATA-05 |
| DATA-07 | Extract upgrade costs | 1 | M | DATA-03, DATA-04 |
| DATA-08 | Write the effects of Augusta, Mortefi, and Verina | 1 | M | DATA-03, SOLV-02 |
| DATA-09 | Write weapon, Sonata, and main-slot effects | 1 | L | DATA-04, DATA-05, SOLV-02 |
| DATA-10 | Write the Phase 1 scenarios and defaults | 1 | M | DATA-08, DATA-09 |
| DATA-11 | Add enemy, status, and Tune Break tables | 1 | S | DATA-02, CORE-03 |
| DATA-12 | Build and check the bundle | 1 | M | DATA-06, DATA-07, DATA-10, DATA-11 |
| DATA-13 | Publish and activate a version | 1 | L | DATA-12, BACK-04 |
| DATA-14 | Add Convene pools and server regions | 2 | S | DATA-12, DESK-01 |
| DATA-15 | Publish icons | 2 | M | DATA-01, DATA-13 |
| DATA-16 | Publish the scanner manifest | 2 | M | DATA-15, VIS-05, VIS-10 |
| DATA-17 | Run a patch release from GitHub Actions | 2 | M | DATA-13, PLAT-04 |
| DATA-18 | Research and load Waveplate yields | 3 | M | DATA-12 |
| DATA-19 | Add the second team | 3 | L | DATA-10 |
| DATA-20 | Research: find Tacet Field drop rates | 3 | S | DATA-18 |
| DATA-21 | Ingest endgame cycles | 4 | L | DATA-01, DATA-13, CORE-13, BACK-12 |
| DATA-22 | Ingest character guides | 4 | M | DATA-01, DATA-13, CORE-13, BACK-12 |
| DATA-23 | Maintain confirmed banners | 4 | M | DATA-14, CORE-13, BACK-12 |
| DATA-24 | Schedule the cycle and guide refresh | 4 | S | DATA-17, DATA-21, DATA-22 |

The Phase 1 path is DATA-02, 03, 08, 10, 12, 13. BACK can start before DATA-13: the row samples come from DATA-03 and DATA-04.

## What the sources contain

Checked on December 26, 2026. "Datamine" is `Arikatsu/WutheringWaves_Data`, branch `4.0`, commit `fb2fb23e26` (resource version 4.0.8). Paths below are inside its `BinData/`.

| Bundle input | Best source | State |
| --- | --- | --- |
| Base stats, growth, minor nodes, hit multipliers, chain values | Datamine | Complete for all three Resonators |
| Weapon stats, passive values per rank | Datamine | Complete. 59 Broadblades, Pistols, and Rectifiers of 4 or 5 stars |
| Echoes, Phantom links, Sonatas, main stats, Echo EXP, tuning cost | Datamine | Complete. The EXP totals equal those in the [optimizer guide](../core/optimizer.md#echo-tuning) |
| Upgrade costs, three-to-one synthesis, Waveplates per run | Datamine | Complete |
| Conditions and stacks of an effect | Datamine text plus values | **By hand.** The buff table is engine data, not rules |
| Substat tiers and their odds | Wuthering Tools table | **Not in the datamine**, which has one base value per stat |
| Scenario hits, ER and Crit Rate floors | None | **By hand** |
| Attack timing for scenario duration | WuwaLAB frame data, through Wuthering Tools | Complete for all three Resonators, synced on October 29, 2026 |
| Expected drops per run | Community samples | **Not in the datamine.** Random drops are listed with quantity 0 |
| Tower of Adversity | [Encore API](https://api-v2.encore.moe/openapi.json) | Level, DEF, HP, and resistances per enemy. Dates without a time |
| Whimpering Wastes | Encore API | Enemies and buffs. **No level or resistances** in the season response |
| Doubled Pawns Matrix | Encore API | Level and resistances. **No start or end date**, only an end version |
| Pool numbers, pity, guarantee, banner dates | Official notices | **By hand** |

## DATA-01 · Record every source and its credit line

**Phase** 1 · **Size** S · **Needs** none

**Goal.** Every source has one row that says what we take from it and how we credit it. The owner has the permissions this project needs, [confirmed](../backend/game-data.md#verification-references) on December 26, 2026. Numbers, names, game text, and artwork may all be published.

**Do.**

- Write `docs/data-sources.md`: source, what we use, licence or "owner's permission, December 26, 2026", and the credit line.
- Keep the credit lines in `scripts/ingest/sources.json` too, which DATA-13 and DATA-15 read before publishing. A source without a row is not published.
- Keep the terms of open licences: attribution for MIT, and share-alike for wiki.gg text under CC BY-SA 4.0.
- Permission does not remove technical limits. Prydwen answers scripts with a 403 page, wiki.gg blocks scripts, and WuwaLAB's API answers only its own site. Read those by hand or use files the source provides.

**Done when.**

- Every source in [the guide](../backend/game-data.md#ingestion-schedule) has a row with a credit line. No credit line links to a datamine repository.

## DATA-02 · Fetch pinned upstream files

**Phase** 1 · **Size** M · **Needs** none

**Goal.** One command downloads exactly the files a patch needs and always gives the same result.

**Do.**

- Add `src/upstream.ts` and a `patch.json` with the game patch, resource version, and full commit SHA per source. Never read from a branch name at run time.
- Fetch single files from the raw URL. The repositories are about 3 GB and 17 GB, so do not clone them. The first bundle needs about 33 tables (42 MB) and the English text map (57 MB).
- Cache by commit SHA in `scripts/ingest/.cache/` and add that folder to `.gitignore`. Use `GITHUB_TOKEN` only when it is set.
- Parse each table with an Effect `Schema` for the fields we use. Ignore unknown fields, and fail on a missing or renamed one with table, row ID, and field.
- Resolve text through `Textmaps/en/multi_text/MultiText.json`. The smaller text files use other keys.
- Check the README's game version against `patch.json`.
- Split `ingestConfig` so that a fetch or dry run needs no secrets.

**Done when.**

- `bun run ingest:fetch` works without an `.env` file. A second run makes no request.
- Vitest cases cover a renamed field, a missing text key, a version mismatch, and an interrupted download that leaves no cached file.

## DATA-03 · Normalize Resonators and their hits

**Phase** 1 · **Size** L · **Needs** DATA-02, CORE-03

**Goal.** The bundle holds base stats, minor nodes, and every separate hit of each Resonator, with Augusta (1306), Mortefi (1204), and Verina (1503) reviewed by hand.

**Do.**

- Read `role/roleinfo`, `property/baseproperty`, `property/rolepropertygrowth`, `skill/skill`, `skill/skilllevel`, `skillTree/skilltree`, `resonate_chain/resonantchain`, and `damage/damage`.
- Emit base stats per level and ascension without rounding. The game shows Augusta's 462.5 ATK as 463.
- Emit one hit per damage record: ID, element, scaling stat, damage category, multiplier per Forte level, and flat healing part. The skill page's `110.00%*3` is three hits.
- Keep only reachable Forte levels. The tables hold 20 multipliers, and these skills stop at 10.
- Take the damage category from the record, not from the button. Augusta's Liberation hits have the heavy attack category. In the samples `Type` is 0 basic, 1 heavy, 2 liberation, 3 intro, 4 skill, and 5 Echo. Confirm the codes against Encore's labels, and fail on an unknown one.
- Separate healing from damage by `CalculateType`: 0 is damage and 1 is healing. Verina's heals have `Type` 0, so without this check they would count as basic attack damage. 46 rows have 2, whose meaning is not known yet.
- Order `minorNodes` as [the account guide](../core/account.md) says, with `Coordinate`, `NodeIndex`, and `ParentNodes`.
- Minor nodes use two encodings: `120` means 1.2% for Crit Rate, and `0.018` means 1.8% for ATK. Convert both.
- Keep only rows with `RoleType` 1 that are not `IsTrial`. Two finishing-attack Rovers have `RoleType` 3 and are not trials. Keep both Rover variants with distinct slugs.
- Commit row samples for `gameVersions` and `gameEntities` in `scripts/ingest/samples/`. BACK tests against them.

**Done when.**

- Augusta at level 90 gives 10,300 HP, 462.5 ATK, and 1,112.2 DEF.
- Warrior's Blade gives three hits of 110% at Forte level 1 and 218.7% at level 10.
- For the three Resonators, a test compares the sum of hits with the skill page for each action. Every difference has a written reason.
- An unmapped damage category, `CalculateType`, or scaling stat fails the build.

**Not included.** Conditional effects (DATA-08). Frame timing (DATA-10).

## DATA-04 · Normalize weapons and materials

**Phase** 1 · **Size** M · **Needs** DATA-02, CORE-03

**Goal.** Every weapon and material has an entity with exact stats, names, and asset keys.

**Do.**

- Read `weapon/weaponconf`, `property/weaponpropertygrowth`, `weapon/weaponreson`, and `item/iteminfo`.
- Emit weapon type, rarity, base ATK and secondary stat per level and ascension, and the passive's values per rank.
- Use the item ID as `weapon_id`. Skip entries with `IsShow: false`, and list them in the report.
- Emit only items that an upgrade cost, synthesis recipe, or yield refers to.
- Store asset keys as paths without a host or repository name.

**Done when.**

- Tests cover one 4-star and one 5-star weapon at level 1, on both sides of an ascension, and at 90. The expected values are read in the game and noted with the patch.
- Thunderflare Dominion (21010046) has 12% to 24% ATK for ranks 1 to 5.
- Every item ID used elsewhere has a name.

## DATA-05 · Normalize Echoes, Sonatas, and Echo tables

**Phase** 1 · **Size** L · **Needs** DATA-02, CORE-03

**Goal.** Tuning, validation, and set counting work from patch data.

**Do.**

- Read the `phantom/` tables. Use `MonsterId` of the base Echo as `echo_id`. It is equal for all rarities, and Encore uses it too. `ItemId` differs per rarity.
- Map each of the 45 Phantom variants to its base through `ParentMonsterId`.
- Map `Rarity` 0, 1, 2, and 3 to cost 1, 3, 4, and 4. Emit the allowed Sonatas per Echo.
- 92 rows have `PhantomType` 2. Find out what they are before leaving them out.
- Emit Sonata thresholds from `FetterMap`. Patch 4.0 has 39 Sonatas: most use 2 and 5, five use 3, and one uses 1.
- Emit main stats by cost, rarity, and level from `phantommainpropitem` and `phantomgrowth`, with the [fixed second main stat](../core/account.md#echo-limits). Keep exact values, and state the display rounding.
- Emit EXP per level, slot levels, Tuners, and Shell Credits per rarity from `phantomlevel` and `phantomquality`.

**Done when.**

- A level 25 5-star gives 22% Crit Rate at cost 4, 30% elemental damage at cost 3, and 2,280 flat HP at cost 1. DEF at cost 4 is 41.8%, confirmed in the game on 2026-12-26. The wiki says 41.5%, which is wrong.
- EXP totals to +25 are 142,600 for 5-star and to +20 are 63,280 for 4-star.
- The False Sovereign and its Phantom share one `echo_id`.
- A test compares the tables with the Echo stills that VIS labels, once those exist.

## DATA-06 · Research: confirm substat tiers and odds

**Phase** 1 · **Size** S · **Needs** DATA-05

**Goal.** Tier values and weights are in the bundle, with their source and confidence.

**Question.** Do the published weights match Kuro's Korean disclosure, and do they also hold for 3-star and 4-star Echoes?

**Method.**

- The datamine only has a base value per stat. Start from `subStatsTable` and `subStatRollRates` in Wuthering Tools at commit `3f0ba84`, with the [required notice](../backend/game-data.md#reusing-gpl-code) if code is ported.
- Compare with the [published table](https://wutheringwaves.wiki.gg/wiki/Echo/Stats) in a browser, because the wiki blocks scripts.
- Find Kuro's Korean page. One search during planning did not find it. Look in the Korean client's Tune screen and official site too.
- Search for a source for rarity 3 and 4. Without one, leave their weights out. SOLV then reports "no tuning data".

**Done when.**

- The bundle has 13 stats. Flat ATK and flat DEF have four tiers and the others have eight. Each row sums to one after normalization.
- One next tune on an empty 5-star has at most 96 outcomes, as the guide states.
- `docs/data-sources.md` links the disclosure with a date, or says that it was not found.

**Owner action.** Only if the page needs a Korean client: one screenshot of the odds screen.

**Unblocks.** SOLV's tuning outcomes, and CORE's legal roll check.

## DATA-07 · Extract upgrade costs

**Phase** 1 · **Size** M · **Needs** DATA-03, DATA-04

**Goal.** Each Resonator, Forte, node, and weapon step lists its exact materials.

**Do.**

- Read `role_level/rolebreach`, `role_level/rolelevelconsume`, `skill/skilllevel`, `skillTree/skilltree`, `weapon/weaponbreach`, and `weapon/weaponlevel`.
- Join a Resonator's EXP through its own `LevelConsumeId`. Augusta and Mortefi use 10002. Do not assume one curve.
- Store EXP as a number, with the EXP value and Shell Credit cost of each EXP item.
- Emit the three-to-one recipes from `compose/synthesisformula`, only those where one item type becomes the next tier.
- Mark open-world and shop materials as `free`, by hand, with a reason.

**Done when.**

- Augusta's six ascensions need 46 Blighted Crown of Puppet King and 60 Luminous Calendula.
- One Forte skill from 1 to 10 matches the total shown in the game.
- Every material is `free`, or is listed as waiting for a yield (DATA-18).
- A test finds no cycle in the synthesis chains.

## DATA-08 · Write the effects of Augusta, Mortefi, and Verina

**Phase** 1 · **Size** M · **Needs** DATA-03, SOLV-02

**Goal.** Inherent Skills, Outros, Forte states, and all six chain nodes of the three kits are data that the solver can apply.

**Do.**

- Add `scripts/ingest/content/kits/<slug>.json`. Refer to a datamine value by table, row, and index where one exists. Then a balance change arrives without an edit.
- Give each effect its source, condition, target, stack limit, and default state, as SOLV's types require.
- Start from the English game text. Use the Wuthering Tools kit files to find missing entries, not as the authority for values.
- Set `unsupported` with a reason for a mechanic that the types cannot express. Never approximate it silently.
- Augusta S6's Thunder Rage is probably damage row 1306900003 (100%, Heavy). No skill lists it, so DATA-03 does not emit it. Confirm it and add it here.
- Augusta S3's 25% stronger rows are already among her hits: 1306210101 has 27% and 1306210201 has 33.75%. Apply the effect to the base rows only, or it counts twice.
- 118 hits of other kits gain rate per stack of a resource. DATA-03 reports them as `resourceScaling`. The three Phase 1 kits have none.
- Suoming's Thunder Crest is a Coordinated Attack in the skill text (1006203), but its damage rows have no such mark. DATA-03 follows the rows. Check it in the game before that kit is added.
- The bundle carries our own short label per effect. Full game text may be added when a view needs it.

**Done when.**

- A checklist test fails when a chain node or Inherent Skill of these three has neither an effect nor an `unsupported` entry.
- The values include Augusta's 15% Crown of Wills, Mortefi's 38% Heavy Attack Outro, and Verina's 15% team Outro.
- A changed or missing referenced value fails the build and names the effect.
- The effect types from SOLV-02 accept every entry.

## DATA-09 · Write weapon, Sonata, and main-slot effects

**Phase** 1 · **Size** L · **Needs** DATA-04, DATA-05, SOLV-02

**Goal.** Every item the Phase 1 team can reasonably wear has its effects in the bundle. Any other item says that its effect is not supported.

**Do.**

- Generate the unconditional Sonata bonuses from `AddProp`. Write the conditional ones by hand, in the DATA-08 format.
- Work in this order, so that the ticket can be split after step 2:
  1. The weapons, Sonatas, and main-slot Echoes that the owner's three builds use.
  2. Signature and commonly recommended items: at least Void Thunder, Crown of Valor, Moonlit Clouds, Empyrean Anthem, Rejuvenating Glow, and Halo of Starry Radiance.
  3. The rest of the 59 weapons of 4 or 5 stars that the three can equip.
- Mark all other conditional effects `unsupported`. The item keeps its plain stats, so the search can still use it and disclose the gap.
- Do not trust one text alone. Havoc Eclipse says 7.5% and four stacks, while its values say 6% and five. The game shows 7.5% and four stacks (owner check, 2026-12-26). Check such a case in the game.
- Main-slot bonuses are equal at every rarity in patch 4.0. Only the hit damage changes with rarity. The False Sovereign gives 12% Electro and 12% Heavy Attack damage.

**Done when.**

- `bun run ingest:coverage` lists supported and unsupported effects per type. The first two steps are complete.
- A test finds every Sonata whose text and values differ, and each one has a recorded decision.
- Rank 1 and rank 5 of one weapon per type match the game text.

**The owner's builds**, given on 2026-12-26:

| Resonator | Weapon | Sonatas | Main slot |
| --- | --- | --- | --- |
| Augusta | Thunderflare Dominion (21010046), rank 1 | 3 Crown of Valor, 2 Void Thunder | The False Sovereign (6000121) |
| Mortefi | Relativistic Jet (21030084), rank 2 | Empyrean Anthem | Hecate (6000085) |
| Verina | Variation (21050024), rank 5 | Rejuvenating Glow | Fallacy of No Return (6000060) |

## DATA-10 · Write the Phase 1 scenarios and defaults

**Phase** 1 · **Size** M · **Needs** DATA-08, DATA-09

**Goal.** Augusta, Mortefi, and Verina each have a default scenario, floors, and score.

**Do.**

- Add `content/scenarios/*.json` and `content/defaults.json` with the fields of the [bundle table](../backend/game-data.md#game-data-bundle).
- Refer to hits by their DATA-03 ID, with a count and the active effects and stacks per hit.
- Burning Rhapsody's Marcato and Verina's mark damage are `extra_hits` effects. Attach them to the hits that trigger them, and do not list the same damage as a separate hit.
- List Augusta's base rows, never the 25% stronger rows (`1306…2xx`) that belong to S3. A test refuses them.
- Calculate the duration from [WuwaLAB frame data](../backend/game-data.md#verification-references) at 60 frames per second. Take it from the `frames.ts` files at commit `3f0ba84`, which cover all three Resonators. Decide how cancels, swaps, and time stops count, and write the sum beside each scenario.
- Use Augusta's and Mortefi's own DPS as their score. Verina gets stat weights in displayed units, and optionally a required team Sonata.
- Record one line of reasoning and a date for each floor and weight. The build database gives ranges for comparison only.
- Give VIS the list of single hits before the damage recording starts.

**Done when.**

- A hand calculation of total multiplier per damage category equals the scenario's sum.
- Every hit, effect, and Resonator reference exists. The duration is positive.
- Each hit category in a scenario appears on the recording list.
- The owner has approved the rotation, floors, and weights.

**Owner action.** Approve the rotation, floors, and weights. One recorded rotation is a useful check on the calculated duration, but not required.

## DATA-11 · Add enemy, status, and Tune Break tables

**Phase** 1 · **Size** S · **Needs** DATA-02, CORE-03

**Goal.** The solver has level constants for status damage, and a named enemy for the damage fixture.

**Do.**

- Emit the per-level constants from `AbnormalDamage/abnormaldamageconfig`. Its columns are numbered 1001 to 1006. Prove which status each one is before naming it.
- Add the Tune Break inputs that SOLV's formula needs. Leave out any without a source.
- Emit base DEF and resistances for the enemies used in scenarios and fixtures. Base DEF is normally 800, and patch 4.0 also has 0 and 1,600.

**Done when.**

- An enemy with base DEF 800 has 1,352 DEF at level 70, equal to the Encore stage value.
- Each status column has evidence for its name, or is left out and listed as unsupported.

## DATA-12 · Build and check the bundle

**Phase** 1 · **Size** M · **Needs** DATA-06, DATA-07, DATA-10, DATA-11

**Goal.** `bun run ingest:dry-run` writes one checked bundle and a readable report, without network writes.

**Do.**

- Write `dist/<version>/game-data.json` with sorted keys and arrays, so equal input gives an equal SHA-256. Ignore `dist/` in Git.
- Check rows with Effect `Schema`. Check the whole file with CORE's Rust `validate_bundle`, through a small example program in `wuwa-schema`. It must accept and reject CORE's golden bundle files in the same way.
- Leave yields and Convene pools empty until DATA-14 and DATA-18 fill them.
- Take the item list from the normalized costs and yields, not from raw rows. Item 88 is used only by a trial Resonator.
- Compare with the previous version: added, removed, and changed entities, multipliers, and costs. Fail when an entity disappears, unless `patch.json` names it.
- Scan the output for repository names and URLs, and fail when one is found.
- Report raw and gzip size. Browsers download this file.

**Done when.**

- Two runs from an empty cache give the same hash.
- Tests cover a missing reference, tier weights that do not sum to one, a removed entity, and a leaked source URL.
- A native Rust test loads the file.
- The commands are in `scripts/ingest/AGENTS.md`.

## DATA-13 · Publish and activate a version

**Phase** 1 · **Size** L · **Needs** DATA-12, BACK-04

**Goal.** One command publishes a patch in a safe order. A failure at any step leaves the active version in use.

**Do.**

- Upload to R2 with Bun's built-in [S3 client](https://bun.com/docs/runtime/s3) and the account's R2 endpoint. No SDK is needed.
- Put the hash in the file path and never overwrite a file. Bun's documented write options have no cache header, so set caching with a Cloudflare rule.
- Order: files, public download with hash check, `gameEntities`, the `gameVersions` row, then activate. Stop at the first error.
- Stay below BACK's limits of 500 rows and 4 MiB per batch. Retry only network errors and 5xx answers.
- Use the dev deployment by default. `--prod` needs the flag, a confirmation, and an allowed status in `sources.json` for every source in the upload.
- Give every publication its own version, such as `4.0.8-1`. The datamine changed within patch 4.0, so `4.0` alone cannot be rolled back.
- Add `ingest:activate <version>` for rollback. Never delete an older bundle.
- Set the bucket's CORS rule to `GET` and `HEAD` from localhost and the web origins. Keep it as a file in the repository.
- During development, serve `dist/` over local HTTP and keep the dev bucket closed to the public.

**Done when.**

- Tests against a mock server cover a failed upload, a wrong hash, a rejected batch, a lost answer that is retried, and a failed activation. The active version stays the same in each case.
- Running the same version twice changes nothing.
- A real run against dev serves the bundle to a page on another origin. A rollback works.
- `--prod` with an unsettled source is refused.

**Owner action.** Create the R2 bucket and a token limited to it, connect `cdn.wuwakit.com`, and enter the secrets.

## DATA-14 · Add Convene pools and server regions

**Phase** 2 · **Size** S · **Needs** DATA-12, DESK-01

**Goal.** Imports and pity use pool numbers, limits, and time zones from patch data.

**Do.**

- Write `content/convene.json`: number, name, item kind, pity limits, guarantee rule, and whether it has a 50/50. Take the rules from the in-game Convene details, with a date.
- Use the numbers of the history API, not those of `gacha/gachaviewtypeinfo`. That table has 14 types with collaboration at 11 and 12 and Reverb at 13 and 14. [The API uses](../backend/sync.md#convene-history) 10 and 11, and 12 and 13.
- Add the standard 5-star Resonator and weapon IDs, with the date from which each one counts.
- Add each server region with its time zone. Confirm that a region has no daylight saving change.

**Done when.**

- Each of the 13 types has a rule or is marked unknown. SOLV returns no guarantee for an unknown one.
- A test fails if a view type number is used as a pool type.
- Every standard ID exists as an entity.

**Owner action.** Screenshots of the Convene details for the pools that are open now.

## DATA-15 · Publish icons

**Phase** 2 · **Size** M · **Needs** DATA-01, DATA-13

**Goal.** The web app and the hash tool get exactly the icons that the bundle refers to.

**Do.**

- Turn a game path such as `/Game/Aki/UI/UIResources/.../T_X.T_X` into its WebP path in `alt3ri/WW_Asset_Webp`, at a pinned commit. Two sample paths resolved during planning.
- Fetch only referenced Echo, Phantom, Resonator, weapon, Sonata, and material icons. GitHub cuts off the full file list of this repository, so request files by path.
- Report a missing icon. Then try the fallback source, if it has a row in `sources.json`.
- Save under an asset key that names neither the source nor the game's path.
- Upload the icons to R2 and set the asset URL of each entity.
- Tell VIS which icon sizes exist. Echo, weapon, and Resonator icons come in several.

**Done when.**

- Every entity has an icon or appears in the report.
- A test with a source that has no row in `sources.json` uploads none of its icons.

## DATA-16 · Publish the scanner manifest

**Phase** 2 · **Size** M · **Needs** DATA-15, VIS-05, VIS-10

**Goal.** A patch refreshes recognition without a new desktop build.

**Do.**

- Run VIS's `icon-hash` program on the DATA-15 files. Never calculate a hash in TypeScript.
- Write `scanner-manifest.json` with the [documented fields](../backend/game-data.md#scanner-manifest). Take legal rolls from the bundle.
- Link each Phantom icon to its base `echo_id`.
- Upload the OCR model that VIS chose, with its licence text. PaddleOCR's repository is Apache-2.0. Confirm the licence of the exact converted file.
- Include the template bundle URL only if VIS-10 needs templates besides the hashes.
- VIS-10 works with a manifest made from the local DATA-15 files. This ticket publishes it.
- Publish through DATA-13. Send the `gameVersions` row again with its bundle fields. Publishing the same bundle again keeps the manifest fields.

**Done when.**

- A missing icon, an unknown entity, a wrong model hash, and a changed `hashAlgorithm` each stop the release, and the active version stays the same.
- Publishing the same release again leaves one active version.
- VIS loads the published manifest and matches its fixtures.

## DATA-17 · Run a patch release from GitHub Actions

**Phase** 2 · **Size** M · **Needs** DATA-13, PLAT-04

**Goal.** A patch day is one reviewed pull request and one approved run.

**Do.**

- Add `.github/workflows/ingest-patch.yml` with a manual start and the version as input. A pull request that touches `scripts/ingest` runs the dry run and shows the DATA-12 report.
- The production job uses a GitHub environment with owner approval. Pull request runs get no secrets.
- Allow one release at a time. Pin actions to commit SHAs.
- Add `docs/patch-day.md`: update `patch.json`, read the report, fix changed effects, check a few values in the game, release, roll back.

**Done when.**

- A run against dev publishes and activates a version. A deliberately broken input stops it before activation.
- Someone who did not write the pipeline can follow the page.

**Owner action.** Enter the secrets, and approve production runs.

## DATA-18 · Research and load Waveplate yields

**Phase** 3 · **Size** M · **Needs** DATA-12

**Goal.** Each Waveplate activity has a sourced expected drop per run, or is left out.

**Question.** What does one run give on average, per activity and SOL3 Phase?

**Method.**

- Take activities, Waveplate cost, and possible items from `exchangereward/exchangereward` and `drop/droppackage`. Item 5 is the Waveplate. The tables list 40, 60, and 90 per run.
- Check whether a nonzero preview quantity is a fixed drop. Random drops show 0, so they need samples.
- Follow the [Forgery Challenge table](https://wutheringwaves.wiki.gg/wiki/Forgery_Challenge) to its community spreadsheet by the _Data Gathering_ server. The table's last row has 2,421 runs at SOL3 Phase 7. The game data now lists eight reward levels.
- Record source, sample size, patch, and SOL3 Phase per value. Agree on a minimum sample size first. Ask permission if the spreadsheet has no licence.
- Leave out double-drop events.

**Done when.**

- `content/yields.json` covers Forgery, Simulation, Boss, and Weekly challenges, or gives a reason for each gap.
- CORE's validation rejects a yield without a source.
- The coverage report lists which upgrades of the three Resonators can be ranked.

**Owner action.** If no source fits, log at least 30 runs per missing activity.

**Unblocks.** SOLV's Waveplate pricing.

## DATA-19 · Add the second team

**Phase** 3 · **Size** L · **Needs** DATA-10

**Goal.** A second team has the same complete data as the first, so two squads can be optimized together.

**Do.**

- Repeat DATA-08, DATA-09, and DATA-10 for the new Resonators. Split this ticket per Resonator if the kits need new effect types.
- Compare each kit with SOLV's supported mechanics before the owner starts recording.
- Prefer a team that competes for a Sonata or weapon type with the first one. This makes the conflict tests meaningful.

**Done when.**

- The checklist, coverage, and scenario tests pass for six Resonators.

**Owner action.** Name the team and approve its rotation and defaults. SOLV-16 needs its recorded hits.

## DATA-20 · Research: find Tacet Field drop rates

**Phase** 3 · **Size** S · **Needs** DATA-18

**Goal.** We know whether Tacet Field ranking is possible.

**Question.** How many Echoes of each rarity, cost, and Sonata does one run give at the highest SOL3 Phase and Data Bank level?

**Method.** Check the same community project first, then official odds pages. Record sample size and patch. The main stat odds are needed as well. State the smallest sample that SOLV accepts.

**Done when.** `docs/data-sources.md` has a confirmed source with values, or the statement that none exists and what would change that.

**Unblocks.** SOLV's Tacet Field ranking. Without a source, that ticket stays blocked.

## DATA-21 · Ingest endgame cycles

**Phase** 4 · **Size** L · **Needs** DATA-01, DATA-13, CORE-13, BACK-12

**Goal.** The current stages of all three modes are in `endgameCycles`, and missing values are visible.

**Do.**

- Read `/en/toa`, `/en/whiwa`, and `/en/dpmatrix` with their season pages from `https://api-v2.encore.moe/api`. Parse with Effect `Schema`, and strip the HTML from buff text.
- **Tower of Adversity:** level, DEF, HP, and resistances are in each enemy's `whiteGreenProps`. Derive base DEF from DEF and level.
- **Whimpering Wastes:** the season page has no level or resistances, and neither do the two `ShipTower` tables checked. `/en/monster/{id}` has base properties. Look for the level in `instance_dungeon/instancedungeon`. If it is not found, publish the stage without it. The solver then cannot use that stage.
- **Doubled Pawns Matrix:** level and resistances are present, dates are not. Enter the dates by hand from the game in `content/cycle-dates.json`. Do not guess them from the end version.
- The other two modes give dates without a time. Confirm the reset time per region in the game first.
- Store the next cycle early if Encore lists it. The time bounds keep it hidden.
- Request one page at a time, and identify the client with a generic name.

**Done when.**

- Saved, trimmed answers of the three modes pass the parser tests. A missing field fails with its path.
- An enemy at level 70 with 60% Electro resistance is stored that way.
- One failed mode does not change the rows of the others.
- Three stages match the values shown in the game.

**Owner action.** The Doubled Pawns Matrix dates, per cycle.

## DATA-22 · Ingest character guides

**Phase** 4 · **Size** M · **Needs** DATA-01, DATA-13, CORE-13, BACK-12

**Goal.** Supported Resonators have a short, attributed guide per permitted source.

**Do.**

- Start with `build_db`. It is structured JSON with weapons, Sonatas, stat targets, teams, three separate ratings, and a review patch.
- Credit both the database and Prydwen. The two count as one opinion.
- Add `tethys` and `prydwen` after `build_db`. Prydwen blocks scripts, so enter its data by hand or agree on another way of access. Never work around a block.
- Map names to our slugs. Reject an unknown Resonator, weapon, or Sonata.
- Use the guide's own review patch as `patchVersion`. Augusta's was last reviewed for 3.6.
- Write `summaryNotes` in our own words, or leave it out. Treat source text as untrusted input for the planner.

**Done when.**

- The three Phase 1 Resonators have a `build_db` guide below 400 tokens. The test names the tokenizer or estimate it uses.
- Tower, Whimpering Wastes, and value ratings stay separate.
- Tests cover an unknown weapon, HTML in a text field, a guide that is too long, and an old patch.
- A source without a row in `sources.json` is skipped and reported.

## DATA-23 · Maintain confirmed banners

**Phase** 4 · **Size** M · **Needs** DATA-14, CORE-13, BACK-12

**Goal.** Pity and banner advice rest on confirmed dates only.

**Do.**

- Add `content/banners.json` with the [table's fields](../backend/game-data.md#convex-tables) and a command that checks and uploads it.
- Each row links an official Kuro notice. Leaks, predictions, and the opening discussion in the PDF are not sources.
- Follow the [basis rules](../backend/game-data.md#reusing-gpl-code): `utc` for a banner that opens after maintenance, `server` for a mid-version switch at 10:00.
- Use the pool numbers from DATA-14.
- Enter the current patch first. Then go back as far as a player's history can reach, and note the first covered date.
- `startsAt` is part of the key, so a corrected start leaves the wrong row behind. Print the old key when a start time changes.

**Done when.**

- Tests reject a missing source, an unknown featured ID, an end before the start, and two overlapping rows with the same featured items in one pool.
- One mid-version and one maintenance start convert correctly for three regions.
- With no row for today, the upload succeeds and nothing is made up.

**Owner action.** Confirm the rows for each patch.

## DATA-24 · Schedule the cycle and guide refresh

**Phase** 4 · **Size** S · **Needs** DATA-17, DATA-21, DATA-22

**Goal.** Cycles refresh daily and guides weekly, without a person.

**Do.**

- Add `.github/workflows/ingest-refresh.yml` with a daily and a weekly schedule and a manual start. These rows need no activation.
- Use a separate environment without an approval step. Its job runs only the cycle and guide commands.
- Skip the upload when nothing changed.
- Fail the run when a source changes shape, or when no cycle covers tomorrow. GitHub then notifies the owner.

**Done when.**

- A manual run updates dev. A second run writes nothing.
- A simulated schema change fails the job and keeps the stored rows.
