# Combat math and optimization

[Project guide](../README.md) · PDF pages 3 to 7, 11, 12, and 19

Use a versioned [account snapshot](account.md), patch data, and explicit team assumptions for each run. Report the baseline, proposed changes, and delta under the same conditions. The [planner](../web/planner.md) may explain these results. It cannot supply missing math.

## Combat math

`wuwa-formulas` evaluates one build and combat scenario. Keep I/O, search, and rendering outside the crate.

- Combine Resonator base stats, Forte levels and nodes, Resonance Chains, weapon stats and passives, Echo stats, and active Sonata effects. The brief calls out two-piece and five-piece triggers.
- Apply team effects such as Outro buffs under their activation conditions. Include damage multipliers, defense and resistance reduction, Deepen, and expected critical damage.
- Cover healing, shields, Tune Break, Tune Concord, and negative statuses. For rotation DPS, define motion values, timing, swaps, and cancel overheads.
- Compare permitted [formula and timing references](../backend/game-data.md#verification-references) against cases in `crates/wuwa-formulas/tests/`. The proposed tolerance is `1e-4`. Include conditional buff stacks and compare native with WASM.

**Open.** The thread supplies no authoritative equations, rotation definitions, or per-kit test values. Pin the source patch, expected values, and error metric for each supported case. Mark unsupported mechanics explicitly.

## Single-character search

`wuwa-solver` searches weapon instances and five Echoes together. Consider cost layouts `4-3-3-1-1` and `4-4-1-1-1`. Validate Sonata combinations and enforce the player's Energy Regen (ER) and Crit Rate floors.

Prune a candidate only when another is at least as good in every relevant dimension and strictly better in one. Compare like slots, costs, and set effects. Keep distinct physical alternatives available for other teams. Return an explicit infeasible result if no build meets the floors.

## Simultaneous teams

Assign gear to two or three weighted squads, up to nine Resonators. Maximize the sum of each team's DPS multiplied by its priority weight. Include team interactions when scoring a complete assignment.

1. Generate a ranked shortlist per character. The draft starts at `K = 64`.
2. Run branch-and-bound across the lists. Reject any assignment that reuses a physical Echo or weapon instance. See [identity limits](account.md#identity-and-updates).
3. Return per-squad current and proposed DPS, signed differences, and item moves with source and destination owners.

A truncated shortlist can exclude the best feasible combination. Describe optimality within the candidates searched. Check small inventories against exhaustive search, including one where both squads want the same item and the best compromise uses a weaker individual build.

Use native Rayon and consider SIMD for hot loops. Keep Rayon behind a non-WASM target guard. Chunk browser work in the [solver worker](../web/dashboard.md#solver-worker).

## Echo tuning

At +0, +5, +10, +15, or +20, enumerate remaining legal stat types and roll tiers. Exclude types already rolled. Use patch-specific probabilities to calculate expected value (EV) and the chance of an improvement for any scanned Resonator.

Return the best fits, upgrade probability, expected Tuner and Sealed Tube costs, and one advisory verdict. `KEEP` retains the piece, `ROLL_NEXT` recommends another step, and `TRASH` marks a low-value candidate for review. Never act on the item. A fully tuned +25 piece has no next roll.

**Open.** Legal values alone do not specify probabilities. Establish roll weights, resource costs, and decision thresholds. Withhold a confident disposal recommendation when roster coverage or probabilities are missing. Check that outcome probabilities sum to one and never repeat a rolled type.

## Waveplate ranking

Compare marginal squad DPS gained **per 60 Waveplates**. Rank deterministic upgrades such as Forte levels, weapon ascension, and Resonator levels 80 to 90 alongside expected gains from Tacet Fields. For farming, model the current bag, target upgrades, drop rates, and remaining improvement potential.

Keep deterministic and estimated gains distinguishable. Use the ranking to answer what to do with a daily budget such as 240 Waveplates. Specify whether the gain is absolute or a percentage. Account for materials already owned and handle zero remaining cost separately. Drop rates, inventory coverage, and budget assumptions remain open inputs.
