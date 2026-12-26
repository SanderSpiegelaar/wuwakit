import { Data, Effect } from "effect";
import type { StatKey } from "../../../packages/shared-types/src/generated/StatKey";
import type { SubstatTiers } from "../../../packages/shared-types/src/generated/SubstatTiers";
import type { tables } from "./tables";

type Row = (typeof tables)["phantom/phantomsubproperty"]["Type"];

class SubstatError extends Data.TaggedError("SubstatError")<{
  message: string;
}> {}

// Values and percentages from Kuro's Korean probability notice, section 2 (5).
// Link, date and evidence per rarity: docs/data-sources.md "Substat tiers and odds".
const common = [
  6.7961, 7.767, 20.3883, 24.2718, 17.4757, 14.5631, 5.8252, 2.9126,
];
const crit = [23.3333, 23.3333, 23.3333, 8, 8, 8, 3, 3];
const bonus = [6.4, 7.1, 7.9, 8.6, 9.4, 10.1, 10.9, 11.6];

// By PropId:AddType. The raw base cannot give the tiers, but a changed base means they are stale.
const stats = new Map<
  string,
  { key: StatKey; base: number; values: number[]; percent: number[] }
>([
  [
    "10002:1",
    {
      key: "hp_flat",
      base: 375,
      values: [320, 360, 390, 430, 470, 510, 540, 580],
      percent: common,
    },
  ],
  [
    "10007:1",
    {
      key: "atk_flat",
      base: 37,
      values: [30, 40, 50, 60],
      percent: [6.7961, 52.4272, 37.8641, 2.9126],
    },
  ],
  [
    "10010:1",
    {
      key: "def_flat",
      base: 45,
      values: [40, 50, 60, 70],
      percent: [14.5631, 44.6602, 32.0388, 8.7379],
    },
  ],
  ["10002:2", { key: "hp_pct", base: 750, values: bonus, percent: common }],
  ["10007:2", { key: "atk_pct", base: 750, values: bonus, percent: common }],
  [
    "10010:2",
    {
      key: "def_pct",
      base: 950,
      values: [8.1, 9, 10, 10.9, 11.8, 12.8, 13.8, 14.7],
      percent: common,
    },
  ],
  [
    "8:1",
    {
      key: "crit_rate",
      base: 500,
      values: [6.3, 6.9, 7.5, 8.1, 8.7, 9.3, 9.9, 10.5],
      percent: crit,
    },
  ],
  [
    "9:1",
    {
      key: "crit_dmg",
      base: 1000,
      values: [12.6, 13.8, 15, 16.2, 17.4, 18.6, 19.8, 21],
      percent: crit,
    },
  ],
  [
    "11:1",
    {
      key: "energy_regen",
      base: 800,
      values: [6.8, 7.6, 8.4, 9.2, 10, 10.8, 11.6, 12.4],
      percent: common,
    },
  ],
  ["14:1", { key: "skill_dmg", base: 750, values: bonus, percent: common }],
  ["17:1", { key: "basic_dmg", base: 750, values: bonus, percent: common }],
  ["18:1", { key: "heavy_dmg", base: 750, values: bonus, percent: common }],
  [
    "19:1",
    { key: "liberation_dmg", base: 750, values: bonus, percent: common },
  ],
]);

export const substatTiers = Effect.fnUntraced(function* (rows: readonly Row[]) {
  const found = new Set<StatKey>();
  // Six stats have a second, identical row.
  for (const { Id, PropId, AddType, SubStandardProperty } of rows) {
    const stat = stats.get(`${PropId}:${AddType}`);
    if (stat?.base !== SubStandardProperty) {
      return yield* new SubstatError({
        message: `Substat row ${Id}: unknown PropId:AddType ${PropId}:${AddType} with base ${SubStandardProperty}`,
      });
    }
    found.add(stat.key);
  }
  const tiers: SubstatTiers[] = [];
  for (const { key, values, percent } of stats.values()) {
    if (!found.has(key)) {
      return yield* new SubstatError({ message: `No substat row for ${key}` });
    }
    const total = percent.reduce((sum, p) => sum + p, 0);
    const weights = percent.map((p) => p / total);
    tiers.push(
      // The notice covers the 5-star tuner only. Rarity 2 has no slots.
      { rarityStars: 3, key, values },
      { rarityStars: 4, key, values },
      {
        rarityStars: 5,
        key,
        values,
        odds: { weights, source: "kuro", confirmed: true },
      }
    );
  }
  return tiers;
});
