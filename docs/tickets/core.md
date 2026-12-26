# Core tickets

Covers `crates/wuwa-schema` and the generated `packages/shared-types`: records, validation, fingerprint, item matching, and JSON converters. The guide is [Account model and interchange](../core/account.md). CORE-01 to CORE-05 come first because the other areas build on their types.

| ID | Title | Phase | Size (S/M/L) | Needs |
| --- | --- | --- | --- | --- |
| [CORE-01](#core-01--define-the-observed-account-records) | Define the observed account records | 1 | M | none |
| [CORE-02](#core-02--validate-records-and-publish-golden-files) | Validate records and publish golden files | 1 | M | CORE-01 |
| [CORE-03](#core-03--define-the-game-data-bundle-types) | Define the game-data bundle types | 1 | L | CORE-01 |
| [CORE-04](#core-04--define-the-pull-and-sync-payload-types) | Define the pull and sync payload types | 1 | M | CORE-02 |
| [CORE-05](#core-05--define-the-solver-result-types) | Define the solver result types | 1 | M | CORE-01 |
| [CORE-06](#core-06--specify-and-implement-the-echo-fingerprint) | Specify and implement the Echo fingerprint | 1 | S | CORE-02 |
| [CORE-07](#core-07--validate-records-against-a-patch) | Validate records against a patch | 1 | M | CORE-02, CORE-03 |
| [CORE-08](#core-08--build-the-solver-snapshot) | Build the solver snapshot | 1 | M | CORE-07 |
| [CORE-09](#core-09--define-the-scanner-manifest-types) | Define the scanner manifest types | 2 | S | CORE-03 |
| [CORE-10](#core-10--merge-partial-observations) | Merge partial observations | 2 | M | CORE-02, CORE-06 |
| [CORE-11](#core-11--match-observations-to-stored-items) | Match observations to stored items | 2 | L | CORE-10 |
| [CORE-12](#core-12--research-the-external-json-formats) | Research the external JSON formats | 3 | M | CORE-01 |
| [CORE-13](#core-13--define-accountdiagnostic) | Define `AccountDiagnostic` | 3 | M | CORE-04, CORE-05 |
| [CORE-14](#core-14--plan-an-import-before-it-is-saved) | Plan an import before it is saved | 3 | M | CORE-07, CORE-11 |
| [CORE-15](#core-15--convert-wuthering-tools-json) | Convert Wuthering Tools JSON | 3 | L | CORE-12, CORE-14 |
| [CORE-16](#core-16--convert-tacet-lab-json) | Convert Tacet Lab JSON | 3 | L | CORE-12, CORE-14 |

CORE-12 has no technical blocker after CORE-01. Start it early, because it settles the largest unknown in Phase 3.

**Every ticket** that changes a type also commits the regenerated files in `packages/shared-types/src/generated/` and passes `just verify-rust` and `just verify-schema`.

## CORE-01 · Define the observed account records
**Phase** 1 · **Size** M · **Needs** none

**Goal.** Rust and TypeScript share one definition of an Echo, a weapon, a Resonator, and a material balance. An unknown field stays distinct from a confirmed empty one.

**Do.**
- Split `crates/wuwa-schema/src/lib.rs` into modules. Keep the existing `StatKey` and `StatRoll`.
- Add `EchoItem`, `WeaponItem`, `ResonatorState`, `ForteLevels`, and `MaterialBalance` (item ID and quantity) from [Proposed records](../core/account.md#proposed-records).
- Follow [Unknown values](../core/account.md#unknown-values): only `instance_id` plus the catalog ID, or `resonator_id`, is required.
- Give optional fields one shared helper that deserializes `T` and wraps it in `Some`, with `default` and `skip_serializing_if`. A probe with `ts-rs` 12.0.1 gave the behaviour we need: `Option<u8>` rejects an explicit `null`, and `Option<Option<u32>>` for `equipped_by` keeps `null` apart from absent.
- Use `#[ts(optional_fields)]`. The same probe produced `level?: number, equippedBy?: number | null`. Enable the `ts-rs` feature `no-serde-warnings`, because it warns about `deserialize_with`.
- Do not use `#[serde(flatten)]`. Serde does not support it together with `deny_unknown_fields`.
- `ts-rs` maps `i64` and `u64` to `bigint` by default. Convex and JSON use plain numbers, so set the TypeScript type to `number` for times and counts.
- Accept `instance_id` only as a lowercase hyphenated UUID. The `uuid` crate also parses other spellings, which handwritten validators would reject. Callers generate the ID, so this crate needs no random source.
- Define the percentage-to-multiplier conversion once, on `StatRoll`. Flat stats are returned unchanged.

**Done when.**
- Tests `absent_field_stays_absent`, `null_owner_means_unequipped`, `empty_substats_means_none`, and `null_level_is_rejected` pass.
- A record with only its required IDs survives a round trip without gaining any field.
- `percent_converts_to_multiplier` turns `8.6` into `0.086` and leaves a flat value alone.
- A TypeScript file that imports the generated types passes `bun run typecheck`.

**Not included.** Rules about legal values (CORE-02) and patch-specific IDs (CORE-07).

## CORE-02 · Validate records and publish golden files
**Phase** 1 · **Size** M · **Needs** CORE-01

**Goal.** One Rust function accepts or rejects account JSON, with a reason and a field path. Other validators can prove that they agree with it.

**Do.**
- Add `WOS_SCHEMA_VERSION` and a `WosDocument` envelope: `schemaVersion`, `patch`, `echoes`, `weapons`, `resonators`. Reject an unsupported schema version with its own error.
- Check the rules that need no patch data: the [Echo limits](../core/account.md#echo-limits), cost, rarity, `equipped_slot` 1 to 5, Resonance Chain 0 to 6, weapon rank 1 to 5, no duplicate substat type, main-only stats never used as substats, finite positive values.
- The number of substats may be lower than the opened slots, never higher. If rarity or level is unknown, apply only the limits that are certain.
- Reject a slot without a known owner.
- Check a whole document for duplicate instance IDs, two Echoes in one owner and slot, and two weapons on one Resonator.
- Return typed errors with a stable code, a path such as `echoes[3].substats[1].key`, and a message. Return all errors, not only the first.
- Expose entry points that take JSON text. `serde-wasm-bindgen` 0.6.5 reads a struct by its known field names, so it hides unknown fields. It also reads a key set to `undefined` as present, which would turn an unknown owner into "unequipped". JSON text avoids both.
- Put golden files in `crates/wuwa-schema/tests/golden/account/valid/` and `invalid/`. Each invalid file has a sibling that names the expected error code. Add a short README saying that Convex and Effect Schema tests must read these same files.

**Done when.**
- `golden_account_files` checks every file in both folders.
- Invalid cases include a +10 Echo with three substats, a rarity 2 Echo with a substat, an unknown key, a `null` level, a duplicate substat, and two Echoes in one slot.
- Valid cases include a required-fields-only Echo, a +25 Echo with untuned slots, and two identical Echoes with different IDs.

**Not included.** The Convex and Effect Schema validators (BACK, DATA, WEB) and the WASM binding (SOLV).

## CORE-03 · Define the game-data bundle types
**Phase** 1 · **Size** L · **Needs** CORE-01

**Goal.** Ingestion can write, and the solver, desktop, and browser can read, one typed [game-data bundle](../backend/game-data.md#game-data-bundle).

**Do.**
- Add `GameDataBundle` with game patch, required WOS schema version, and one module per bundle section.
- Entities: the five kinds with ID, slug, names, and asset keys. Add base stats and scaling for Resonators and weapons. Add cost and allowed Sonatas for Echoes. Add piece thresholds for Sonatas.
- Echo tables: main-stat curves by cost, rarity, and level, including the fixed second main stat. Add substat tiers with weights, and EXP, Tuner, and Shell Credit costs.
- Upgrade costs, combat constants, yields, Convene data, scenarios, and Resonator defaults follow the bundle table. A yield needs a source. `free` marks a material that costs no Waveplates.
- Make the default score a tagged type: `own_dps` or stat weights.
- Leave room for combat effects as a list on each entity. SOLV adds the effect type in this crate once the Phase 1 kits show which fields it needs. Do not guess it here.
- Add `validate_bundle`: unique IDs, existing references, normalized tier weights summing to one, and a supported schema version. Add golden files under `tests/golden/bundle/`.
- Get a review from the DATA and SOLV ticket owners before merging. Both depend on this shape.

**Done when.**
- A small handmade bundle with one Resonator, one weapon, two Echoes, and one Sonata parses, validates, and round-trips.
- `bundle_rejects_missing_reference`, `bundle_rejects_unsourced_yield`, and `bundle_rejects_newer_schema` pass.
- The generated types cover every section of the bundle table.

**Not included.** Real patch content (DATA). Downloading, hashing, and switching bundles (DESK, WEB).

## CORE-04 · Define the pull and sync payload types
**Phase** 1 · **Size** M · **Needs** CORE-02

**Goal.** The desktop and Convex can build their sides of sync against the same request and response types.

**Do.**
- Add `ConvenePull`, `ConveneCoverage`, and the import outcomes `in_progress`, `complete`, and `failed`. Use the fields from [Account tables](../backend/sync.md#account-tables) and [Convene history](../backend/sync.md#convene-history), including `timeOrdinal`, the raw server time, and `pulledAt`.
- Add `ConveneState` with pity, `pityExact`, and a guarantee of `true`, `false`, or `null`.
- Add request, 200, and 400 types for the [diff](../backend/sync.md#diff-payload) and [pulls](../backend/sync.md#pulls-payload) routes, and the `GET /api/manifest/latest` response. Manifest fields are optional until Phase 2.
- Model a change so that `upsert` requires `record`, `remove` forbids it, and `record` matches `kind`. The `id` must equal the ID inside the record.
- Enforce at most 250 changes or pulls per request. Export the limit as a constant.
- No type may have a field for `player_id`, `record_id`, or the history URL.
- Add golden files under `tests/golden/sync/`.

**Done when.**
- `golden_sync_files` passes. It includes both items of a swap in one batch, a remove with a record, an ID mismatch, and 251 changes.
- A validation error reports the `index` of the failing change, as the 400 response needs.

**Not included.** Calculating `pullHash` (DESK, in `wuwa-logs`) and pity (SOLV).

## CORE-05 · Define the solver result types
**Phase** 1 · **Size** M · **Needs** CORE-01

**Goal.** The HUD and dashboard can be built against typed solver output before the solver is finished.

**Do.**
- Add types for a loadout, a build result with current and proposed DPS and signed change, and the "nothing found within the shortlist", "infeasible", and "unsupported Resonator" outcomes. See [Single-character search](../core/optimizer.md#single-character-search).
- Add the [tuning result](../core/optimizer.md#echo-tuning): separate next-tune and full-tuning values, "no baseline", estimate and shortlist flags, expected Tuners and Echo EXP, best fits, and the verdicts `KEEP`, `ROLL_NEXT`, and `TRASH`.
- Add item moves with item kind, instance ID, source owner, and destination owner. Add the bottlenecks `ER_SHORTFALL` and `SUBOPTIMAL_WEAPON_ASSIGNMENT`.
- Use the field names from [Field paths](../web/planner.md#field-paths) wherever the planner has the same value, so that CORE-13 reuses these types.
- Keep results out of the observed records. No result type is accepted by the account validator.

**Done when.**
- Each outcome serializes to a distinct tagged JSON shape, checked by one test per type.
- A tuning result without a baseline cannot hold an upgrade probability.

**Not included.** Multi-team and Waveplate results (CORE-13).

## CORE-06 · Specify and implement the Echo fingerprint
**Phase** 1 · **Size** S · **Needs** CORE-02

**Goal.** Every client gives the same SHA-256 for the same Echo state.

**Do.**
- Add `fingerprint(&EchoItem) -> Option<Fingerprint>`. Return `None` until every input is known, as [Unknown values](../core/account.md#unknown-values) requires.
- Hash one UTF-8 string that starts with a format version. Write the fields in the [documented order](../core/account.md#identity-and-updates), integers in decimal, and each stat as its key and its displayed value in whole tenths. Sort substats by key name. Output lowercase hex.
- Reject a stat value that is not a whole number of tenths, within a small float tolerance. Add this rule to the CORE-02 validator, so a stored Echo can always be hashed.
- Describe the format in the function's documentation, with one worked example.
- If a record carries a fingerprint, the validator recalculates and compares it. Other code never calculates it in TypeScript.
- Check the `sha2` API in rust-docs before use. Version 0.11 is already in `Cargo.lock` through another crate.

**Done when.**
- At least three fixed input and hash pairs are checked in as golden files, with one hash confirmed by `shasum -a 256`.
- Tests show that substat order, owner, lock, and discard do not change the hash, and that level, one roll, or Sonata does.
- `unknown_input_has_no_fingerprint` passes.

## CORE-07 · Validate records against a patch
**Phase** 1 · **Size** M · **Needs** CORE-02, CORE-03

**Goal.** A record with an unknown ID or an impossible roll is rejected before it reaches storage or the solver.

**Do.**
- Add a check that takes a record and a `GameDataBundle`, with the same error type as CORE-02.
- Check catalog IDs, Echo cost, allowed Sonata, main stat for the cost and rarity, main value for the level, and substat values against the legal tiers.
- Check levels, ascension, and Forte levels against the bundle's tables. The guides give no numeric limits for them.
- Check that every owner is a known Resonator ID. An owner without a stored `ResonatorState` is allowed, because Echo Bag can show the owner first.
- Report an ID missing from this patch separately from an illegal value. The bundle may be older than the game.
- Never snap or correct a value. Snapping belongs to the [scanner](../desktop/scanner.md#frame-processing).

**Done when.**
- Table tests cover each check against the handmade bundle from CORE-03.
- `golden/patch/` holds valid and invalid files, kept apart from the files that Convex and Effect Schema must match.

**Not included.** Loading a bundle from disk or network.

## CORE-08 · Build the solver snapshot
**Phase** 1 · **Size** M · **Needs** CORE-07

**Goal.** The solver receives only complete, checked input, or an exact list of what is missing.

**Do.**
- Add `SolverSnapshot` and a builder that takes account records, a bundle, and the Resonators in the request. Its fields are not optional.
- Leave out an Echo or weapon that lacks a field the calculation needs, and list it. Block the request only when the requested Resonator's own required fields are unknown.
- List each missing field with record kind, ID, and field path. The dashboard and the planner's `unknownFields` use the same list.
- Derive the fixed second main stat from the bundle, and the equipped weapon from its owner. Do not store either.
- Keep item state such as a tuning candidate usable when only its owner, lock, or slot is unknown.
- Make the output independent of input order, so native and WASM runs start from the same data.

**Done when.**
- `missing_forte_level_is_listed`, `incomplete_echo_is_left_out`, `unknown_lock_does_not_block`, and `snapshot_ignores_input_order` pass.
- `second_main_stat_is_derived` covers costs 1, 3, and 4.

**Not included.** Player constraints, scenario choice, and search (SOLV).

## CORE-09 · Define the scanner manifest types
**Phase** 2 · **Size** S · **Needs** CORE-03

**Goal.** Ingestion, the hash tool, and the scanner agree on `scanner-manifest.json`.

**Do.**
- Add the fields of the [scanner manifest](../backend/game-data.md#scanner-manifest). Reuse the legal roll types from CORE-03.
- Link each icon hash to its entity kind and base ID. Phantom art points to the base Echo ID.
- Validate SHA-256 format, unique model names, known entity references, and a supported `hashAlgorithm` version. Add golden files under `tests/golden/manifest/`.

**Done when.**
- `manifest_rejects_unknown_hash_algorithm` and `manifest_rejects_missing_entity` pass.
- Two icons can point to one base Echo ID.

**Not included.** Hash calculation (VIS) and publishing (DATA).

## CORE-10 · Merge partial observations
**Phase** 2 · **Size** M · **Needs** CORE-02, CORE-06

**Goal.** A reading of one screen updates only the fields it showed. Swaps never leave two items in one place.

**Do.**
- Add an observation type per item kind: the readable fields, all optional, without an instance ID.
- Add a pure merge that returns every changed record. The caller writes them in one transaction and one sync batch.
- Apply the [owner and slot rules](../core/account.md#identity-and-updates): one Echo per owner and slot, one weapon per Resonator. The displaced item's owner and slot become unknown, not "unequipped".
- An owner that is cleared or changed makes the slot unknown, unless the same observation read the slot. An unchanged owner seen in Echo Bag keeps the slot.
- Recalculate the fingerprint after every merge.
- Validate the merged result. On an error, return no change at all.

**Done when.**
- Tests cover a swap between two Resonators, a bag view that keeps the slot, a confirmed unequip, a weapon that moves, and a Forte screen that leaves Attributes data intact.
- A merge that changes nothing reports no changed records, so no sync entry is created.

**Not included.** Time per screen group, SQLite, and the queue (DESK).

## CORE-11 · Match observations to stored items
**Phase** 2 · **Size** L · **Needs** CORE-10

**Goal.** The desktop and browser decide in the same way whether a reading is a known item, a new one, or a question for the player.

**Do.**
- Implement the five [identity rules](../core/account.md#identity-and-updates) as a pure function. The result is a known item, a new item, or an unclear match with its candidate IDs.
- Pass in the capture session state: IDs already seen, and the item in the open Upgrade or Tune screen. The caller decides when a session starts and ends.
- During one continuous Upgrade or Tune session, a stat change keeps the ID.
- Apply the earlier-state test exactly as rule 4 states, including the exception for a 5-star with five filled slots. Weapons use their own test.
- The browser has no capture session, so it passes an empty state.
- Add the two answers for an unclear match. "Same item" merges into the chosen ID. "New item" creates one with an ID from the caller. Add the explicit "second identical copy" action too.
- Never treat the fingerprint as unique.
- Follow rule 2 for two equal stored copies, partly known items, and readings without a Sonata.

**Done when.**
- Sequence tests cover every case the guide lists: a swap, a revisit, two equal copies, tuning one copy, a Transducer change, and two identical weapons. Each asserts that the other copy and its owner are preserved.
- `modifier_change_counts_as_new` records the known limit.
- `seen_item_is_not_an_earlier_state` and `unclear_match_changes_nothing` pass.

**Not included.** Storing and showing pending matches (DESK). The browser review step (WEB).

## CORE-12 · Research the external JSON formats
**Phase** 3 · **Size** M · **Needs** CORE-01

**Goal.** Each external field has a proven mapping to WOS, or is listed as unsupported.

**Question.** What do current Wuthering Tools and Tacet Lab exports contain, and which values survive a round trip?

**Method.**
- Enter one known build in each web app by hand and export it. Include two identical Echoes, a flat and a percentage roll of the same stat, and an unequipped item. Record the app's date and version.
- **Owner action.** Optional: supply one export from a real account, and approve what may be committed.
- For Tacet Lab, use only its exports and public documentation. Do not read or copy its source. Its architecture page names the backup `AccountDocument` with `schemaVersion`, `gameDataVersion`, and `exportedAt`.
- For Wuthering Tools, the source may be read and [reused with attribution](../backend/game-data.md#reusing-gpl-code). At commit `3f0ba84`, the account export has data version 11 and holds `character`, `inventory`, and `teamRotations` as JSON strings inside JSON. It also has a separate single-build export, and it imports the documented `WutheringToolsScan` format, version 1.
- Settle these known risks: its documentation says inventory Echoes have no level. Its equipped map can link one Echo to several characters. It names Echoes and Sonatas by text key, not by numeric ID.
- Check that each app accepts a changed export again. Recommend which Wuthering Tools format to import and which to export.

**Done when.**
- `docs/core/interchange-formats.md` has a mapping table per app: external path, WOS field, unit, and what is lost.
- Sanitized samples are in `crates/wuwa-schema/tests/interchange/`, with source and permission noted.
- The table says where the text key to numeric ID mapping comes from for each patch.

**Unblocks.** CORE-15 and CORE-16.

## CORE-13 · Define `AccountDiagnostic`
**Phase** 3 · **Size** M · **Needs** CORE-04, CORE-05

**Goal.** The solver, dashboard, and planner share one typed diagnostic. SOLV-17, SOLV-20, and BACK-12 use the result, cycle, banner, and guide types, so start this ticket first in Phase 3.

**Do.**
- Add every field in [Diagnostic fields](../web/planner.md#diagnostic-fields) and [Field paths](../web/planner.md#field-paths), with the diagnostic's own schema version. Reuse the CORE-04 and CORE-05 types.
- Add the multi-team result with search limits, the Waveplate ranking, and the daily schedule.
- Add types for endgame cycles, banners, and guides, matching the [Convex tables](../backend/game-data.md#convex-tables). Ingestion uses the same types. Each stage keeps `enemyLevel` and `resistances`, because the solver needs both.
- Make sections optional where an action does not need them. Keep "not supplied" distinct from an empty list.
- The type must have no field for credentials, a user ID, a player ID, or raw logs.
- Add sample rows for each guide, cycle, and banner type.
- Add one complete golden diagnostic. WEB uses it for the mock provider tests.

**Done when.**
- A test compares the golden file's key paths with the list in Field paths.
- `unknown_lock_is_absent` and `unknown_guarantee_is_null` pass.
- `deterministic`, `estimated`, and `pityExact` are required wherever their value appears.

**Not included.** Computing the values (SOLV), and selecting fields and prompts (WEB).

## CORE-14 · Plan an import before it is saved
**Phase** 3 · **Size** M · **Needs** CORE-07, CORE-11

**Goal.** Any import can be reviewed in full before a single record changes.

**Do.**
- Add a pure function that takes imported observations, the current records, and a bundle. It returns matched items, new items, changed values with old and new, unclear matches, unsupported fields, and errors.
- Add an apply step that takes the plan and the player's answers. It returns the merged records, or an error without any change. Refuse it while a match is unanswered.
- Refuse a plan when the current records changed after it was made.
- Never produce a removal. An item missing from an import says nothing about the bag.
- Support WOS JSON import and export through the same path. A WOS file keeps its instance IDs when they match stored items.
- Take observations from any source, so [Abby cards](../web/dashboard.md#browser-imports) use this function in Phase 4.

**Done when.**
- `repeat_import_changes_nothing`, `partial_build_keeps_other_items`, and `malformed_record_applies_nothing` pass.
- A WOS export of a representative account imports into an empty account with equal records.

**Not included.** The review screen and saving (WEB, BACK).

## CORE-15 · Convert Wuthering Tools JSON
**Phase** 3 · **Size** L · **Needs** CORE-12, CORE-14

**Goal.** A player can bring a build in from Wuthering Tools and take one back.

**Do.**
- Add `wuwa-schema/src/convert/wuthering_tools.rs` with import and export, using the formats that CORE-12 recommends.
- Read the source version first. Reject an unsupported one with a clear error.
- Convert units and text keys, and round values to what the game displays. Report an unknown key and do not drop the row silently.
- Leave a field unknown when the format does not carry it. Do not infer an Echo's level from its substats.
- Report an Echo equipped by several characters as an ambiguity.
- On export, list the WOS fields that the format cannot hold.
- Give any ported code the notices that [Reusing GPL code](../backend/game-data.md#reusing-gpl-code) requires.

**Done when.**
- The CORE-12 samples import with the expected records and report.
- WOS to Wuthering Tools and back keeps representable values, owner links, two identical copies, and percentages.
- A truncated file and one bad record in a valid file both leave the account unchanged.
- An exported file is accepted by the live app. Record the date and version in the pull request.

## CORE-16 · Convert Tacet Lab JSON
**Phase** 3 · **Size** L · **Needs** CORE-12, CORE-14

**Goal.** The same import and export works for Tacet Lab.

**Do.**
- Add `wuwa-schema/src/convert/tacet_lab.rs` from the CORE-12 mapping table only. Do not consult or copy the app's source.
- Follow the version, unit, unknown-key, and reporting rules of CORE-15. Share code only where both converters need the same step.
- Ignore sections that WOS does not hold, such as saved teams, and list them in the report.

**Done when.**
- The same checks as CORE-15 pass with the Tacet Lab samples, including a file accepted by the live app.
