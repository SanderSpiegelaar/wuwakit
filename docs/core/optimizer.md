# Combat math and optimization

[Project guide](../README.md) · PDF pages 3 to 7, 11, 12, and 19

Use a versioned [account snapshot](account.md), patch data, and explicit team assumptions for each run. Report the baseline, proposed changes, and delta under the same conditions. The [planner](../web/planner.md) may explain these results. It cannot supply missing math.

## Combat math

`wuwa-formulas` evaluates one build and combat scenario. Keep I/O, search, and rendering outside the crate.

- Combine Resonator base stats, Forte levels and nodes, Resonance Chains, weapon stats and passives, Echo stats, and active Sonata effects. Read set thresholds from patch data: [sets trigger at 1, 2, 3, or 5 pieces](https://wutheringwaves.wiki.gg/wiki/Sonata). Count distinct base Echo IDs, so a duplicate or its Phantom version adds nothing.
- Apply the Echo Skill and main-slot bonus of slot 1 only. Include the fixed second main stat described in [Echo limits](account.md#echo-limits).
- Apply team effects such as Outro buffs under their activation conditions. Include damage multipliers, defense and resistance reduction, Deepen, and expected critical damage.
- Cover healing, shields, Tune Break, Tune Concord, and negative statuses. For rotation DPS, define motion values, timing, swaps, and cancel overheads.
- Compare permitted [formula and timing references](../backend/game-data.md#verification-references) against cases in `crates/wuwa-formulas/tests/`. Use two checks. Native and WASM results agree within `1e-4` relative error. A calculated single hit, crit or non-crit, agrees within 1 point of the whole number the game displays. Include conditional buff stacks.

**Open.** The thread supplies no authoritative equations, rotation definitions, or per-kit test values. Pin the source patch, expected values, and error metric for each supported case. Mark unsupported mechanics explicitly.

**Confirmed.** Phase 1 supports one team: Augusta, Mortefi, and Verina. Its expected values are single hits recorded in the game with the [damage fixture](../desktop/fixtures.md#14-damage-values). Expected critical damage and scenario DPS are checked by hand-worked examples, because the game does not display them. Wuthering Tools formulas and fixtures may be [reused with attribution](../backend/game-data.md#reusing-gpl-code). They add test cases but do not replace the recorded hits.

## Single-character search

`wuwa-solver` searches weapon instances and five Echoes together. Allow up to five Echoes whose total cost fits the player's limit. The limit [depends on Data Bank level](https://wutheringwaves.wiki.gg/wiki/Echo/Stats) and is at most 12. The player sets it on each client, and it starts at 12. `4-3-3-1-1` and `4-4-1-1-1` are the common layouts, not the only legal ones. Choose which Echo takes the main slot. Validate Sonata combinations, including 3+2, and enforce the player's Energy Regen (ER) and Crit Rate floors.

**Confirmed · Objective.** Maximize the Resonator's DPS in one named [scenario](../backend/game-data.md#game-data-bundle). DPS is expected scenario damage divided by scenario duration. The bundle gives each supported Resonator a default scenario, ER floor, Crit Rate floor, and score: its own DPS, or stat weights for a healer or buffer. Stat weights rank that Resonator's builds. The team total still counts DPS only, and equal totals go to the higher-ranked support build. A Resonator without these defaults is reported as unsupported. Apply stat weights to final stats in displayed units. A default may also require a Sonata, so that a healer keeps a set the team needs. Single-Resonator search and tuning take teammate gear buffs exactly as the scenario lists them. A teammate's chain buff also needs that node unlocked on the player's own teammate. Only team search derives them from real gear.

One Echo dominates another when it has the same base Echo ID, cost, and Sonata, at least the same rarity, is at least as good in every stat that any score, buff, or floor in this search uses, and is better in one. Drop a candidate only when at least five items per Resonator in the search dominate it. Then a better copy is always free, also for other teams. Remove excluded items before counting, count again for each search, and never drop an Echo that the search must include. Report infeasible only when the full candidate set was searched. Otherwise report that nothing was found within the shortlist.

## Simultaneous teams

Assign gear to two or three weighted squads, up to nine Resonators. Maximize the sum of each team's DPS multiplied by its priority weight. Include team interactions when scoring a complete assignment.

1. Generate a ranked shortlist of Echo sets per character and candidate weapon. The draft starts at `K = 64` for each weapon, so one strong weapon cannot fill the list.
2. Build a first assignment by searching one Resonator at a time over the items still free. Damage dealers go first, by weighted damage. Then run branch-and-bound across the lists to improve it. Reject any assignment that reuses a physical Echo or weapon instance. See [identity limits](account.md#identity-and-updates).
3. Return per-squad current and proposed DPS, signed differences, and item moves with source and destination owners. Include the destination slot for each Echo being equipped. Preserve interchangeable slots where possible. If the owner stays the same, report a move when the slot changes or the old slot is unknown. When a squad takes an outside Resonator’s weapon, follow the swaps and give that Resonator the freed weapon. If the taker’s own weapon is unknown, report no return move: the game swaps the two weapons itself.

A truncated shortlist can exclude the best feasible combination. Describe optimality within the candidates searched. If neither step finds an assignment, report that none was found within the shortlist. Check small inventories against exhaustive search, including one where both squads want the same item and the best compromise uses a weaker individual build.

**Confirmed · Endgame stage.** A chosen stage replaces the scenario's enemy level, resistances, and base DEF. The first version shows stage buffs but does not calculate them, and the result says so.

Use native Rayon and consider SIMD for hot loops. Keep Rayon behind a non-WASM target guard. Chunk browser work in the [solver worker](../web/dashboard.md#solver-worker).

## Echo tuning

The input state is level plus revealed substats. Levelling opens a slot and tuning fills it, so an Echo at any level can have untuned slots. Enumerate remaining legal stat types and roll tiers up to the [rarity limit](account.md#echo-limits). Exclude types already rolled. Calculate expected value (EV) and the chance of an improvement for any scanned Resonator.

**Confirmed · Improvement.** Tuning uses the Resonator's default scenario and floors on every client, so the HUD and browser agree. Player floors apply to build and team search. The Echo cost limit is the client's own setting, so show it beside the advice. Compare two best legal builds under the same constraints: one from owned items without this Echo, and one that must include the tuned Echo. It is an improvement when the second scores higher. If no build is possible without it, report "no baseline" instead of a chance. EV is the mean of `max(0, new score − baseline)`, as a percentage of the baseline.

Report two results, each with its own chance and remaining cost. *Next tune* fills the first empty slot, levelling to it only if it is still closed. *Full tuning* fills every slot the rarity allows. A +25 Echo with empty slots needs no Echo EXP. Without the current partial EXP, label the EXP cost an estimate.

| Empty slots | Outcomes for a 5-star Echo | Method |
| --- | --- | --- |
| Next tune | At most 96 | Exact |
| 1 or 2 | At most 4,240 | Exact |
| 3 to 5 | 62,592 to 27,303,936 | 10,000 weighted draws in `wuwa-solver`, labelled an estimate. The standard error of the upgrade chance is at most 0.5 percentage points. EV has its own error. |

Derive the seed from the Echo's own state, so native, WASM, and any calculation order use the same draws. Once per Echo and Resonator, list the best weapons with up to four other Echoes, then score each outcome against that list. Keep combinations that miss a floor the tuned Echo could still fill. If the list was cut short, say the chance is within the shortlist, also for an exact count. In the bag table, calculate visible rows first and the rest in the background. Measure the HUD time before fixing the draw count.

Verdicts cover supported Resonators only, and say so. Return the best fits, upgrade probability, expected Tuners and Echo EXP, and one advisory verdict. `KEEP` retains the piece, `ROLL_NEXT` recommends another step, and `TRASH` marks a low-value candidate for review. Never act on the item. A fully tuned piece has no next roll. Data Modify re-rolls are outside the first version.

| Input for a 5-star Echo | Value to load as patch data |
| --- | --- |
| Substat type | 13 types, equal chance among those not yet rolled |
| Tier weights | [Published per stat](https://wutheringwaves.wiki.gg/wiki/Echo/Stats). Crit Rate and Crit DMG use 70/3% for each of the lowest three tiers, 8% for the next three, and 3% for the top two. Normalize rounded weights to a sum of one. |
| One tune | 10 Premium Tuners and 2,000 Shell Credits |
| Total Echo EXP to +5, +10, +15, +20, +25 | [4,400, 16,500, 39,600, 79,100, 142,600](https://wutheringwaves.wiki.gg/wiki/Echo/Leveling) |

Kuro's Korean notice [confirms them for 5-star Echoes](../data-sources.md#substat-tiers-and-odds). Rarity 3 and 4 have no sourced weights yet, so tuning them returns "no tuning data".

Roll quality is the position of a roll among its legal tiers, such as 6 of 8. Rust returns it.

**Open.** The score limits that separate `KEEP`, `ROLL_NEXT`, and `TRASH`. Until they are settled, show the chance and never `TRASH`. Withhold a confident disposal recommendation when roster coverage or probabilities are missing. Check that outcome probabilities sum to one and never repeat a rolled type.

## Waveplate ranking

Compare marginal squad DPS gained **per 60 Waveplates**. Rank deterministic upgrades such as Forte levels, weapon ascension, and Resonator levels 80 to 90 alongside expected gains from Tacet Fields. For farming, model the current bag, target upgrades, drop rates, and remaining improvement potential.

Keep deterministic and estimated gains distinguishable. Use the ranking to answer what to do with a daily budget such as 240 Waveplates. Report the gain as a percentage of current squad DPS. Handle zero remaining cost separately.

**Confirmed · First version.** Group an upgrade's missing materials by the activity that drops them. One run drops several materials, so an activity needs as many runs as its most demanding material. The Waveplate cost is runs times Waveplates per run, summed over activities. Keep material tiers separate. Meet lower tiers first, then turn any surplus, from balances and from the expected drops of the planned runs, into the next tier at [three to one](https://wutheringwaves.wiki.gg/wiki/Synthesis). A higher tier never pays for a lower one. Label the result an estimate. Materials from open-world enemies or shops cost no Waveplates. List them as also needed. Rank only upgrades whose other materials all have a sourced yield. Use [entered material balances](account.md#identity-and-updates) when present. Otherwise assume none are owned and say so. Phase 3 delivers this calculation. The farming view that uses balances is on the web in Phase 4. The desktop has no farming view in the first version. Add Tacet Field ranking once a drop-rate source is confirmed. The cost tables ship with the Phase 1 [game-data bundle](../backend/game-data.md#game-data-bundle).

**Schedule.** Reserve items with neither a free source nor a known yield for the highest-gain ready upgrade that can use them. After each completion, rank again and schedule only positive gains, listing free steps at zero Waveplates before paid steps in rank order. The plan does not look ahead: free levels with a small gain can use EXP items that a better weapon needs after its next ascension.

Carry unfinished upgrades to the next day and leave unused Waveplates unassigned. Credit every drop, deduct materials once, and keep surplus EXP on its Resonator or weapon until the current ascension cap.

## Bottlenecks

For each Resonator in a squad, report `ER_SHORTFALL` when Energy Regen is below the chosen floor, with current and target values. Report `SUBOPTIMAL_WEAPON_ASSIGNMENT` when giving the Resonator another owned weapon that is free for that squad raises the squad's current DPS, with that weapon and the percentage. A weapon is free unless a member of the same squad wears it.
