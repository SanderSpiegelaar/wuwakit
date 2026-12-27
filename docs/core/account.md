# Account model and interchange

[Project guide](../README.md) · PDF pages 6 to 10, 14, 18, and 19

`wuwa-schema` owns the versioned **WuWa Optimizer Schema (WOS)**. Use the same records for scans, imports, optimization, and generated TypeScript. Keep the schema version separate from the game patch version. The solver accepts older local accounts even when their patch differs from the selected bundle.

## Proposed records

Rust fields are snake case. WOS JSON, generated TypeScript, WASM payloads, and Convex fields are camel case through `serde` and `ts-rs` renames. `ts-rs` emits types only, so `wuwa-schema` owns runtime validation and exposes it to the browser through `wuwa-wasm`. Convex and Effect Schema validators are handwritten and must accept and reject the same golden JSON files in CI.

| Record | Fields and constraints |
| --- | --- |
| `StatRoll` | `key`, numeric `value`. Substat keys are `hp_flat`, `hp_pct`, `atk_flat`, `atk_pct`, `def_flat`, `def_pct`, `crit_rate`, `crit_dmg`, `energy_regen`, `basic_dmg`, `heavy_dmg`, `skill_dmg`, and `liberation_dmg`. Main stats add `healing_bonus` and `glacio_dmg`, `fusion_dmg`, `electro_dmg`, `aero_dmg`, `spectro_dmg`, `havoc_dmg`. The screenshot example represents 8.6% as `8.6`. Define the conversion to a multiplier once. |
| `EchoItem` | `instance_id`, `echo_id: u32` (the base Echo's `MonsterId`, equal for every rarity), `sonata_id: u16`, `cost` of 1, 3, or 4, `rarity`, `level`, `main_stat`, `substats`, `fingerprint`, optional `equipped_by` Resonator ID, optional `equipped_slot` of 1 to 5 where 1 is the main slot, `locked`, `discarded`. See [Echo limits](#echo-limits). |
| `ResonatorState` | Resonator ID, level, ascension, Resonance Chain 0 to 6, Forte levels for normal, skill, circuit, liberation, and intro. Optional unlock state for two Inherent Skills and eight minor stat nodes, ordered by Forte column from left to right, lower node first. Level, ascension, and Forte limits come from the bundle. Derive the equipped weapon from the weapon's owner. |
| Weapon | `instance_id`, catalog `weapon_id`, level, ascension, rank 1 to 5, optional `equipped_by`. This owner is the only stored link between a weapon and a Resonator. Two copies of one model can equip two characters. |
| Convene pull | `pull_hash`, `card_pool_type`, `resource_id`, name, quality level, raw server time, `time_ordinal`, server region, and converted pull time. See [history rules](../backend/sync.md#convene-history). |
| Derived results | Solver loadouts, deltas, and [AccountDiagnostic](../web/planner.md#diagnostic-fields). Keep these separate from observed inventory. |

### Unknown values

One screen or card shows only part of a record. An observation carries only the fields it read, and a merge changes only those fields.

- Only `instance_id` and the catalog ID are required on a stored Echo or weapon, and `resonator_id` on a Resonator. Every other field is optional in WOS, SQLite, and Convex.
- An absent field is unknown. Never store a default such as `0`, `false`, or `[]` for it.
- Omit `fingerprint` until all of its inputs are known.
- For `equipped_by`, `null` means confirmed unequipped. For `substats`, `[]` means confirmed none.
- The solver takes a separate validated snapshot. It lists each required field that is still unknown instead of guessing. An incomplete Echo or weapon is left out and listed. A calculation stops only when the requested Resonator's own required fields are unknown.

A card showing one equipped set cannot establish what else is in the bag.

### Echo limits

| Rarity | Maximum level | Substat slots |
| --- | --- | --- |
| 2 | 10 | 0 |
| 3 | 15 | 3 |
| 4 | 20 | 4 |
| 5 | 25 | 5 |

For rarity 3 to 5, a slot opens every five levels. Tuning fills it separately, so a +25 Echo can still have untuned slots. Every Echo also has a second, fixed main stat: flat HP at cost 1, flat ATK at cost 3 or 4. Derive it from cost, rarity, and level. Do not scan or store it. `main_stat` is the variable one. Sources: [level caps and main stats](https://yuanaruru.com/wuwa-wiki/echoes/main-stats/), [Echo stats](https://wutheringwaves.wiki.gg/wiki/Echo/Stats).

## Identity and updates

The fingerprint is SHA-256 over `(echo_id, cost, rarity, sonata_id, level, main_stat, substats)`. Owner, lock, and discard changes leave that fingerprint unchanged. Hash the fields in that order, substats sorted by key, and stat values in whole tenths. Only the Rust code in `wuwa-schema` calculates it.

**Confirmed · Physical identity.** The game shows no copy ID for Echoes or weapons. Two copies can look identical. Levelling, tuning, and Data Modify change a single copy. Since version 3.1 a Transducer can [replace unlocked substats](https://wutheringwaves.kurogames.com/en/main/news/detail/4188) on a fully tuned 5-star Echo, so "same stats plus one more" is not a safe match either.

1. The client that first records an Echo or weapon gives it a UUID `instance_id`. Sync, team allocation, and swaps use that ID. The fingerprint is a non-unique hint for finding matches.
2. An observation equal to a stored item reuses that item. Equal means that every fingerprint input is known on both sides and matches. For weapons, compare catalog ID, level, ascension, and rank. If the known inputs agree but some are missing, the match is unclear.

   When two stored copies are equal, take the one with the same owner, then one not yet seen in this capture session, then one without a known owner, then the lowest ID. Do not ask the player. A second identical copy is added only when the player confirms it. The scanner ignores the game's "Owned: N" count.

   Upgrade and Tune show no Sonata, cost, or owner, and Tune also hides the level. Such a reading belongs to the item selected earlier in the same session. Without one, Watch Mode stores nothing until a complete reading appears.
3. A stat change keeps the ID when it is seen within one continuous Echo Upgrade or Tune session.
4. Otherwise the observation is new, unless a stored item not yet seen in this capture session could be its earlier state. Then the match is unclear. For an Echo, the stored item then has the same Echo ID, Sonata, rarity, and main stat key, and a level no higher. Either every stored substat is still present, or the observed Echo is a 5-star with all five slots filled. For a weapon, the stored item has the same catalog ID, with level, ascension, and rank no higher. A field that is unknown on either side does not rule out an earlier state.

   A capture session ends when capture pauses, when a stable `Unknown` screen appears, or when an Upgrade or Tune screen closes without a stable final reading.

   One known limit: a [Modifier](https://wutheringwaves.wiki.gg/wiki/Modifier) changes the main stat of an unenhanced 5-star Echo. The first version does not read that screen, so the result counts as a new Echo. The player removes the old copy in the [main window](../desktop/scanner.md#main-window). Asking about every new Echo with a different main stat would interrupt normal farming.
5. An unclear match goes to a pending list on the client that saw it. It is not synced or used by the solver. The player answers "same item", which updates the stored item and keeps its ID, or "new item", which creates one.

Each Resonator can hold one Echo per slot and one weapon. Track when the scanner last saw the owner and slot separately, including while a match is pending. Echo Bag can confirm an owner without updating the slot. An unread owner leaves the previous reading intact. An explicit empty owner clears both fields.

When another item takes a place, record the loss in the same write so an older reading cannot restore it. A displaced Echo keeps its owner if a later reading confirmed that owner. Changing an owner clears the slot unless the same observation read the slot.

If an import assigns more than five Echoes to one Resonator, keep the ones with known slots and mark the others’ owner unknown. If only the combination with older records exceeds five, the imported owner claims take precedence.

Test a swap between two Resonators, revisiting one item, two equal copies, tuning one copy, a Transducer change, and two identical weapons. Preserve the other copy and its owner.

**Confirmed · Material balances.** The first version does not scan materials. The player may enter balances by hand on the web dashboard, stored as item ID and quantity. An unentered balance is unknown and shown as such.

## Interchange

A WOS JSON document has `schemaVersion`, `patch`, `echoes`, `weapons`, and `resonators` at the top level. Support it plus import and export for Wuthering Tools and Tacet Lab. The converters live in `wuwa-schema`. The browser calls them through `wuwa-wasm`. Use real, permitted sample exports to establish each mapping. [External JSON formats](interchange-formats.md) holds the proven mappings and samples.

1. Parse the source version and validate IDs, units, legal rolls, and ownership references against the intended patch.
2. Report unsupported fields and ambiguities before merging a partial build. Keep unrelated items intact.
3. Round-trip a representative build through each format. Compare representable values, owner links, duplicate copies, and percentages. Reject malformed records without a partial write.

Generate TypeScript with `ts-rs` into `packages/shared-types/`. Check generated changes alongside Rust types, Convex validators, browser importers, and fixtures.
