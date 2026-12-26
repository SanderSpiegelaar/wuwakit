# Account model and interchange

[Project guide](../README.md) · PDF pages 6 to 10, 14, 18, and 19

`wuwa-schema` owns the versioned **WuWa Optimizer Schema (WOS)**. Use the same records for scans, imports, optimization, and generated TypeScript. Keep the schema version separate from the game patch version.

## Proposed records

The PDF uses snake case in Rust and camel case in Convex. Map names explicitly at serialization. Validate external input at runtime even when TypeScript types exist.

| Record | Fields and constraints |
| --- | --- |
| `StatRoll` | `key`, numeric `value`. Distinguish flat and percentage stats. The screenshot example represents 8.6% as `8.6`. Define the conversion to a multiplier once. |
| `EchoItem` | `echo_id: u32`, `sonata_id: u16`, `cost` of 1, 3, or 4, `rarity` of 2 to 5, `level` of 0 to 25, `main_stat`, up to five legal `substats`, `fingerprint`, optional `equipped_by` Resonator ID, `locked`, `discarded`. Check patch-specific limits too. |
| `ResonatorState` | Resonator ID, level, ascension, Resonance Chain 0 to 6, Forte levels for normal, skill, circuit, liberation, and intro. Optional equipped weapon instance ID. |
| Weapon | Unique `instanceId`, catalog `weaponId`, level, ascension, rank 1 to 5, optional owner. Two copies of one model can equip two characters. |
| Convene pull | `pullHash`, `cardPoolType`, `resourceId`, name, quality level, and pull time. See [history rules](../backend/sync.md#convene-history). |
| Derived results | Solver loadouts, deltas, and [AccountDiagnostic](../web/planner.md#diagnostic-fields). Keep these separate from observed inventory. |

An observed +0 Echo can have an empty substat list. A covered panel cannot establish that the list is empty. A card showing one equipped set cannot establish what else is in the bag.

## Identity and updates

The draft fingerprint is SHA-256 over `(echo_id, cost, sonata_id, level, main_stat, substats)`. Owner, lock, and discard changes leave that fingerprint unchanged. Specify canonical stat order and number encoding before sharing fingerprint generation across clients.

**Open · Physical identity.** Two physical Echoes can have identical visible stats. Tuning also changes the fingerprint of a single Echo. The draft's user-plus-fingerprint index alone cannot distinguish these cases.

- Decide how to identify a physical copy across upgrades before enforcing uniqueness or processing removals.
- Test revisiting one item, observing two equal copies, and tuning one copy. Preserve the other copy and its owner.
- Apply the same identity rule to [sync](../backend/sync.md#account-tables), [team allocation](optimizer.md#simultaneous-teams), and proposed swaps. Keep ambiguous observations out of destructive updates.

**Open · Incomplete data.** The draft lacks fields for unlocked minor Forte nodes, material balances, and scan coverage. Define those representations before claiming full upgrade costs or complete builds. Choose how an import distinguishes unknown ownership from confirmed unequipped gear.

## Interchange

Support versioned WOS JSON plus import and export for Wuthering Tools and Tacet Lab. Use real, permitted sample exports to establish each mapping. The PDF supplies no sample payload for either external format.

1. Parse the source version and validate IDs, units, legal rolls, and ownership references against the intended patch.
2. Report unsupported fields and ambiguities before merging a partial build. Keep unrelated items intact.
3. Round-trip a representative build through each format. Compare representable values, owner links, duplicate copies, and percentages. Reject malformed records without a partial write.

Generate TypeScript with `ts-rs` into `packages/shared-types/`. Check generated changes alongside Rust types, Convex validators, browser importers, and fixtures.
