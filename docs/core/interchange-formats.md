# Account JSON interchange

Use **Wuthering Tools account backup v11 in both directions** and **Tacet Lab account backup v7**. The account files preserve two inventory copies and link the worn one by ID. A Tools restore replaces the entire workspace. Offer it as a new-workspace backup only and warn before download. Never tell a player to restore it over unrelated builds.

These are app-to-app-file probes on 2026-12-27, before CORE-15/16. They establish the wire formats. A WOS converter still needs its own live acceptance test. [Synthetic files and permissions](../../crates/wuwa-schema/tests/interchange/README.md) · [WOS contract](account.md)

**Evidence** — E means observed in an export or changed-file replay, S means pinned Tools source, D means public documentation. “Not verified” means unsupported until a distinct probe proves the interpretation. Report every omitted section, unknown path, ambiguous link and unrepresentable WOS value. Reject an unknown version before decoding records. Validate the entire candidate before writing, including nested JSON, IDs, legal rolls, slots and references. A malformed record aborts the import.

## Patch lookup

Use the selected bundle's `patch` and `requiredWosSchemaVersion` for WOS. Neither app supplies the bundle revision. For each release pin both the external catalog and the bundle revision. Join **within each entity kind** by unique English label, ignoring case only, to `entities.<kind>[].entity.names.en` and take the row's `id`. Check Echo cost and membership in `sonataIds`. Require a unique reverse key for export. Review exceptions as explicit patch-specific aliases, never by stripping punctuation or guessing from array order.

Checked read-only against `dist/4.0.8-3/game-data.json` (patch `4.0`, WOS 1). The [Tools source](https://github.com/ryanbenson/wuthering-waves-optimizer/tree/b81e369a8afa52b2b4d21ef4c887b151c6db496d/src) is pinned independently of the live deployment. To repeat the audit, enumerate these key/name pairs and count keys with exactly one matching bundle row. Counts include the reviewed aliases below. They do not prove every build.

| Tools catalog under src (S) | Unique matches | Sample key → ID | Unresolved keys |
| --- | --- | --- | --- |
| `echoes/index.ts` mainEchoesData key/name | 250/252 | Hoartoise → 390070105 | FractsidusThruster, PhantomKronaclaw |
| `echoes/stats.ts` echoSetLabelMap | 39/39 | FreezingFrost → 1 | None |
| `characters/characters.ts` characterPickerRoster key/name | 67/67 | Aemeath → 1210 | None |
| `weapons/weapons.ts` weapon lists key/name | 128/128 | EmeraldOfGenesis → 21020015 | None |

Tools imports `Phantom: X` as the unique base Echo named X and exports the base key. Of 42 skins, 37 match directly. Four more use the exact base labels `Nightmare: Crownless`, `Nightmare: Inferno Rider`, `Twin Nova: Collapsar Blade` and `Twin Nova: Nebulous Cannon`. The bundle has only `Reminiscence: Kronaclaw` for Kronaclaw and no Fractsidus Thruster. Each Rover element has two rows with the same English name. The eight Rover keys map by ID, taken from `RoleBody` (`MaleM` or `FemaleM`) in the game’s `roleinfo` table, resource 4.0.8.

The nine weapon aliases use the exact labels `Sword#18`, `Broadblade#41`, `Rectifier#25`, `Pistols#26`, `Gauntlets#21D` and `Originite: Type I`, `II`, `III`, `V`. Require a unique bundle row for each alias.

Report the path, key and reason for each unresolved catalog key in `unsupported_fields`. Skip the affected inventory row, character with its equipped weapon, or weapon alone. Keep skipped IDs for duplicate and reference checks. Skipped Echoes and characters make ownership partial. Keep confirmed links and leave unclaimed owners unknown. References to absent records still abort import.

Tacet Lab (E) supplies the labels `Hoartoise` and `Freezing Frost` directly and the other two IDs as decimal strings. Check them against the same rows. Only these four correspondences were verified for `catalog-4.0`. The sample Echo allows Sonatas 5 and 1. The bundle's five-star cost-1 +25 row has ATK 18% and fixed HP 2,280. Only the variable stat is stored. The five-star roll tables allow flat ATK 30 and ATK 6.4% or 7.1%. Keep displayed percentage points, never fractions. Round only to the game's precision.

## Wuthering Tools

[Live app](https://www.wutheringtools.com/) on 2026-12-27, v3 UI, game 4.0 banner, backup version `"11"`. In a blank private workspace open Inventory → Add echo → Find → Hoartoise. Choose Freezing Frost, five stars and ATK% main. Set ATK and ATK% sliders to their minima (30 and 6.4). Duplicate the card. In Calculator → Aemeath → Echoes → Pick from inventory use the first copy in slot 1. Under Weapon equip Emerald of Genesis. Settings → Backup & Restore → Download .json gives `tools.json`.

Change both inventory `echoSubStatsValue2` numbers to 7.1, preserving the outer encoding (`tools-changed.json`). In the disposable workspace only, choose that file under Import & Overwrite → Overwrite from file. Download again after reload. **E** — character and inventory strings matched the changed input byte for byte, including both IDs and the slot. The initially null team section changed. Exclude it from equality.

[Backup reader](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/b81e369a8afa52b2b4d21ef4c887b151c6db496d/src/utils/settingsBackup.ts) and [build format](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/b81e369a8afa52b2b4d21ef4c887b151c6db496d/src/characters/buildExportImport.ts) (S) distinguish account state from one build. The latter misses the spare copy. [WutheringToolsScan v1](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/b81e369a8afa52b2b4d21ef4c887b151c6db496d/docs/wavescan-import.md) (D) is an Echo intake format, ignores level and cannot carry this weapon. Neither is the recommended account interchange.

Decode `data.inventory` and `data.character` once after parsing the envelope. Below, I is decoded inventory, Eo is `I.echoes[]`, C is decoded `character.characters[characterKey]`. WOS fields refer to the corresponding array element.

| External path | WOS and unit | Evidence and losses |
| --- | --- | --- |
| `meta.source`, `meta.version` | Format discriminator only | E/S — WutheringTools and string "11". No game patch. |
| `data.teamRotations` | Unsupported | E/S — null or serialized team state. |
| `Eo.echoId` | Local reference → Echo instanceId | E — opaque, not MonsterId. Allocate a UUID per copy and remap references. Never deduplicate by stats. |
| `Eo.echo, echoSet, type, rank` | echoId, sonataId, cost, rarity | E/S — catalog keys, cost units, stars. Rank is not level. No level field (D). |
| `Eo.stat` | mainStat.key only | E/S — ATK means atk_pct. No value or level. WOS requires a complete roll, so omit mainStat and report the known key separately. Never manufacture +25 or infer level from rolls. On export only the key survives. |
| `Eo.echoSubStatsTypeN, echoSubStatsValueN` | substats in N order, 1–5 | E — ATK_FLAT 30 points and ATK 6.4 percentage points. Null pair is empty. Reject half a pair. Empty positions lost. |
| `Eo.locked, trash, temp, ignoreFromOptimizer, favorite` | Unsupported for this probe | E — absent on first copy, false on second. True-state semantics not verified. Do not equate optimizer exclusion with discard. |
| `I.equipped[echoId][characterKey]`, `C.echoes[0..4].echoId` | equippedBy, equippedSlot = index + 1 | E/S — reconcile both views. The sample's literal `"null"` key points at empty slot 4, not an item. Ignore only confirmed empty placeholders. In this complete inventory the unreferenced copy is unequipped (null). |
| `C.echoes[i].type, echo, rank, stat, echoSet, echoSubStatsTypeN, echoSubStatsValueN` | No second item | E — null placeholders even on linked slot 0. Read inventory by ID. Report inline data and treat equipment as partial. |
| `C.mainEcho.echo, rank` | Redundant name and stars | E — cannot identify a copy. Report disagreements and use slot 0. |
| `character.characters` map key, `C.weapon` | resonatorId, weaponId and weapon.equippedBy | E — one equipped weapon per owner. Allocate weapon UUID. No spare weapon inventory or explicit default level/rank here. |
| `C.characterLevel, talents` | Progression not verified | S — [shared fields](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/b81e369a8afa52b2b4d21ef4c887b151c6db496d/src/characters/buildFields.ts), absent here. Leave level, ascension, chain, Forte, nodes and weapon progression unknown. |
| `C.builds[]` including id, name, timestamps, echoes and mainEcho, `activeBuildId, activeStance, echoSetBonus.*, weaponPassives.*` | Unsupported | E/S — use live C. Its saved default build had empty slots. |
| `character.activeCharacter, favoriteCharacters`, `I.echoPresets, equippedPresets` | Unsupported | E — UI and preset state. |

[S — inventory store](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/b81e369a8afa52b2b4d21ef4c887b151c6db496d/src/stores/inventory.js) merges owner entries per ID. If several characters claim one copy, report all candidates and leave owner and slot unknown, without cloning. Likewise report conflicting views. Never interpret a missing partial view as unequipped.

[S — stat labels](https://github.com/ryanbenson/wuthering-waves-optimizer/blob/b81e369a8afa52b2b4d21ef4c887b151c6db496d/src/echoes/stats.ts) give HP/ATK/DEF with `_FLAT` → corresponding lowercase flat key, bare → `*_pct`. CritRate, CritDMG, EnergyRegen and HealingBonus → crit_rate, crit_dmg, energy_regen and healing_bonus. BasicAttack, HeavyAttack, ResonanceSkill and ResonanceLiberation with suffix DMGBonus → basic_dmg, heavy_dmg, skill_dmg and liberation_dmg. The six element names → lowercase element plus `_dmg`. All except flat use percentage points. Reject keys illegal for the roll position, including EchoDMGBonus without a WOS key.

## Tacet Lab

[Live app](https://dj12421.github.io/Tacet-Lab/) on 2026-12-27, site `4.0.3+f357bbf`. Evidence below is **E only**, from manual UI and downloaded backups.

1. In a blank private workspace choose Scanner → Enter manually → Hoartoise, Freezing Frost, five stars, +25, ATK% main. Add ATK 30 and DEF% 8.1. Approve & save. Repeat with Aemeath selected as owner. Export → Download backup.
2. Change both second rolls to `atkPercent` 6.4 (`tacet-changed.json`). Import → Tacet Lab backup → Choose file → Update matches / skip dupes. Uncheck New build for Aemeath. Apply with all delete options off. Two updates, zero removals. Download again (`tacet.json`). Both distinct IDs, ownership and rolls survived. Source became import.
3. Weapons → Choose weapon → Emerald of Genesis → Unequipped → Aemeath. Download `tacet-equipped.json`. Edit only rank 1 to 2 (`tacet-r2.json`). Repeat the import. One update, three duplicates skipped, zero removals. UI showed R2. Download matched the changed file except exportedAt.

| External path | WOS and unit | Evidence and losses |
| --- | --- | --- |
| `schemaVersion, gameDataVersion, exportedAt` | Check 7 and catalog-4.0, ignore UTC timestamp | E — separate from WOS versions. |
| `echoes[].id, name, sonata` | instanceId, echoId, sonataId | E — UUID reference and English names. Preserve distinct copies. |
| `echoes[].cost, rarity, level` | cost, rarity, level | E — 1 cost, 5 stars, +25. |
| `echoes[].mainStat, subStats[]` | mainStat, substats | E — key/value pairs. atk → atk_flat points, atkPercent → atk_pct and defPercent → def_pct in percentage points. Other spellings not verified. |
| `echoes[].locked, excluded` | locked boolean, excluded unsupported | E — lock control false. Exclusion alone does not establish discarded. |
| `echoes[].equippedBy, equippedByName` | equippedBy via characters[].id → catalogId | E — UUID and redundant label. Both absent and absent from loadouts means unequipped in this full backup. |
| `characters[].id, catalogId, level, sequence` | local join, resonatorId, level, resonanceChain | E — decimal catalog string, level 1, sequence 0. No ascension or node flags. |
| `characters[].skillLevels, locked, favorite` | Unsupported | E — five ones cannot prove Forte order. Character flags have no destination. |
| `weapons[].id, catalogId, level, rank, equippedBy` | instanceId, weaponId, level, rank, equippedBy | E — UUID, decimal string, level 1, refinement 1→2, owner UUID join. Ascension absent. |
| `equippedLoadouts[].characterId, weaponId, echoIds[]` | Cross-check owner references by UUID | E — empty weapon string before equip. One Echo reference proves membership only. Slot order and holes not verified, omit equippedSlot. Report conflicts. |
| `equippedLoadouts[].id, updatedAt`, item and character `createdAt`, Echo `source`, weapon `locked` | Unsupported | E — local metadata and flags. |
| `builds, theorycraftBuilds, teams, settings.*` | Unsupported entire sections | E — no active ownership inferred from saved builds. Never carry display name, UID or preferences into WOS. |

In either direction report missing identity continuity, fingerprint, flags, slots and progression whenever the destination cannot express them. Preserve unknown separately from explicit null. No evidence here for other schema versions, nonempty teams, or exporting unknown required fields. Do not fill them from calculator defaults.
