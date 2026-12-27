import { Data, Effect } from "effect";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import patch from "../patch.json";
import type { loadTables } from "./cache";
import { combatConstants } from "./combat-constants";
import { convene } from "./convene";
import { tunerItemId } from "./echo-tables";
import { normalizeEchoes } from "./echoes";
import { normalizeKits } from "./effects";
import { normalizeEquipmentEffects } from "./equipment";
import { equipmentCoverage } from "./equipment-coverage";
import { normalizeItems } from "./items";
import { normalizeResonators } from "./resonators";
import { normalizeScenarios } from "./scenarios";
import { substatTiers } from "./substats";
import { normalizeUpgradeCosts } from "./upgrade-costs";
import { normalizeWeapons } from "./weapons";
import { normalizeYields, yieldCoverage } from "./yields";

export class BundleError extends Data.TaggedError("BundleError")<{
  message: string;
}> {}

export function materialIds(
  costs: GameDataBundle["upgradeCosts"],
  echoCosts: GameDataBundle["echoTables"]["costs"],
  yields: GameDataBundle["yields"]
) {
  const ids = new Set(costs.expItems.map((item) => item.itemId));
  for (const step of costs.steps) {
    for (const material of step.materials) {
      ids.add(material.itemId);
    }
  }
  for (const recipe of costs.synthesis) {
    ids.add(recipe.inputItemId);
    ids.add(recipe.outputItemId);
  }
  for (const cost of echoCosts) {
    if (cost.tunersPerTune) {
      ids.add(tunerItemId(cost.rarityStars));
    }
  }
  if (
    costs.steps.some((s) => s.shellCredits) ||
    costs.expItems.some((i) => i.shellCreditsPerItem) ||
    echoCosts.some((c) => c.shellCreditsPerTune)
  ) {
    ids.add(2);
  }
  for (const activity of yields) {
    for (const drop of activity.drops) {
      ids.add(drop.itemId);
    }
  }
  return ids;
}

function counts(values: string[]) {
  const result = new Map<string, number>();
  for (const value of values) {
    result.set(value, (result.get(value) ?? 0) + 1);
  }
  return Object.fromEntries(result);
}

export const assemble = Effect.fnUntraced(function* ({
  rows,
  texts,
}: Effect.Success<typeof loadTables>) {
  const combat = yield* combatConstants(rows);
  if (combat.droppedMechanics.length) {
    return yield* new BundleError({
      message: `Dropped combat mechanics: ${combat.droppedMechanics.join(", ")}`,
    });
  }
  const roles = yield* normalizeResonators(rows, texts);
  const resonators = yield* normalizeKits(roles.resonators, rows, texts);
  const { weapons, incomplete } = yield* normalizeWeapons(rows, texts);
  const { echoes, sonatas, echoTables, unsupported } = yield* normalizeEchoes(
    rows,
    texts
  );
  echoTables.substats = yield* substatTiers(rows["phantom/phantomsubproperty"]);
  const gear = yield* normalizeEquipmentEffects(echoes, rows, texts);
  const equipment = { weapons, echoes, sonatas };
  for (const kind of ["weapons", "echoes", "sonatas"] as const) {
    for (const row of equipment[kind]) {
      const effects = gear[kind].get(row.id);
      if (!effects) {
        return yield* new BundleError({
          message: `Missing ${kind} effects for ${row.id}`,
        });
      }
      row.entity.effects = effects;
    }
  }
  const { scenarios, resonatorDefaults } = yield* normalizeScenarios({
    echoes,
    resonators,
    sonataIds: sonatas.map((s) => s.id),
    enemyIds: combat.combatConstants.enemies.map((e) => e.id),
    equipment: Object.values(gear).flatMap((map) => [...map.values()].flat()),
  });
  const upgradeCosts = yield* normalizeUpgradeCosts(rows);
  const { yields, unsourced } = yield* normalizeYields(rows);
  const { items } = yield* normalizeItems(
    materialIds(upgradeCosts, echoTables.costs, yields),
    rows["item/iteminfo"],
    texts
  );
  const bundle: GameDataBundle = {
    patch: patch.patch,
    requiredWosSchemaVersion: 1,
    entities: { ...equipment, resonators, items },
    echoTables,
    upgradeCosts,
    combatConstants: combat.combatConstants,
    yields,
    convene,
    scenarios,
    resonatorDefaults,
  };
  return {
    bundle,
    coverage: {
      resonatorHits: counts(roles.diagnostics.map((d) => d.reason)),
      unsupportedEchoHits: counts([...unsupported.values()]),
      missingPassiveParameters: incomplete.map((gap) => ({
        ...gap,
        parameter:
          gap.id === 21_030_104 && gap.parameterIndex === 1
            ? "stack limit"
            : undefined,
        name: weapons.find((w) => w.id === gap.id)?.entity.names.en,
      })),
      equipment: equipmentCoverage(gear),
      yields: { ...yieldCoverage(bundle), unsourcedByWaveplateCost: unsourced },
    },
  };
});
