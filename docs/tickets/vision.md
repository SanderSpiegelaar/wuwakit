# Vision tickets

`crates/wuwa-vision` turns a captured frame into accepted observations: capture, normalization, anchors, icon hashes, OCR, validation, stability, and the fixture suite. It draws no HUD and stores nothing. The desktop area owns both. Guides: [Watch Mode](../desktop/scanner.md), [fixtures](../desktop/fixtures.md), [scanner manifest](../backend/game-data.md#scanner-manifest).

The crate has only a doc comment in `src/lib.rs` and an empty `debug-artifacts` feature. `just verify-vision` and `just verify-win-compile` already exist in the `justfile`.

| ID | Title | Phase | Size (S/M/L) | Needs |
| --- | --- | --- | --- | --- |
| VIS-01 | Organize the first recordings | 1 | M | none |
| VIS-02 | Record the damage values (Owner action) | 1 | M | DATA-10 |
| VIS-03 | Load frames and labels in a fixture suite | 2 | M | VIS-01 |
| VIS-04 | Complete fixture items 1 to 11 (Owner action) | 2 | M | VIS-01 |
| VIS-05 | Research: choose the OCR model and runtime setup | 2 | M | VIS-03 |
| VIS-06 | Capture the game window on Windows in SDR | 2 | L | VIS-03, PLAT-02 |
| VIS-07 | Classify screens and anchor the Echo Bag panel | 2 | L | VIS-03 |
| VIS-08 | Read text lines with verified local models | 2 | M | VIS-05 |
| VIS-09 | Build the icon-hash binary | 2 | M | VIS-03 |
| VIS-10 | Load the manifest and identify icons | 2 | L | VIS-07, VIS-09, CORE-09, DATA-15 |
| VIS-11 | Read a complete Echo Bag record | 2 | L | VIS-08, VIS-10, CORE-10 |
| VIS-12 | Validate readings against legal values | 2 | M | VIS-11, DATA-12 |
| VIS-13 | Read Upgrade, Tune, and result screens | 2 | M | VIS-12 |
| VIS-14 | Commit stable observations once | 2 | L | VIS-12, VIS-13 |
| VIS-15 | Replay clips in the fixture suite | 2 | M | VIS-04, VIS-14 |
| VIS-16 | Read weapon inventory | 2 | M | VIS-12 |
| VIS-17 | Read Resonator Attributes and Resonance Chain | 2 | M | VIS-12 |
| VIS-18 | Read Forte and Resonator Echoes | 2 | L | VIS-04, VIS-17 |
| VIS-19 | Meet the 20 ms frame budget | 2 | M | VIS-13, VIS-16, VIS-18 |
| VIS-20 | Capture the game window on Linux | 2 | L | VIS-06 |
| VIS-21 | Capture the game window on macOS | 2 | M | VIS-06 |
| VIS-22 | Capture HDR on Windows and dump EXR frames | 3 | M | VIS-06 |
| VIS-23 | Record aspect ratios and HDR pairs (Owner action) | 3 | M | VIS-22 |
| VIS-24 | Support 16:10, 21:9, and 32:9 | 3 | M | VIS-18, VIS-23 |
| VIS-25 | Normalize HDR frames to match SDR | 3 | L | VIS-19, VIS-23 |

## Recordings on December 26, 2026

31 PNGs (3840×2160, 8-bit RGB, no alpha, 176 MB) and three MKVs (104 MB) are in `fixtures/`. The PNGs and all 34 labels are on `main`. The clips are not in Git.

| Item | Present | Still missing or wrong |
| --- | --- | --- |
| 1 Costs and levels | All six files, and `echo_4star_lv0.png` with a purple border, a scrolled tab bar and stacked tiles | `echo_3c_lv10.png` shows +11 |
| 2 Owners and flags | Several owners, locked, discarded | Nothing |
| 3 Difficult text | Four +25 pieces | Nothing |
| 4 Art and Sonata | Four +0 or +5 pieces of one Sonata | Phantom variants, one monster with two Sonatas. `echo_sonata_40_thorns_1.png` selects the piece in `echo_3c_lv5.png`, but its grid is filtered to one Sonata, partly empty, and has "New" badges. |
| 5 Tuning stills | Upgrade at +0, at +10 before and after tuning, tuning result | Echo Tuning tab, level-up result |
| 6 Tuning clip | +0 to +25 with all five tunes | Lossy, see below |
| 7 Resonators | One S0 Overview, Forte, and Chain. One Forte with every node locked. One S6 Chain. | Echoes view, a full set for one Resonator at S1 or above, a mixed Forte tree, a Chain between S1 and S5 |
| 8 Weapons | 5-star R1 equipped, 4-star R5 equipped, 4-star R5 unequipped at 1/20 | One or two more, including one below its level cap after ascension |
| 9 Negative and obstructed | None | All |
| 10 Steady browsing | 24 s, 13 pieces | Lossy, fewer than 15 pieces, no revisit seen at two frames per second |
| 11 Rapid browsing | 24 s of clicking and scrolling in Echoes | Lossy, no switch to Weapons or Materials, no two-second rest on the last piece |
| 12 to 14 | None | Aspect ratios, HDR pairs, damage values |

The clips are x264 at a constant 6,000 kbps, 4:4:4, limited range. The [guide](../desktop/fixtures.md#prepare-the-recording) asks for CRF 0 and full range. Use the present clips for event order only, never to judge OCR.

### What the screens show

These facts affect several tickets.

- The panels are translucent over a moving background. Two frames of an unchanged panel are never pixel-equal.
- Every frame shows the account's user ID at the bottom right. For Rover, "Equipped by" shows the player's nickname instead of a Resonator name.
- Long substat labels wrap to a second line, so rows have two heights.
- The second stat row is the fixed main stat. It is [derived, not scanned](../core/account.md#echo-limits).
- Upgrade and Tune show the Echo name, level, stats, lock, and discard. They show no Sonata, cost, or owner. The tuning result shows only the new substats.
- With EXP material selected, Upgrade shows a preview such as `+5 > +10` with future main stats.
- Forte and Resonance Chain show no name. Only the highlighted portrait in the right-hand list identifies the Resonator.
- The header of the Attributes screen reads "Overview".
- The Echo Bag shows "Owned: N" on +0 pieces. Pieces at +5 or higher do not show it.

## VIS-01 · Organize the first recordings
**Phase** 1 · **Size** M · **Needs** none
**Goal.** No clip can enter Git by accident, and the stills sit in the [documented layout](../desktop/fixtures.md#label-and-replay). The 31 PNGs and their labels are already on `main`. The owner accepts that they show the player ID, because the repository is private.
**Do.**
- Move the clips to `fixtures/heavy/clips/`, which Git ignores. They exist only on the owner's computer, so ask for a backup first.
- Move each PNG with its `.expected.json` to `fixtures/golden/3840x2160_16x9_sdr/`.
- Rename: `echo_3c_lv10` to `echo_3c_lv11`, `clip_bag_spam_10s` to `clip_bag_spam_24s`, `clip_bag_steady_20s` to `clip_bag_steady_24s`, `char_augusta_overview` to `char_augusta_attributes`. `echo_unequipped` was deleted as a duplicate of `echo_discarded`. Keep `echo_sonata_40_thorns_1`: its grid differs.
- Install Git LFS and track `fixtures/golden/**/*.png` in `.gitattributes` before moving any still, so that the moved files go to LFS. The older copies stay in the Git history. The owner confirmed this on December 26, 2026.
- GitHub Free [includes 10 GiB of LFS storage and 10 GiB of bandwidth a month](https://docs.github.com/en/billing/concepts/product-billing/git-lfs), about 60 uncached downloads of this set. In CI, fetch LFS files only in the vision job, and cache them.

**Done when.**
- `git status --porcelain fixtures` lists no MKV.
- Every golden PNG has a label with the same stem. Echo Bag labels name the Sonata, which only four do now, and Forte and Chain labels name the Resonator.
- A fresh clone with Git LFS gets readable PNGs, and `git lfs ls-files` lists every golden PNG.

**Not included.** Uploading the clips anywhere.

## VIS-02 · Record the damage values (Owner action)
**Phase** 1 · **Size** M · **Needs** DATA-10
**Goal.** The formula tests have real numbers for Augusta, Mortefi, and Verina.
**Do.**
- Follow [item 14](../desktop/fixtures.md#14-damage-values): build screens, then single hits on one enemy of known level, with a non-crit and a crit per damage type in the scenario.
- Get the list of hits from the scenario content (DATA-10) before recording.
- Store the stills in `fixtures/golden/damage/`, with one JSON file listing skill, buffs, enemy, level, crit, and displayed number per hit. Agree on its shape with SOLV-06.

**Done when.**
- Each damage type in the scenario has at least two hits recorded, one of them a crit.
- Each hit's build can be read from the stored screens.

**Not included.** OCR of damage numbers.

## VIS-03 · Load frames and labels in a fixture suite
**Phase** 2 · **Size** M · **Needs** VIS-01
**Goal.** `just verify-vision` replays every labelled still offline on all three systems. Later tickets only add recognition.
**Do.**
- `frame.rs`: owned frame with size, stride, pixel format, color encoding, and a monotonic timestamp. Offer an SDR RGB8 view. Live capture and PNG files produce the same type.
- `tests/golden.rs`: find PNG and label pairs, parse the [label format](../desktop/fixtures.md#label-and-replay), and compare only the fields a label contains.
- Keep the label types in the test code. Labels use snake case and visible names, separate from WOS JSON.
- With `debug-artifacts`, write annotated images to `target/vision-debug/<case>.png`.
- List screens without a recognizer as pending, and missing heavy media as missing. Never count either as passed.

**Done when.**
- `just verify-vision` parses every golden label and prints passed, pending, and missing counts.
- A label with an unknown key or `ScreenState` name fails the test with its path.
- Unit tests cover BGRA input and a stride wider than the row.

## VIS-04 · Complete fixture items 1 to 11 (Owner action)
**Phase** 2 · **Size** M · **Needs** VIS-01
**Goal.** The Phase 2 screens and failure cases have recordings.
**Do.**
- Check the OBS output settings first. Set rate control to CRF 0 and full color range. Record ten seconds and confirm with `ffprobe` that the bitrate is far above 6,000 kbps.
- Record everything under "Still missing or wrong" in the table above, for items 1 to 11.
- Stills, most useful first: negative and obstructed frames, Resonator Echoes view, Echo Tuning tab, a mixed Forte tree, one monster with two Sonatas, Phantom variants, a purple Echo, extra weapons.
- Include one lossless still of an Upgrade preview (`+5 > +10`) and one of the "Upgraded" result.
- Re-record all three clips. The tuning clip needs an Echo the player wants to level anyway.
- Move and label the files as in VIS-01. Prefer 2560×1440 for new stills: a sample scaled to that size was 3.3 MB instead of 5.9 MB.

**Done when.**
- Items 1 to 11 have no open entry in the table, or the gap is recorded as unavailable.
- Each clip has a label with ordered `commits` and `unique_count`.

## VIS-05 · Research: choose the OCR model and runtime setup
**Phase** 2 · **Size** M · **Needs** VIS-03
**Goal.** Decide which model reads the game font well enough and fast enough on CPU. This is the largest unknown in the area.
**Do.**
- **Question.** PP-OCRv4 or v5 mobile, English or multilingual recognition, quantized or not?
- **Method.** Cut text rows by hand from the golden stills. Run each candidate through `ort`. Compare exact-match rate for names, labels, and values, and time per row. Count errors in decimals, percent signs, and 6, 8, 9, 0, and 1 separately.
- Check whether a detection model is needed. Anchored rows may need recognition only.
- `ort` has no stable 2.x release: the newest is 2.0.0-rc.15 for ONNX Runtime 1.31. Pin it exactly and confirm it builds on Windows, macOS, and Linux.
- Record each model's source, licence, size, and SHA-256. PaddlePaddle publishes [an English v5 mobile model](https://huggingface.co/paddlepaddle/en_pp-ocrv5_mobile_rec). Its licence and a quantized ONNX file from the same source were not confirmed during planning.

**Done when.**
- A table in the pull request compares the candidates on the same rows and names the CPU.
- One model is chosen, with the licence that allows redistribution through R2.
- A test in CI loads the model and reads one row on each system.

**Unblocks.** VIS-08, and the `models[]` entry in DATA-16.

## VIS-06 · Capture the game window on Windows in SDR
**Phase** 2 · **Size** L · **Needs** VIS-03, PLAT-02
**Goal.** On Windows 10 and 11 the scanner receives SDR frames of the selected game window.
**Do.**
- `capture/mod.rs`: list windows, start, stop, and receive frames or a suspended state with a reason. Keep only the newest frame.
- Compare `pinray` 0.2.9 and `windows-capture` 2.0.1 for SDR. HDR needs `windows-capture` for `Rgba16F` in either case, so one crate on Windows is preferable if both work.
- Use Windows Graphics Capture of the window, not display duplication. Hide the cursor from the capture if the API allows it.
- Report minimize, close, resize, and permission loss as events. The caller hides stale advice on suspension.
- Windows may send no frame while the picture is unchanged. Expose that as "no new frame", not an error.

**Done when.**
- `just verify-win-compile` passes.
- **Owner action:** on a real Windows PC, an example program saves correct frames for DX11 and DX12, windowed and fullscreen. Record the OS, graphics mode, and result.
- Minimizing and closing the game suspends capture, and restoring it resumes.

**Not included.** HDR (VIS-22) and the source picker (DESK-07).

## VIS-07 · Classify screens and anchor the Echo Bag panel
**Phase** 2 · **Size** L · **Needs** VIS-03
**Goal.** Every frame gets a `ScreenState`, and an Echo Bag frame gets boxes for each field.
**Do.**
- `screen.rs`: all [`ScreenState` values](../desktop/scanner.md#recognized-screens). Classify from the header icon and the active tab in the left bar, then confirm with a second landmark.
- `anchors.rs`: locate landmarks relative to the detected panel edge and scale from their size. No fixed pixel positions.
- Echo Bag boxes: name, level, Sonata emblem, cost, discard and lock buttons, rarity line, stat rows, owner line, selected tile.
- Find stat rows by their value column, so wrapped labels stay one row. Stop at the "Echo Skill" divider.
- Return obstructed when a popup or the cursor covers a field. Return `Unknown` when the landmarks disagree.
- Draw all boxes in the debug image.

**Done when.**
- All golden stills classify correctly, and all Echo Bag boxes in the debug images contain their field.
- Stills scaled to 1920×1080 and 2560×1440 in the test give the same result.
- Frames in `fixtures/golden/negative/` return `Unknown` or obstructed once VIS-04 delivers them.

## VIS-08 · Read text lines with verified local models
**Phase** 2 · **Size** M · **Needs** VIS-05
**Goal.** Given a text box, the crate returns text and confidence with no network access after the first download.
**Do.**
- `ocr.rs`: one loaded session, reused buffers, input scaling and normalization for the chosen model, and decoding with per-character confidence.
- Load the model from a path plus an expected SHA-256. Refuse a file with another hash.
- `model_store.rs`: download to a temporary file, check the hash, then rename. An interrupted download leaves the previous model usable.
- Read CPU only here. VIS-19 tests other providers.

**Done when.**
- The rows from VIS-05 give the same text as in the research.
- Tests cover a wrong hash, an interrupted download, and an offline start with a cached model.

**Not included.** Text detection, unless VIS-05 shows it is needed.

## VIS-09 · Build the icon-hash binary
**Phase** 2 · **Size** M · **Needs** VIS-03
**Goal.** Ingestion and the scanner compute icon hashes with the same code.
**Do.**
- `hash.rs`: DCT perceptual hash with a named algorithm and version. Define crop, alpha handling, resize filter, and bit order, because each of them changes the hash.
- `src/bin/icon-hash.rs`: read a folder of WebP or PNG icons, write sorted JSON with asset key, hash, `hashAlgorithm`, and version. Exit with an error on an unreadable icon.
- Compare `image_hasher` 4.0.2 with a small own implementation. Prefer the crate if its output is stable across versions and systems.
- Report pairs of icons whose hashes are too close to tell apart.

**Done when.**
- The same input gives byte-identical JSON on all three systems in CI.
- A golden hash test fails if the algorithm changes without a version change.
- `scripts/ingest` can call the binary with a documented command.

**Not included.** Downloading or publishing icons (DATA-16).

## VIS-10 · Load the manifest and identify icons
**Phase** 2 · **Size** L · **Needs** VIS-07, VIS-09, CORE-09, DATA-15
**Goal.** Echo, Sonata, owner, lock, and discard are identified independently of each other.
**Do.**
- `manifest.rs`: load `scanner-manifest.json`, check its hash, and refuse an unknown `hashAlgorithm` or version. Keep the last working one.
- Match Echo art, Sonata emblem, and owner portrait separately. Return the best match with its distance to the second best, or unknown when they are close.
- Test which picture matches the published icons for Echoes: the art in the panel or the selected tile. The tile is cropped and has badges on it.
- Map Phantom art to the base Echo ID.
- Read lock and discard from the panel buttons. A red heart means discarded.
- Rover: identify the owner by portrait and attribute badge. Never use the nickname.
- DATA-16 publishes the manifest later. Until then, build it locally with VIS-09 from the DATA-15 icons. Commit hashes and IDs only, because the icons live in R2.

**Done when.**
- All golden Echo Bag stills give the labelled Sonata, owner, lock, and discard.
- The `_a` and `_b` Sonata stills give the same Echo ID and different Sonata IDs. Phantom stills give the base ID.
- An icon missing from the manifest returns unknown, not the nearest match.

## VIS-11 · Read a complete Echo Bag record
**Phase** 2 · **Size** L · **Needs** VIS-08, VIS-10, CORE-10
**Goal.** One Echo Bag frame becomes one observation with only the fields that were read.
**Do.**
- `screens/echo_bag.rs`: name, rarity, cost, level, main stat, substats, owner, lock, discard, as in the [screen table](../desktop/scanner.md#recognized-screens).
- Resolve the name to an Echo ID with the entity list in the game-data bundle, and check it against the art. If they disagree, defer the reading.
- Check the Sonata against the Echo's own `sonataIds` in the bundle. If it is not there, defer the reading. An icon without a template can [pass as a similar one](../desktop/icon-matching.md#acceptance-margins).
- Join wrapped labels before matching them to a stat key. ATK, HP, and DEF are flat or percentage depending on the percent sign, so a missing sign must be a retry.
- Skip the second stat row.
- Follow the [unknown-value rules](../core/account.md#unknown-values): `[]` only when the whole substat area was visible and empty, `equipped_by: null` only when the owner line is confirmed absent.
- Leave `equipped_slot` out. This screen does not show it.

**Done when.**
- All Echo Bag stills match their labels exactly.
- A still with one covered substat returns no complete record.

## VIS-12 · Validate readings against legal values
**Phase** 2 · **Size** M · **Needs** VIS-11, DATA-12
**Goal.** OCR noise can never become a legal-looking roll.
**Do.**
- `validate.rs`: snap a value only when it is close to exactly one legal tier for that stat and patch. Otherwise defer the reading.
- Check level against rarity, substat count against [open slots](../core/account.md#echo-limits), and repeated substat keys. Fewer substats than open slots is legal.
- Check the main stat value against the curve for cost, rarity, and level.
- Return why a reading was deferred, for the debug image.

**Done when.**
- Table tests cover an exact value, a dropped decimal point (`86%`), a value between two tiers, a repeated key, and too many substats.
- No golden still changes result because of snapping. Report any that does.

## VIS-13 · Read Upgrade, Tune, and result screens
**Phase** 2 · **Size** M · **Needs** VIS-12
**Goal.** Levelling and tuning give correct partial observations.
**Do.**
- Add anchors for `EchoUpgrade`, `EchoTune`, and `TuneResult`. Each has its own layout.
- Upgrade and Tune: name, level, main stat, revealed substats, lock, discard. Leave out Sonata, cost, and owner. The Tune tab also hides the level, so take it from the same session.
- Skip "To be Tuned", "Activate New Substat", and "Upgrade to +N to Tune" rows. They are empty slots, not stats.
- With a level preview on screen, read the left values only, or defer the frame. Never report the future level.
- `TuneResult`: the new substats only. It carries no Echo name, so it cannot create a record.
- Treat the "Upgraded" result as an obstructed `EchoUpgrade`. It commits nothing.

**Done when.**
- All tuning stills match their labels, including +10 with two untuned slots.
- A preview still gives the current level or nothing.

## VIS-14 · Commit stable observations once
**Phase** 2 · **Size** L · **Needs** VIS-12, VIS-13
**Goal.** A stream of frames becomes a short list of correct events for the desktop.
**Do.**
- `scanner.rs`: takes a frame or a timer tick with a timestamp, and returns events: observation, screen changed, suspended, session ended. It does no I/O and reads no clock, so tests control time.
- Start with two matching readings about 100 ms apart. Compare text and icon crops or the parsed result, not raw pixels, because the background moves.
- Use the tick when no new frame arrives.
- Suppress repeats of the current item. Revisiting an item sends the observation again, and the client's [matching rules](../core/account.md#identity-and-updates) decide whether it is a known copy.
- Emit session ended for the three cases in the identity rules: capture pause, a stable `Unknown`, and Upgrade or Tune closing without a stable final reading.
- Keep one Upgrade or Tune session across tab switches and result screens, so the client can keep the ID.

**Done when.**
- Tests with made-up sequences cover a flash, a scroll, a frame that mixes old and new fields, no new frames for two seconds, a revisit, and each session end.
- An obstructed or `Unknown` frame never emits an observation.

**Not included.** Matching to stored copies (CORE-11) and storage (DESK-04).

## VIS-15 · Replay clips in the fixture suite
**Phase** 2 · **Size** M · **Needs** VIS-04, VIS-14
**Goal.** The three clips prove event order, deduplication, and no flicker. This supports the "replay a scan offline" part of the [Phase 2 exit](../plan.md#implementation-order).
**Do.**
- Decode with the `ffmpeg` command in tests and feed frames with their real timestamps to the scanner. Do not add a video crate.
- Compare the ordered events with `commits` and `unique_count`.
- Report a missing clip or missing `ffmpeg` as missing, separate from passed.
- Tune the stability threshold on the rapid clip and record the values tried.

**Done when.**
- Tuning clip: one settled update per step, and none during a flash.
- Steady clip: the labelled unique count, with the revisit not counted twice.
- Rapid clip: no mixed record, and the last piece is correct.

## VIS-16 · Read weapon inventory
**Phase** 2 · **Size** M · **Needs** VIS-12
**Goal.** A weapon detail panel becomes one observation.
**Do.**
- Reuse the Echo Bag panel anchors. Read name, level, level cap, ascension stars, "Rank N", and owner.
- Resolve the weapon ID from the name and check it against the icon.
- Check that ascension and level cap agree. Defer when they do not.
- Ignore EXP items in the same grid. Their panel has no rank.

**Done when.**
- All weapon stills match their labels, including the unequipped one at 1/20.
- A Materials or EXP item panel commits nothing.

## VIS-17 · Read Resonator Attributes and Resonance Chain
**Phase** 2 · **Size** M · **Needs** VIS-12
**Goal.** Level, ascension, stat summary, and sequence are read for the right Resonator.
**Do.**
- Attributes: name, level, level cap, ascension stars, and the six summary stats. The header reads "Overview".
- Chain: count activated nodes from 0 to 6. Activated nodes are gold, others are grey.
- Identify the Resonator on Chain from the highlighted portrait in the right-hand list. If the highlight is unclear, commit nothing.
- Share the portrait code with VIS-18.

**Done when.**
- The Attributes still and both Chain stills (S0 and S6) match their labels.
- The S1 to S5 still from VIS-04 matches.

## VIS-18 · Read Forte and Resonator Echoes
**Phase** 2 · **Size** L · **Needs** VIS-04, VIS-17
**Goal.** Skill levels, node states, and equipped Echo slots are read.
**Do.**
- Forte: five skill levels, two Inherent Skills, and eight minor nodes in the [label order](../desktop/fixtures.md#label-and-replay). A padlock marks a locked node. Write down which node is which index, since the screen has no numbers.
- Resonator Echoes: the selected Echo's details, plus its slot from 1 to 5 with 1 as the main slot. No recording exists yet, so inspect the VIS-04 stills before designing anchors.
- Reuse the Echo reader and validation. Set both owner and slot in the same observation.

**Done when.**
- The all-unlocked, all-locked, and mixed Forte stills match their labels.
- Every Resonator Echoes still gives the labelled Echo and slot.

## VIS-19 · Meet the 20 ms frame budget
**Phase** 2 · **Size** M · **Needs** VIS-13, VIS-16, VIS-18
**Goal.** Normalize, locate, identify, and read take under 20 ms per frame at the 95th percentile, on CPU.
**Do.**
- Add a benchmark over the golden stills after warm-up. Print p50 and p95 per step and name the CPU. Report capture and stability wait separately.
- Fix the slowest step first. Skip OCR for a crop that has not changed since its last reading.
- Then test DirectML on Windows and CoreML on macOS through the `ort` features. Keep them only if they are clearly faster and give the same text.

**Done when.**
- The pull request shows p95 on a named CPU, below 20 ms, or states the gap and the slowest step.
- `just verify-vision` still passes with the same results.

## VIS-20 · Capture the game window on Linux
**Phase** 2 · **Size** L · **Needs** VIS-06
**Goal.** The same capture interface works through the desktop portal and PipeWire.
**Do.**
- Try `pinray` first, since it has a Linux backend and a restore token. Fall back to `ashpd` and the `pipewire` crate if it fails a check.
- Handle a denied or revoked permission as suspended.
- Keep the restore token so the player is not asked on every start.

**Done when.**
- **Owner action:** a real Wayland session and an XWayland game window both deliver correct frames. Record compositor, distribution, and result. List SteamOS as untested if no device is available.
- Denying permission suspends without a crash.

## VIS-21 · Capture the game window on macOS
**Phase** 2 · **Size** M · **Needs** VIS-06
**Goal.** The same capture interface works through ScreenCaptureKit.
**Do.**
- Try `pinray` first, then the `screencapturekit` crate.
- Handle missing Screen Recording permission as suspended, with a reason the desktop can show.

**Done when.**
- **Owner action:** a selected window delivers correct frames on the owner's Mac. Record the macOS version and result.
- Removing the permission suspends without a crash.

**Not included.** Input passthrough of the HUD (DESK-20).

## VIS-22 · Capture HDR on Windows and dump EXR frames
**Phase** 3 · **Size** M · **Needs** VIS-06
**Goal.** The scanner receives raw HDR frames, and the owner can save them as fixtures.
**Do.**
- Use `windows-capture` with `ColorFormat::Rgba16F`. Detect whether the window's display runs in HDR, and tag the frame's encoding.
- Add an example program that saves one raw frame as OpenEXR with the `exr` crate and one SDR frame as PNG, named as in [item 13](../desktop/fixtures.md#13-matched-hdr-pairs).
- Do no tone mapping in the dumper.

**Done when.**
- `just verify-win-compile` passes.
- A test writes and reads back an EXR with values above 1.0 unchanged.
- **Owner action:** one frame dumped on a real HDR display opens correctly.

## VIS-23 · Record aspect ratios and HDR pairs (Owner action)
**Phase** 3 · **Size** M · **Needs** VIS-22
**Goal.** Items [12](../desktop/fixtures.md#12-aspect-ratios) and [13](../desktop/fixtures.md#13-matched-hdr-pairs) are recorded and labelled.
**Do.**
- Three or four Echo Bag stills each at 16:9, 16:10, and 21:9, plus one tuning and one Resonator still per ratio.
- A 32:9 sample if the display allows it. Otherwise record the gap.
- Three SDR and HDR pairs of the same Echoes with different Sonata colors, plus two or three EXRs of tuning and Resonator screens.
- EXRs stay in `fixtures/heavy/hdr_exr/`.

**Done when.**
- Each ratio has its own golden folder with labels, or a recorded gap.
- Each pair shows the same item at the same window size.

## VIS-24 · Support 16:10, 21:9, and 32:9
**Phase** 3 · **Size** M · **Needs** VIS-18, VIS-23
**Goal.** All recognized screens work at every recorded aspect ratio.
**Do.**
- Run the suite on the new folders and fix anchors, not thresholds.
- Check whether the game moves panels to the screen edge or keeps them centered at each ratio.

**Done when.**
- All stills from VIS-23 match their labels, and the 16:9 and negative stills still pass.
- The supported ratios are listed in the crate documentation. 32:9 is listed only with a passing sample.

## VIS-25 · Normalize HDR frames to match SDR
**Phase** 3 · **Size** L · **Needs** VIS-19, VIS-23
**Goal.** An HDR frame gives the same IDs and text as its SDR pair.
**Do.**
- `normalize.rs`: detect SDR, linear scRGB in RGBA16F, or PQ10. Apply the right transfer conversion before tone mapping to SDR RGB8.
- Compare Reinhard and ACES on CPU, and `wgpu` only if the CPU version breaks the frame budget.
- Take the SDR white level into account. HDR game UI can be brighter than 1.0.
- Test PQ10 with a synthetic frame, since no planned recording uses it. Say so in the test name.

**Done when.**
- Each pair gives identical matched IDs and OCR text. Hashes may differ.
- The extra HDR frames match their labels.
- p95 with HDR input is reported with the VIS-19 benchmark.
- No recognition threshold was loosened for HDR.
