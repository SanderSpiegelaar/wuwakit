import { Data, Effect, Schema } from "effect";
import type { ActivityYield } from "../../../packages/shared-types/src/generated/ActivityYield";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import content from "../content/yields.json";
import patch from "../patch.json";
import sources from "../sources.json";
import type { tables } from "./tables";

type YieldTables = {
  [K in
    | "exchangereward/exchangereward"
    | "drop/droppackage"]: readonly (typeof tables)[K]["Type"][];
};

class YieldError extends Data.TaggedError("YieldError")<{ message: string }> {}

const samples = Schema.Array(
  Schema.Struct({
    activityId: Schema.Int,
    rewardLevel: Schema.Int,
    sol3Phase: Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 8 })),
    patch: Schema.Literals([patch.patch, "2.1-2.5"]),
    claim: Schema.Literal("ordinary_single"),
    sampleSize: Schema.Int.check(Schema.isGreaterThanOrEqualTo(400)),
    source: Schema.Literals(sources.allowed),
    drops: Schema.NonEmptyArray(
      Schema.Struct({
        itemId: Schema.Int,
        expectedQuantityPerRun: Schema.Finite.check(Schema.isGreaterThan(0)),
      })
    ),
  })
);

const waveplateExchanges = Effect.fnUntraced(function* (rows: YieldTables) {
  const packages = new Map(
    rows["drop/droppackage"].map((row) => [row.Id, row.DropPreview])
  );
  const exchanges = new Map<
    number,
    { cost: number; rewards: Map<number, Set<number>> }
  >();
  for (const row of rows["exchangereward/exchangereward"]) {
    const cost = row.Cost.find((pair) => pair.Key === 5);
    if (!cost) {
      continue;
    }
    const rewards = new Map<number, Set<number>>();
    for (const { Key, Value } of row.RewardId) {
      const preview = packages.get(Value);
      if (!preview?.length) {
        return yield* new YieldError({
          message: `Missing drop preview ${Value} for exchange ${row.Id}`,
        });
      }
      rewards.set(Key, new Set(preview.map((item) => item.Key)));
    }
    exchanges.set(row.Id, { cost: cost.Value, rewards });
  }
  return exchanges;
});

export const normalizeYields = Effect.fnUntraced(function* (
  rows: YieldTables,
  input: unknown = content.samples
) {
  const exchanges = yield* waveplateExchanges(rows);
  const activities = new Map<number, ActivityYield>();
  const seen = new Set<string>();
  for (const sample of yield* Schema.decodeUnknownEffect(samples)(input)) {
    const { activityId, sol3Phase, source } = sample;
    const exchange = exchanges.get(activityId);
    const preview = exchange?.rewards.get(sample.rewardLevel);
    if (
      !(exchange && preview) ||
      sample.drops.some((drop) => !preview.has(drop.itemId))
    ) {
      return yield* new YieldError({
        message: `Unknown Waveplate exchange, reward level or item for ${activityId}`,
      });
    }
    const key = `${activityId}:${sol3Phase}`;
    if (seen.has(key)) {
      return yield* new YieldError({
        message: `Duplicate yield for ${activityId} phase ${sol3Phase}`,
      });
    }
    seen.add(key);
    const previous = activities.get(activityId);
    if (!previous || previous.sol3Phase < sol3Phase) {
      activities.set(activityId, {
        activityId,
        sol3Phase,
        patch: sample.patch,
        sampleSize: sample.sampleSize,
        waveplatesPerRun: exchange.cost,
        drops: sample.drops.map((drop) => ({ ...drop, source })),
      });
    }
  }
  const unsourced: Record<number, number[]> = {};
  for (const [id, exchange] of exchanges) {
    if (!activities.has(id)) {
      const ids = unsourced[exchange.cost] ?? [];
      ids.push(id);
      unsourced[exchange.cost] = ids;
    }
  }
  return { yields: [...activities.values()], unsourced };
});

export function yieldCoverage({
  entities,
  upgradeCosts,
  yields,
}: GameDataBundle) {
  const available = new Set(
    yields.flatMap((activity) => activity.drops.map((drop) => drop.itemId))
  );
  for (const item of entities.items) {
    if (item.acquisition.kind === "free") {
      available.add(item.id);
    }
  }
  const upgrades = entities.resonators
    .filter((role) => [1306, 1204, 1503].includes(role.id))
    .map((role) => {
      const weapons = new Set(
        entities.weapons
          .filter((w) => w.weaponType === role.weaponType)
          .map((w) => w.id)
      );
      const counts = new Map<string, { rankable: number; total: number }>();
      for (const step of upgradeCosts.steps) {
        const { target } = step;
        if (
          "weaponId" in target
            ? !weapons.has(target.weaponId)
            : target.resonatorId !== role.id
        ) {
          continue;
        }
        const count = counts.get(target.kind) ?? { rankable: 0, total: 0 };
        count.total += 1;
        const kind = target.kind === "weapon_level" ? "weapon" : "resonator";
        const hasExp =
          !step.exp ||
          upgradeCosts.expItems.some(
            (item) =>
              item.kind === kind &&
              available.has(item.itemId) &&
              (!item.shellCreditsPerItem || available.has(2))
          );
        if (
          hasExp &&
          (!step.shellCredits || available.has(2)) &&
          step.materials.every((m) => available.has(m.itemId))
        ) {
          count.rankable += 1;
        }
        counts.set(target.kind, count);
      }
      return { name: role.entity.names.en, steps: Object.fromEntries(counts) };
    });
  return {
    assumption: "No materials owned. Includes all compatible weapons.",
    upgrades,
    gaps: content.gaps,
    ownerLog: content.ownerLog,
  };
}
