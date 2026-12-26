# Solver tickets

Covers `crates/wuwa-formulas`, `crates/wuwa-solver`, and the `crates/wuwa-wasm` bindings: combat math, build and team search, Echo tuning, farming, Convene pity, and the computed part of `AccountDiagnostic`. The guide is [Combat math and optimization](../core/optimizer.md). All three crates exist as scaffolding only. `wuwa-wasm` has one `add` function that the browser worker already calls.

| ID | Title | Phase | Size (S/M/L) | Needs |
| --- | --- | --- | --- | --- |
| SOLV-01 | Port the single-hit damage formula | 1 | M | none |
| SOLV-02 | Define the combat effect types | 1 | S | CORE-03 |
| SOLV-03 | Combine base, weapon, and Echo stats | 1 | M | SOLV-01, CORE-08 |
| SOLV-04 | Resolve conditional effects | 1 | M | SOLV-02, SOLV-03 |
| SOLV-05 | Support Augusta, Mortefi, and Verina | 1 | M | SOLV-04, DATA-08, DATA-09 |
| SOLV-06 | Match recorded in-game hits | 1 | M | SOLV-05, VIS-02 |
| SOLV-07 | Calculate scenario DPS and healer scores | 1 | M | SOLV-05, DATA-10 |
| SOLV-08 | Add healing, shields, Tune Break, and status damage | 1 | M | SOLV-01, DATA-11 |
| SOLV-09 | Search one Resonator's builds exhaustively | 1 | M | SOLV-07 |
| SOLV-10 | Make build search fast on a full bag | 1 | L | SOLV-09 |
| SOLV-11 | Calculate Echo tuning outcomes and costs | 1 | M | CORE-06, DATA-06 |
| SOLV-12 | Calculate the chance that tuning improves a build | 1 | L | SOLV-10, SOLV-11 |
| SOLV-13 | Expose evaluation, search, and tuning to the browser | 1 | L | SOLV-08, SOLV-12, CORE-05 |
| SOLV-14 | Check that native and WASM results match | 1 | M | SOLV-13 |
| SOLV-15 | Calculate Convene pity and guarantee | 2 | M | SOLV-13, CORE-04, DATA-14 |
| SOLV-16 | Support the second team | 3 | M | SOLV-06, DATA-19 |
| SOLV-17 | Assign gear to several teams without conflicts | 3 | M | SOLV-10, CORE-13 |
| SOLV-18 | Improve team assignments with branch-and-bound | 3 | L | SOLV-17 |
| SOLV-19 | Report bottlenecks per squad | 3 | S | SOLV-17 |
| SOLV-20 | Price upgrades in Waveplates | 3 | M | CORE-13, DATA-07, DATA-18 |
| SOLV-21 | Rank upgrades and fill a daily schedule | 3 | M | SOLV-17, SOLV-20 |
| SOLV-22 | Measure tuning time and fix the draw count | 3 | S | DESK-18 |
| SOLV-23 | Research the tuning verdict limits | 3 | M | SOLV-12, DESK-06 |
| SOLV-24 | Expose teams, farming, and converters to the browser | 3 | M | SOLV-15, SOLV-18, SOLV-19, SOLV-21, CORE-15, CORE-16 |
| SOLV-25 | Compute `AccountDiagnostic` | 4 | L | SOLV-24 |
| SOLV-26 | Rank Tacet Fields | 4, blocked | L | SOLV-21, DATA-20 |

**Critical path for Phase 1:** SOLV-01 → 03 → 04 → 05 → 07 → 09 → 10 → 12 → 13 → 14, with SOLV-06 as the exit check beside it. Ask the owner for the [damage recordings](../desktop/fixtures.md#14-damage-values) when SOLV-01 starts. They are the only proof that the math matches the game. SOLV-02 can start as soon as the bundle types exist, and DATA needs it before it can write the three kits.

## Rules for every ticket

- **Types.** Types that cross a crate or language boundary live in `wuwa-schema`. Run `just verify-schema` when one changes. Until the real bundle exists, use a small hand-written one in `crates/wuwa-formulas/tests/data/`.
- **Units.** Records hold displayed percentages, such as `8.6`. Convert to a multiplier once, when the solver input is built.
- **Unsupported mechanics.** Return a typed "unsupported" or "missing field" result. Never replace it with zero or a default.
- **Tests first.** Run `cargo nextest run -p <crate>` while working and `just verify-rust` once at the end.

### Reusing Wuthering Tools

Checked at commit `3f0ba84fa68385f545011fa40c25f399db400dae` of [wuthering-waves-optimizer](https://github.com/ryanbenson/wuthering-waves-optimizer) (GPL-3.0). `WT:` paths below are inside that repository. Every ported file needs the [header with source, commit, date, and change](../backend/game-data.md#reusing-gpl-code).

| Part | Decision |
| --- | --- |
| Formulas in `WT:packages/formulas/src/index.ts` | Port the math. Leave out string parsing, silent fallbacks, and per-skill special cases for other characters. |
| Formula, enemy DEF, and tuning odds tests | Port the cases that have known or closed-form answers. |
| Kits in `WT:src/characters/` | Use as a checklist of effects. Take values from the bundle. `Augusta/character.ts` lists DEF 233 at level 40+, between 442 and 576, which is probably an error. |
| Frame data: `WT:src/characters/*/frames.ts`, `WT:src/echoes/frames.ts`, `WT:tests/fixtures/frames/` | May be used, [with credit to WuwaLAB](../backend/game-data.md#verification-references). DATA-10 calculates scenario durations from it. The solver itself needs no timing engine. |
| Optimizer, stats engine, and workers | Write fresh. They depend on untyped app state and web workers. |
| Team combiner on branch `labs/team-optimizer`, commit `af622fe26a340b91c930062759bd2e4b124762cb` | Port the idea of the bound and its small tests. See SOLV-18. |

## SOLV-01 · Port the single-hit damage formula

**Phase** 1 · **Size** M · **Needs** none

**Goal.** `wuwa-formulas` calculates the non-crit, crit, and expected damage of one hit from final stats.

**Do.**

- Add a hit function that takes a named input struct. Port `calcHitDamage`, `getDefenseModifier`, `getEnemyDefense`, `getEnemyResistValue`, `calcCritDamage`, and `calcAvgDamage`.
- Keep these as separate factors: scaling stat, skill multiplier, DMG bonuses (added together), Deepen, total damage, DEF, and RES. Take enemy base DEF as an input ([guide](../backend/game-data.md#game-data-bundle)).
- Halve the part of a resistance reduction that goes below zero. Cap Crit Rate at 100% for expected damage only.
- Take multipliers as numbers, one per hit. The bundle stores hits separately, because the game displays them separately.
- Return an error for a non-finite input. The original turns it into 0.
- **Port:** the formulas and the cases in `WT:tests/calculator/calculator.test.ts` and `enemyDefenseLevel.test.ts`, including the Calcharo hit that shows 134 in the game.
- **Write fresh:** types and error handling.

**Done when.**

- The README example (2,000 ATK, 100% multiplier, 30% bonus, level 90 against 90, 10% RES) gives 1173.1, 2932.8, and 2052.9, each within 0.1.
- Tests cover resistance above, at, and below zero, 100% DEF ignore, Crit Rate above 100%, and NaN input.

## SOLV-02 · Define the combat effect types

**Phase** 1 · **Size** S · **Needs** CORE-03

**Goal.** The bundle can describe every conditional effect of the Phase 1 kits, weapons, and Sonatas. DATA can start filling it in.

**Do.**

- Add the effect type to `wuwa-schema`, in the list that CORE leaves open on each entity. The Phase 1 team needs these kinds:

| Effect | Example |
| --- | --- |
| Stat or DMG bonus, optionally per stack | Augusta's Crown of Wills: 15% Electro DMG per stack |
| Bonus to the damage of named skills | Mortefi's Harmonic Control: 25% on Fury Fugue |
| Increase of a skill's multiplier | Augusta S3: 25% on named skills |
| Deepen for one damage category or for all | Mortefi's Outro: 38% Heavy. Verina's Outro: 15% on all damage |
| Crit DMG on named hits | Mortefi S3: 30% on Marcato |
| Crit Rate above a limit turned into Crit DMG | Augusta S2 and S6 |
| Extra hits | Mortefi S1 and S5 |

- Give each effect an ID, a source (Resonance Chain, Inherent Skill, weapon rank, Sonata, main slot), a target (self, incoming Resonator, or team), a stack limit, and the default state from [guide](../backend/game-data.md#game-data-bundle).
- Add an `unsupported` kind with the in-game text, so DATA never has to force an effect into the wrong kind.
- Give each hit a damage category of its own.
- **Port:** nothing. **Write fresh:** the types. The effect lists in `WT:src/characters/` help to find missing kinds.

**Done when.**

- A test bundle holds one example per kind, and it validates and round-trips.
- `just verify-schema` passes, and DATA has reviewed the types.

## SOLV-03 · Combine base, weapon, and Echo stats

**Phase** 1 · **Size** M · **Needs** SOLV-01, CORE-08

**Goal.** One Resonator, weapon, and up to five Echoes give the stats shown on the Attributes screen.

**Do.**

- Add Resonator base stats by level and ascension, weapon base ATK and secondary stat, unlocked minor nodes, and Echo main stats and substats.
- Derive the [fixed second main stat](../core/account.md#echo-limits) from cost, rarity, and level.
- Apply percentage ATK, HP, and DEF to base values only, then add flat values.
- Count distinct base Echo IDs per Sonata and read the thresholds (1, 2, 3, or 5) from the bundle.
- Return a fixed-size stat array indexed by a small enum, so the search can add and subtract builds without allocating.
- **Port:** nothing. `WT:src/calculator/stats.ts` is useful only for checking the order of operations.
- **Write fresh:** all of it.

**Done when.**

- A hand-worked Augusta build with a weapon and five Echoes gives the expected ATK, HP, DEF, Crit Rate, Crit DMG, and ER.
- A duplicate Echo and a Phantom version of an equipped Echo do not raise the set count.
- Tests cover one Sonata per threshold type, fewer than five Echoes, and a level that is missing from the bundle.

**Not included.** Conditional effects.

## SOLV-04 · Resolve conditional effects

**Phase** 1 · **Size** M · **Needs** SOLV-02, SOLV-03

**Goal.** Kits, weapon passives, Sonatas, main-slot Echoes, and team buffs all apply through the effect types of SOLV-02.

**Do.**

- Apply an effect to a hit only when the scenario marks it active and its source is present. Unconditional effects always apply.
- Take the damage category from the hit, not from the button. Augusta's Resonance Liberation hits count as Heavy Attack damage, so Mortefi's Outro applies to them.
- Apply Crit Rate conversion after all other Crit Rate effects.
- List effects that were skipped or are unsupported in the result.
- **Port:** the step rounding in `computeCritOverflowBuffs` (`WT:src/calculator/stats.ts`).
- **Write fresh:** the resolver.

**Done when.**

- There is one test per effect kind, and one test each for stacks above the limit, a missing source, and an Outro buff on the wrong Resonator.
- Only the main-slot Echo gives its Echo Skill and main-slot bonus.
- An `unsupported` effect appears in the result and changes no number.

**Not included.** Simulating when a buff starts or ends. The scenario lists active buffs per hit.

## SOLV-05 · Support Augusta, Mortefi, and Verina

**Phase** 1 · **Size** M · **Needs** SOLV-04, DATA-08, DATA-09

**Goal.** Every damage effect in these three kits, at S0 to S6, is calculated or listed as unsupported.

**Do.**

- Make a checklist from the in-game text of skills, Outros, Inherent Skills, minor nodes, and Resonance Chains. Use `WT:src/characters/{Augusta,Mortefi,Verina}/` to find missing entries.
- Add a test per effect at the chain level that unlocks it. Send wrong bundle values back to DATA. Do not correct them in Rust.
- Include the signature and common weapons, and the Sonatas used by the three default scenarios.
- Separate "damage increased by" from "DMG Multiplier increased by" in the text. They are different factors in SOLV-01.
- **Port:** `WT:cypress/e2e/calculator/data/Augusta/data.ts` as an extra full-build comparison. Its numbers come from that calculator, not from the game. It has no such file for Mortefi or Verina.
- **Write fresh:** the per-kit tests.

**Done when.**

- `tests/kits/{augusta,mortefi,verina}.rs` cover S0 and S6, and every chain level that changes damage.
- The Augusta comparison agrees within 0.1%, or a comment explains each difference.
- A Resonator outside the supported list returns "unsupported Resonator".

## SOLV-06 · Match recorded in-game hits

**Phase** 1 · **Size** M · **Needs** SOLV-05, VIS-02

**Goal.** Calculated hits match the numbers the game displays.

**Do.**

- **Owner action:** record [fixture item 14](../desktop/fixtures.md#14-damage-values) for the three Resonators. Ask also for the enemy's name and Defense Level, and at least one hit with a partial buff stack.
- Agree on the JSON shape with VIS before the recording. Each case has: build, enemy, active effects with stacks, skill, hit number, crit or not, displayed value, and game patch.
- Compare every single hit. On a mismatch, print each factor.
- Find the cause of a mismatch in rounding, a missing buff, or the wrong factor. Do not raise the tolerance or add a correction factor.
- **Port:** nothing. **Write fresh:** the harness and cases.

**Done when.**

- `cargo nextest run -p wuwakit-formulas recorded_hits` passes, with every case within 1 point of the displayed number.
- The cases include one non-crit and one crit per damage type in each Resonator's scenario.
- Without the fixture, the test reports that it is missing. It does not count as a pass for the Phase 1 exit.

## SOLV-07 · Calculate scenario DPS and healer scores

**Phase** 1 · **Size** M · **Needs** SOLV-05, DATA-10

**Goal.** A build and a named scenario give one score: DPS, or a stat-weight score for a healer or buffer.

**Do.**

- Sum the expected damage of the ordered hits and divide by the scenario duration. Return damage per hit, per skill, and per Resonator too. The dashboard charts use it.
- Accept an override of the enemy level and resistances for a [chosen endgame stage](../core/optimizer.md#simultaneous-teams). Mark the result "stage buffs not calculated".
- Add the stat-weight score for Resonators whose default says so. The team total still counts DPS only.
- Take teammate buffs as described in [guide](../core/optimizer.md#single-character-search).
- Report a missing default as "unsupported Resonator" and an unknown reference as invalid data.
- **Port:** nothing. The scenario already contains the duration, so the timing engine (`WT:src/calculator/rotationTiming.ts`) is not needed.
- **Write fresh:** the evaluator.

**Done when.**

- A hand-worked three-hit example, written out in the test, gives the exact expected damage and DPS.
- Swapping in a stage with higher resistance lowers DPS by the hand-calculated amount.
- Verina is scored by weights, and her own damage still counts in the team total.

## SOLV-08 · Add healing, shields, Tune Break, and status damage

**Phase** 1 · **Size** M · **Needs** SOLV-01, DATA-11

**Goal.** The remaining mechanics in the guide have formulas, and each one states whether it was checked in the game.

**Do.**

- Add healing and shields with a flat part and a percentage of ATK, HP, or DEF.
- Add Tune Break, Tune Concord (ignores all DEF), Spectro Frazzle, Aero Erosion, Fusion Burst, Glacio Chafe, Electro Flare, and Glacio Bite.
- Read level constants and stack tables from the bundle. Return an error for a level that is not in the table. The original silently uses level 90.
- Mark each mechanic `verified` or `unverified`. Only recorded hits make it verified, so status damage starts unverified.
- **Port:** the matching functions in `WT:packages/formulas/src/index.ts` and their tests.
- **Write fresh:** table lookup and the verification label.

**Done when.**

- The ported test cases pass, including Verina's healing and Augusta's shield (650 + 5% of max HP).
- A level missing from the table returns an error.
- A scenario that uses an unverified mechanic says so in its result.

## SOLV-09 · Search one Resonator's builds exhaustively

**Phase** 1 · **Size** M · **Needs** SOLV-07

**Goal.** `wuwa-solver` finds the best weapon and Echoes for a small inventory by trying every legal build. This version is also the reference that later searches are tested against.

**Do.**

- Search weapon instances of the right type together with zero to five Echoes. Choose the main-slot Echo.
- Enforce the player's cost limit (starts at 12), ER floor, and Crit Rate floor. Allow every layout that fits, not only 4-3-3-1-1 and 4-4-1-1-1.
- Use `instance_id` to prevent double use. Support "must include" and "must exclude" lists, which tuning needs.
- Return the top builds, stat and DPS changes against the current build, and whether the full set was searched. On equal scores, prefer the build with the fewest moves, then the lowest IDs.
- Report missing snapshot fields instead of guessing.
- **Port:** test ideas from `WT:tests/calculator/optimizer.test.ts` for layouts and partial builds.
- **Write fresh:** the search.

**Done when.**

- Tests cover 3+2 Sonatas, two copies of one weapon, a lower cost limit, fewer than five Echoes, and floors that cannot be met.
- "Infeasible" appears only when the full set was searched.
- The same input in a different order gives the same result.

## SOLV-10 · Make build search fast on a full bag

**Phase** 1 · **Size** L · **Needs** SOLV-09

**Goal.** Search handles 3,000 Echoes and returns the same answer as the exhaustive version where that can be checked.

**Do.**

- Drop dominated Echoes by the [exact rule in the guide](../core/optimizer.md#single-character-search): at least five dominating items per Resonator in the search, counted after exclusions and again for each search. Never drop a required Echo.
- Prune with an upper bound built from the best remaining value of each stat. Check in a test that no supported effect lowers the score when a stat rises, because the bound depends on it.
- Split the work into steps with a fixed number of evaluations. Support progress, cancel, and resume without a clock or threads, so WASM can use the same code.
- Use Rayon on native builds only, behind `cfg(not(target_arch = "wasm32"))` in both the code and `Cargo.toml`.
- Do not allocate inside the inner loop. Use fixed arrays for the five slots.
- **Port:** nothing. **Write fresh:** all of it. Consider SIMD only if the measurement calls for it.

**Done when.**

- 200 seeded small inventories give the same best score as SOLV-09.
- Two equal Echoes both stay available, and a dominated Echo survives when fewer than five items dominate it.
- Running in steps, in one call, and with Rayon gives the same result.
- The pull request reports time and CPU for 500 and 3,000 Echoes. A search that stops early returns "nothing found within the shortlist" or "best within the shortlist".

## SOLV-11 · Calculate Echo tuning outcomes and costs

**Phase** 1 · **Size** M · **Needs** CORE-06, DATA-06

**Goal.** For any partly tuned Echo, the solver lists or samples the possible results with correct probabilities and costs.

**Do.**

- Provide _next tune_ and _full tuning_ by the [rules in the guide](../core/optimizer.md#echo-tuning). Exclude types already rolled.
- Enumerate up to two empty slots exactly. The order of rolls does not matter: every set of types has the same chance, multiplied by the tier chances.
- For three or more, draw 10,000 samples. Seed from the first eight bytes of the fingerprint. A small SplitMix64 generator is enough and avoids a dependency whose sampling could change between versions.
- Normalize the published tier weights to one.
- Calculate Tuners, Shell Credits, and Echo EXP still needed. Mark EXP as an estimate, because partial EXP is unknown. A +25 Echo with empty slots needs none.
- Provide the tier position of any existing roll, such as 6 of 8. The dashboard shows it as roll quality.
- Return "no tuning data" for a rarity without tables ([guide](../core/optimizer.md#echo-tuning)).
- **Port:** test cases from `WT:tests/echoes/tuningOdds.test.ts` and `levelingCost.test.ts`. Use `WT:src/echoes/substatRollRates.ts` to cross-check the bundle.
- **Write fresh:** enumeration and sampling. The original answers a different question (reaching a goal, with early stopping).

**Done when.**

- An untuned 5-star Echo has 96 outcomes for one slot and 4,240 for two, and probabilities add up to one within `1e-12`.
- No outcome repeats a type. Double crit on five open slots has a chance of 12.82%, checked in closed form and within four standard errors by sampling.
- Equal copies give equal draws, also when their substats are listed in another order.
- A golden test fixes the first draws for one seed.

## SOLV-12 · Calculate the chance that tuning improves a build

**Phase** 1 · **Size** L · **Needs** SOLV-10, SOLV-11

**Goal.** For one Echo and each supported Resonator, the solver gives the upgrade chance, expected gain, and cost of the next tune and of full tuning.

**Do.**

- Use the Resonator's default scenario and floors, not the player's settings.
- Compare the best build without this Echo to the best build that must include it. A strictly higher score is an improvement. Without a baseline, return "no baseline" and no chance.
- Raise the tuned Echo's main stats to the level that the tune needs. Keep other Echoes at their current level.
- Build the list of weapons with up to four other Echoes once. Then score every outcome against it. Keep combinations that miss a floor the tuned Echo could still fill.
- Return standard errors for sampled chances and for EV, and a flag when the list was cut short, also for exact counts.
- Rank the best-fit Resonators. State that only supported Resonators were checked.
- Leave the verdict empty until SOLV-23. A fully tuned Echo has no next roll.
- Add up results in a fixed order, so threads cannot change the total.
- **Port:** nothing. **Write fresh:** all of it.

**Done when.**

- On small inventories, chances equal a full search repeated for every outcome.
- Tests cover an Echo that is currently equipped, one that only helps by meeting the ER floor, no baseline, a +25 Echo with empty slots, and a fully tuned Echo.
- Two calculation orders give identical results.
- The pull request reports the time for one Echo against three Resonators on a 3,000-Echo bag.

## SOLV-13 · Expose evaluation, search, and tuning to the browser

**Phase** 1 · **Size** L · **Needs** SOLV-08, SOLV-12, CORE-05

**Goal.** The [solver worker](../web/dashboard.md#solver-worker) can load data once and then run build evaluation, search, and tuning without blocking.

**Do.**

- Add a session object to `wuwa-wasm`: load the bundle and snapshot, start a request, run a bounded step, read progress or the result, cancel. Freeing the session releases its memory.
- Bind WOS validation from `wuwa-schema`, so the browser rejects the same input as the desktop.
- Add the request types to `wuwa-schema`: scenario, floors, cost limit, stage, and included or excluded items.
- Take the bundle, account records, and imports as JSON text, because `serde-wasm-bindgen` hides unknown fields. Return results with `serde-wasm-bindgen` 0.6 and `Serializer::json_compatible()`. Check with a test that 64-bit integers, absent fields, and `null` arrive as the TypeScript types say.
- Return typed errors with a code. No panic may reach JavaScript for bad input.
- Keep solver logic out of this crate. Keep `add` until the worker check in `apps/web` uses a real call. WEB changes the worker.
- **Port:** nothing. **Write fresh:** the bindings.

**Done when.**

- `just verify-wasm` passes, and `cargo tree -p wuwakit-wasm --target wasm32-unknown-unknown` lists no Rayon.
- A test in Node loads the package with `initSync`, runs each request in steps, cancels one, and starts another.
- Invalid JSON, an unsupported schema version, and a missing field each return their own error code.

## SOLV-14 · Check that native and WASM results match

**Phase** 1 · **Size** M · **Needs** SOLV-13

**Goal.** CI proves that desktop and browser give the same answers. This is part of the Phase 1 exit check.

**Do.**

- Keep shared input cases and expected native results in `crates/wuwa-wasm/tests/parity/`. A native test checks the expected files. A Vitest test runs the same inputs through the WASM package.
- Compare numbers within `1e-4` relative error. Compare item IDs, flags, and sampled draws exactly.
- Cover each Phase 1 Resonator, a team scenario, one search, one exact tuning case, and one sampled case.
- Record the browser time for one search and one tuning request in a production build.

**Done when.**

- `just verify-rust` and `just verify-web` both run their half of the check.
- Changing one expected number makes both halves fail.
- Regenerating the files takes one documented command and never happens during a test run.

## SOLV-15 · Calculate Convene pity and guarantee

**Phase** 2 · **Size** M · **Needs** SOLV-13, CORE-04, DATA-14

**Goal.** Pulls, coverage, and confirmed banners give pity and guarantee per pool, with uncertainty shown. The browser can call it.

**Do.**

- Write a pure function in `wuwa-solver` that follows the [state table in the sync guide](../backend/sync.md#convene-history). Use only pulls at or after `gapEndsAt`.
- Order pulls by time and then by `timeOrdinal`. Keep pools separate.
- Take pity limits, guarantee rules, and standard 5-star IDs from the bundle. In a pool with a 50/50, losing the latest one sets the guarantee and winning clears it.
- Return `null` for the guarantee until a `banners` row covers the pull it depends on. Compare `server` banner times with the raw server time, and `utc` times with the converted time.
- Add the WASM binding.
- **Port:** nothing. `WT:src/convene/simulateConvene.ts` simulates future pulls with an estimated pity curve, which is a different question.
- **Write fresh:** all of it.

**Done when.**

- There is one test per row of the state table, plus: a 5-star inside a ten-pull, a gap in the middle, a pull exactly at a banner switch, a missing banner row, and a weapon pool without a 50/50.
- Missing pulls never produce a guarantee of `true` or `false`.

**Not included.** Predicting future pulls. Importing history.

## SOLV-16 · Support the second team

**Phase** 3 · **Size** M · **Needs** SOLV-06, DATA-19

**Goal.** A second team that shares no Resonator with the first is supported at the same standard.

**Do.**

- **Owner action:** name the team and record single hits as in SOLV-06.
- Repeat SOLV-05 and SOLV-06 for three Resonators. Add new effect types only where these kits need them.
- If the team needs status or Tune Break damage, use the recordings to move those mechanics to `verified`.
- **Port:** kit checklists and any matching tests from `WT:`. The per-skill rules in `calcDamage` apply to some characters. Port only those this team needs, as bundle data.
- **Write fresh:** kit tests.

**Done when.**

- Recorded hits are within 1 point, and the parity cases include the new team.
- If a kit needs more than two new effect types, split the ticket per Resonator.

## SOLV-17 · Assign gear to several teams without conflicts

**Phase** 3 · **Size** M · **Needs** SOLV-10, CORE-13

**Goal.** Two or three squads get a legal joint assignment that uses each physical item once.

**Do.**

- Build a shortlist per Resonator with `K = 64` Echo sets for each candidate weapon. Keep the current build in it when it is legal.
- Build the first assignment one Resonator at a time over the items still free. Try more than one order when a Resonator ends up without a build.
- Score complete teams with SOLV-07, so buffs follow the gear their provider really has. Maximize the sum of team DPS times priority weight. On equal totals, prefer the higher-ranked support build.
- Accept an endgame stage per squad.
- Return current and proposed DPS and signed differences per squad, and moves with item, old owner, and new owner. Include items taken from Resonators outside the squads.
- If nothing is found, say "none found within the shortlist".
- **Port:** nothing. **Write fresh:** all of it.

**Done when.**

- No result repeats an Echo or weapon `instance_id`, tested on seeded inventories.
- Applying the move list to the old state gives exactly the proposed state, including a direct swap.
- A Resonator that appears in two squads is rejected with a clear error.

## SOLV-18 · Improve team assignments with branch-and-bound

**Phase** 3 · **Size** L · **Needs** SOLV-17

**Goal.** The joint search finds better compromises than one-at-a-time assignment and is honest about its limits.

**Do.**

- Search across the shortlists, starting from the SOLV-17 result. Skip conflicts and any branch whose bound cannot beat the best total.
- The bound must allow for team buffs. The Wuthering Tools bound adds independent scores, which is wrong when a support's gear changes a teammate's damage. Bound each Resonator with the best buffs any shortlisted teammate build could give.
- Work in steps like SOLV-10, and return the best result so far when stopped.
- Report `exhaustive` and `shortlistSize`. Claim "best" only within the candidates searched.
- **Port:** the search structure of `combineTeamLoadouts` and its conflict tests, from the `labs/team-optimizer` commit named above.
- **Write fresh:** the bound and team scoring.

**Done when.**

- Small inventories match an exhaustive joint search. One case has two squads that want the same item, where the best total uses a weaker individual build.
- One case has a support that gives up personal score for a team Sonata and raises the total.
- The result is never worse than SOLV-17.
- The pull request reports time for two and three squads on 3,000 Echoes.

## SOLV-19 · Report bottlenecks per squad

**Phase** 3 · **Size** S · **Needs** SOLV-17

**Goal.** Each squad lists its [two kinds of bottleneck](../core/optimizer.md#bottlenecks) with numbers.

**Do.**

- `ER_SHORTFALL`: current ER, target ER, and the Resonator, when ER is below the chosen floor.
- `SUBOPTIMAL_WEAPON_ASSIGNMENT`: try each owned weapon that is free for the squad on the current build. Report the best one that raises squad DPS, with the percentage.
- A weapon used by another member of the same squad is not free.

**Done when.**

- Tests cover ER exactly at the floor, a better weapon worn by a teammate, a better weapon worn outside the squad, and a weapon that raises personal but not squad DPS.

## SOLV-20 · Price upgrades in Waveplates

**Phase** 3 · **Size** M · **Needs** CORE-13, DATA-07, DATA-18

**Goal.** Any Forte, weapon, or Resonator level upgrade has an estimated Waveplate cost and a list of other needs.

**Do.**

- Follow the [first-version method](../core/optimizer.md#waveplate-ranking): group missing materials by activity, take the most demanding one, and round runs up.
- Meet lower tiers first, then convert surplus three to one into the next tier. Never convert down.
- Subtract entered balances. Treat a missing balance as none owned, and list it as an assumption.
- List `free` materials as also needed. Mark an upgrade "not rankable" when another material has no sourced yield.
- **Port:** nothing. **Write fresh:** all of it.

**Done when.**

- Hand-worked cases cover one activity that drops two needed materials, a surplus that converts across two tiers, a full balance (zero cost), and a missing yield.
- Every cost is labeled an estimate.

## SOLV-21 · Rank upgrades and fill a daily schedule

**Phase** 3 · **Size** M · **Needs** SOLV-17, SOLV-20

**Goal.** The player sees which upgrade gives the most squad DPS per 60 Waveplates, and a plan for the coming days.

**Do.**

- Calculate each upgrade's gain with the same squads and scenarios, as a percentage of current squad DPS. Include Forte levels, weapon ascension, and Resonator levels 80 to 90.
- Rank by gain per 60 Waveplates. List upgrades that cost no Waveplates separately, so nothing divides by zero.
- Keep a `deterministic` flag beside each gain.
- Fill the schedule by the rules in the guide: spend in rank order, carry an unfinished upgrade over, credit everything a run drops, deduct used materials once, and leave the rest unassigned when nothing remains.
- Recalculate the remaining cost after each run, because drops can serve several upgrades.

**Done when.**

- A hand-worked plan with 240 Waveplates per day over seven days matches day by day.
- Tests cover a budget smaller than one run, one material shared by two upgrades, a current squad DPS of zero, and an empty ranking.
- Total Waveplates per day never exceed the budget.

**Not included.** Tacet Fields (SOLV-26).

## SOLV-22 · Measure tuning time and fix the draw count

**Phase** 3 · **Size** S · **Needs** DESK-18

**Goal.** The number of draws is based on a measurement on real hardware.

**Do.**

- Measure from a stable frame to a finished tuning result, for zero to five empty slots, on a 3,000-Echo bag with six supported Resonators.
- Compare 10,000 draws with one lower and one higher count. Report time and standard error.
- Keep one draw count for native and WASM. Otherwise the HUD and browser disagree.
- **Owner action:** run the measurement once on the Windows PC used for the game.

**Done when.**

- The pull request has a table of 50th and 95th percentile times, naming the CPU.
- The guide states the chosen count. If it changes, the golden draws of SOLV-11 are updated in the same pull request.

## SOLV-23 · Research the tuning verdict limits

**Phase** 3 · **Size** M · **Needs** SOLV-12, DESK-06

**Question.** Which upgrade chance, expected gain, and cost separate `KEEP`, `ROLL_NEXT`, and `TRASH`?

**Method.**

- **Owner action:** scan the bag with Watch Mode, and label about 60 Echoes by hand without seeing the calculated values. Cover untuned, partly tuned, and finished Echoes.
- Split the labels first: 40 for choosing the limits, 20 for checking them.
- Start from the simplest rule: `KEEP` when the finished piece is in a best build, `ROLL_NEXT` when the chance per Tuner is at least that of a fresh Echo, `TRASH` otherwise. The keep-or-fodder rule in `WT:docs/adr/0044-echo-tuning-odds.md` uses the same comparison.
- Count wrong `TRASH` verdicts separately. They cost the player most.

**Done when.**

- The guide states the limits, the agreement on the 20 held-out Echoes, and the number of wrong `TRASH` verdicts. The owner has confirmed them.
- The solver returns verdicts. It withholds `TRASH` when supported Resonators cover only part of the roster or when probabilities are missing.
- A locked Echo or one with an unknown lock never gets `TRASH`.

**Unblocks.** The verdict on the HUD, the Echo table filter, and the planner's bag cleanup.

## SOLV-24 · Expose teams, farming, and converters to the browser

**Phase** 3 · **Size** M · **Needs** SOLV-15, SOLV-18, SOLV-19, SOLV-21, CORE-15, CORE-16

**Goal.** The browser can run team search, farming, and import and export through the session from SOLV-13.

**Do.**

- Add requests for team search, bottlenecks, upgrade ranking, and schedule. Team search uses the same steps, progress, and cancel.
- Bind the [WOS, Wuthering Tools, and Tacet Lab converters](../core/account.md#interchange). Return the full list of unsupported fields and ambiguities. Bind the CORE import plan too, which matches imported items to stored ones.
- Extend the parity cases of SOLV-14.

**Done when.**

- Parity passes for a two-team search, one ranking, and one schedule.
- A known build survives export and import in Node with equal values.
- A canceled team search returns its best result so far, marked as not exhaustive.

## SOLV-25 · Compute `AccountDiagnostic`

**Phase** 4 · **Size** L · **Needs** SOLV-24

**Goal.** One call produces every computed field of the [diagnostic](../web/planner.md#diagnostic-fields) for the chosen planner action.

**Do.**

- Fill `schemaVersion`, `patch`, `squadDiagnostics`, `topUnrolledEchoCandidates`, `waveplateRoiRanking`, `conveneState`, `budget.schedule`, `coverage`, `builds`, and `roster.ownedIds`. The browser adds cycles, banners, guides, and targets.
- Reuse results from the session. The numbers must equal those on the dashboard.
- Take the action as input and leave out sections it does not need. Limit list lengths, so typical output stays within the 2,500 to 4,500 token target.
- Derive `coverage` from absent fields, pools with gaps, and unentered materials. Never claim a complete bag.
- Support one imported build without a squad: `builds` only, with its `unknownFields`.
- Exclude account identifiers and unrelated inventory.
- **Port:** nothing. **Write fresh:** all of it.

**Done when.**

- A golden test covers each of the four actions and a card-only account.
- Every field path in the [planner table](../web/planner.md#field-paths) that Rust owns appears in at least one golden file.
- A test proves that no `player_id`, token, or raw pull record appears in the output.
- Native and WASM output match.

## SOLV-26 · Rank Tacet Fields

**Phase** 4, blocked · **Size** L · **Needs** SOLV-21, DATA-20

**Goal.** Tacet Fields appear in the Waveplate ranking with an expected gain, once a source for drop rates is confirmed. DATA owns that research.

**Do.**

- Model one run as expected Echoes by Sonata, cost, rarity, and main stat. Add the chance that a drop, fully tuned, improves a squad.
- Include the current bag, so the gain falls as builds improve. Count Tuners and Echo EXP as limits.
- Mark every value as estimated and show its error.

**Done when.**

- A simplified case with one Sonata and one useful main stat matches a hand calculation.
- A better bag lowers the expected gain.
- Before the source is confirmed, the ranking leaves Tacet Fields out and says why.
