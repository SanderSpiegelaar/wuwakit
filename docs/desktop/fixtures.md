# Record and label scanner fixtures

[Project guide](../README.md) · [Watch Mode](scanner.md) · PDF pages 12 to 18

Capture lossless media on Windows. Replay it on macOS while tuning recognition. Start with the Echo Bag stills and label 10 to 15 representative images. The HDR pass can wait for a native WGC frame dumper.

## Prepare the recording

1. Turn Windows HDR off for items 1 through 12. Use English game text, crisp UI rendering, and native 16:9 resolution such as 2560×1440 or 1920×1080.
2. In OBS, select the Wuthering Waves window with **Window Capture** and Windows Graphics Capture. Page 14 lists **Game Capture** first. This guide uses its WGC alternative to match the planned scanner. Park the cursor away from the details panel unless testing an obstruction.
3. Match both canvas and output resolution to the game. Set 60 FPS. Save native RGB PNG stills. Avoid rescaling, JPEG, and 4:2:0 video because small decimal points and icons matter.
4. For clips, use full range I444, MKV, x264, CRF 0, and the ultrafast preset. If frames drop, try RGB lossless UTVideo in AVI. Record the actual format.
5. Choose a local recording folder such as `C:\wuwa-fixtures\`. Bind unused keys for **Screenshot Output** and **Start/Stop Recording**, such as F9 and F10. Check a test PNG's dimensions before continuing.

Keep raw captures private. Check for UIDs, player names, chat, and notifications before sharing a fixture. Preserve the pixels under test in any sanitized copy. Use upgrades the player already intends to make.

## Capture checklist

### 1. Echo costs and levels

Open **Backpack > Echoes**. Save one PNG per listed level, six in total, with a name such as `echo_3c_lv10.png`. Pick tuned examples with the indicated visible substats.

| Cost | Level | Visible substats |
| --- | --- | --- |
| 1 | +0 | 0. Expect an empty list. |
| 3 | +5, +10 | 1, 2 |
| 4 | +15, +20, +25 | 3, 4, 5 |

Include purple and gold rarity borders if available.

### 2. Owners and flags

Capture two or three different owner portraits, an unequipped item, a locked item, and one already marked for discard. Use names such as `echo_equipped_verina.png`, `echo_unequipped.png`, `echo_locked.png`, and `echo_discarded.png`. Check each flag independently.

### 3. Difficult text

Choose four to six +25 pieces covering flat and percentage ATK, HP, or DEF together. Include Energy Regen and the long Liberation, Skill, Basic Attack, and Heavy Attack damage labels. Collect decimals and lookalike digits such as 6, 8, 9, 0, and 1. Save as `echo_ocr_flat_vs_pct.png` and `echo_ocr_digits_01.png`, for example.

### 4. Art and Sonata variants

Capture one or two Phantom variants, two or three current-patch Sonata badges, and the same monster with different Sonatas where available. Use `echo_phantom_01.png` and `echo_dual_sonata_a.png` with a matching `_b` image. Check that the monster ID stays stable while the Sonata ID changes.

### 5. Tuning stills

Open **Upgrade** on a +0 gold Echo. Capture the panel before leveling, after revealing rolls at +5 or +10, and in the separate Tune tab or result modal. Use `tune_screen_lv0.png`, `tune_screen_lv10_after.png`, and `tune_modal_result.png`. Check each panel's own anchor positions.

### 6. Tuning clip

Record one Echo in five-level steps. Pause two seconds after each reveal. Stop at +15 if the player has no reason to continue. Name the clip for the actual range, such as `clip_tuning_0_to_25.mkv`. Expect one settled update per step and no transient verdict during a flash.

### 7. Resonator screens

Choose an S0 Resonator and one at S1 or above. Capture **Attributes**, **Forte**, **Resonance Chain**, and the equipped **Echoes** view for both. Label which Echo is in the main slot. Include mixed skill levels, locked and unlocked minor nodes, and a low or maxed tree. Label the character and tab, as in `char_mortefi_chain_s6.png`.

### 8. Weapons

Capture four or five inventory details. Include an equipped five-star R1, an equipped four-star R5, and an unequipped weapon below max ascension. Use names such as `weapon_4star_r2_unequipped.png`. Verify rank, level cap, and owner independently.

### 9. Negative and obstructed frames

Capture the open world, pause menu, a cursor over a substat, a filter or confirmation popup, and Echo Merge or Data Bank. Put them in `negative/`. Expect unknown screens or a skipped read. No case may commit corrupt data.

### 10. Steady browsing

Record `clip_bag_steady_20s.mkv`. Visit 15 to 20 items for about one second each. Midway, revisit an item from five seconds earlier. Record the expected unique count and check for duplicate observations.

### 11. Rapid browsing

Record `clip_bag_spam_10s.mkv`. Click three or four items per second, scroll both ways, and switch between Weapons, Echoes, and Materials. Rest on a final Echo for two seconds. Expect no mixed records and one correct final piece.

### 12. Aspect ratios

Switch to windowed mode and match OBS to each new size. Take three or four Echo Bag PNGs at 1920×1080, 1920×1200 or 1680×1050, and 2560×1080 or 1920×810. Group by resolution and ratio.

If 21:9 is missing from the menu, page 17 suggests a manual workaround for the player. Keep game configuration edits out of the scanner.

1. Close the game. Locate `Client\Saved\Config\WindowsNoEditor\GameUserSettings.ini` under the install folder. The standalone example starts at `Wuthering Waves\Wuthering Waves Game\`. The Steam example starts at `Steam\steamapps\common\Wuthering Waves\`.
2. Save the original settings. Set `FullscreenMode=2`, `ResolutionSizeX=2560`, and `ResolutionSizeY=1080`. For a smaller display, try 1920 and 810.
3. Relaunch the game, confirm the actual window dimensions, and match the OBS output. Capture the PNGs. Close the game and restore the original settings.

Record unavailable sizes as coverage gaps. Add a 32:9 sample before claiming that target works.

### 13. Matched HDR pairs

1. Pick three Echoes with distinct Sonata colors, ideally one per cost. Save `pair_01_sdr.png` through `pair_03_sdr.png` with HDR off.
2. Enable HDR and revisit those exact items with the same window size and layout. Use WGC to save the raw RGBA16F scRGB surface as OpenEXR, such as `pair_01_hdr.exr`. An encoded OBS HDR video tests a different conversion.
3. Capture two or three more EXRs on tuning and Resonator screens. After tone mapping, compare icon hashes, matched IDs, and OCR strings with SDR. Investigate mismatches before changing recognition thresholds.

### 14. Damage values

For the Phase 1 team, capture the Attributes, Forte, Echoes, and weapon screens that define each build. Then record single hits on one enemy with a known level: at least one non-crit and one crit per damage type used in the scenario. Note the skill, active buffs, the enemy's name, level, and Defense Level, and the displayed whole number. These values test [combat math](../core/optimizer.md#combat-math), not OCR.

## Label and replay

Keep small, approved PNGs under `fixtures/golden/<resolution>_<ratio>_sdr/` and negative frames under `fixtures/golden/negative/`. The thread suggests 30 to 50 stills under 40 MB, but 31 stills at 3840×2160 already take 169 MB. Record new ones at 2560×1440 and settle [their storage](../tickets/vision.md) before adding the next batch. Keep clips in `fixtures/heavy/clips/` and pairs in `fixtures/heavy/hdr_exr/`. Exclude heavy media from Git before copying it into the workspace.

For each golden PNG, read the screen by hand and save a sibling with the same stem and `.expected.json`. This example illustrates the PDF's label format. Replace every value with the observed value. Labels use visible names before lookup of numeric WOS IDs. They are a test format with snake case keys, separate from WOS JSON. For Rover the game shows the player's nickname, so write `"Rover"`. Order `minor_nodes` by [Forte column](../core/account.md#proposed-records).

```json
{
  "screen": "EchoBag",
  "echo_name": "Nightmare: Inferno Rider",
  "sonata": "Molten Rift",
  "cost": 4,
  "rarity": 5,
  "level": 25,
  "locked": true,
  "discarded": false,
  "equipped_by": "Anna",
  "main_stat": { "key": "crit_rate", "value": 22.0 },
  "substats": [
    { "key": "crit_dmg", "value": 15.0 },
    { "key": "crit_rate", "value": 7.5 },
    { "key": "atk_pct", "value": 8.6 },
    { "key": "energy_regen", "value": 10.0 },
    { "key": "atk_flat", "value": 40.0 }
  ]
}
```

Other screens use the same rule: `screen` plus the fields that [Watch Mode](scanner.md#recognized-screens) extracts. Leave out a field that is covered or unreadable. `screen` uses the [`ScreenState` names](scanner.md#recognized-screens). Add `"commit": false` when nothing may be saved. Values below are placeholders.

```json
{ "screen": "ResonatorForte", "resonator": "Mortefi", "forte": { "normal": 1, "skill": 6, "circuit": 6, "liberation": 8, "intro": 1 }, "inherent_skills": [true, false], "minor_nodes": [true, true, false, false, false, false, false, false] }
{ "screen": "ResonatorChain", "resonator": "Mortefi", "sequence": 3 }
{ "screen": "ResonatorAttributes", "resonator": "Mortefi", "level": 80, "ascension": 5, "stats": [{ "key": "hp_flat", "value": 14753 }] }
{ "screen": "WeaponInventory", "weapon_name": "<name>", "level": 70, "ascension": 5, "rank": 2, "equipped_by": null }
{ "screen": "ResonatorEchoes", "resonator": "Mortefi", "slot": 1, "echo_name": "<name>" }
{ "screen": "EchoBag", "commit": false }
{ "screen": "Unknown", "commit": false }
```

Upgrade and tune screens use the Echo label. In a tuning clip, each level-up and each tune result is its own commit. A clip gets a sibling with the ordered labels it should commit: `{ "commits": [ ... ], "unique_count": 17 }`.

Run `just verify-vision` against the labeled stills. Replay the clips for event order, deduplication, and flicker. Report missing heavy fixtures separately from passing cases.
