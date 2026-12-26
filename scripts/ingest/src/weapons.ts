import { Data, Effect } from "effect";
import type { PassiveValue } from "../../../packages/shared-types/src/generated/PassiveValue";
import type { StatRoll } from "../../../packages/shared-types/src/generated/StatRoll";
import type { Weapon } from "../../../packages/shared-types/src/generated/Weapon";
import { catalogEntity } from "./items";
import type { tables } from "./tables";

type Row<K extends keyof typeof tables> = (typeof tables)[K]["Type"];
type Config = Row<"weapon/weaponconf">;
type Growth = Row<"property/weaponpropertygrowth">;
type WeaponTables = {
  [K in
    | "weapon/weaponconf"
    | "weapon/weaponreson"
    | "weapon/weaponbreach"
    | "property/weaponpropertygrowth"]: readonly Row<K>[];
};

export class WeaponError extends Data.TaggedError("WeaponError")<{
  id: number;
  message: string;
}> {}

const types = new Map<number, Weapon["weaponType"]>([
  [1, "broadblade"],
  [2, "sword"],
  [3, "pistols"],
  [4, "gauntlets"],
  [5, "rectifier"],
]);
const properties = new Map<number, StatRoll["key"]>([
  [2, "hp_flat"],
  [7, "atk_flat"],
  [8, "crit_rate"],
  [9, "crit_dmg"],
  [10, "def_flat"],
  [11, "energy_regen"],
  [10_002, "hp_pct"],
  [10_007, "atk_pct"],
  [10_010, "def_pct"],
]);

const levelsFor = Effect.fnUntraced(function* (row: Config, raw: WeaponTables) {
  const id = row.ItemId;
  const prop = row.SecondPropId;
  const key = properties.get(prop.Id);
  if (row.FirstPropId.Id !== 7 || row.FirstPropId.IsRatio) {
    return yield* new WeaponError({
      id,
      message: `Invalid ATK property ${row.FirstPropId.Id}`,
    });
  }
  if (!key || prop.IsRatio !== key.endsWith("_pct")) {
    return yield* new WeaponError({
      id,
      message: `Invalid secondary property ${prop.Id} IsRatio=${prop.IsRatio}`,
    });
  }
  // Ratio stats are float32 fractions, so round to the raw precision of basis points.
  // Intrinsic percentages (crit and ER) are basis points already.
  let base = prop.Value;
  if (prop.IsRatio) {
    base = Math.round(base * 10_000) / 100;
  } else if (!key.endsWith("_flat")) {
    base /= 100;
  }
  const limits = raw["weapon/weaponbreach"]
    .filter((b) => b.BreachId === row.BreachId)
    .sort((a, b) => a.Level - b.Level);
  const curves = raw["property/weaponpropertygrowth"];
  const levels: Weapon["levels"] = [];
  let start = 1;
  for (const [ascension, cap] of limits.entries()) {
    if (cap.Level !== ascension || cap.LevelLimit <= start) {
      return yield* new WeaponError({
        id,
        message: `Invalid breach ${cap.Level}`,
      });
    }
    for (let level = start; level <= cap.LevelLimit; level += 1) {
      const match = (g: Growth) =>
        g.Level === level && g.BreachLevel === ascension;
      const atk = curves.find((g) => g.CurveId === row.FirstCurve && match(g));
      const secondary = curves.find(
        (g) => g.CurveId === row.SecondCurve && match(g)
      );
      if (!(atk && secondary)) {
        return yield* new WeaponError({
          id,
          message: `Missing growth at ${level}/${ascension}`,
        });
      }
      levels.push({
        level,
        ascension,
        baseAtkPoints: (row.FirstPropId.Value * atk.CurveValue) / 10_000,
        secondaryStat: { key, value: (base * secondary.CurveValue) / 10_000 },
      });
    }
    start = cap.LevelLimit;
  }
  if (!levels.length) {
    return yield* new WeaponError({
      id,
      message: `Missing breach ${row.BreachId}`,
    });
  }
  return levels;
});

interface PassiveGap {
  id: number;
  parameterIndex: number;
  rank: number;
  remaining: (string | undefined)[];
}

const parameter = /^\d+(?:\.\d+)?%?$/u;
const ranksFor = Effect.fnUntraced(function* (
  row: Config,
  description: string,
  reson: WeaponTables["weapon/weaponreson"]
) {
  const id = row.ItemId;
  const ranks = reson
    .filter((r) => r.ResonId === row.ResonId)
    .map((r) => r.Level)
    .sort((a, b) => a - b);
  if (ranks.length !== 5 || ranks.some((rank, index) => rank !== index + 1)) {
    return yield* new WeaponError({
      id,
      message: `Invalid ranks for resonance ${row.ResonId}`,
    });
  }
  const values: Weapon["passiveValuesByRank"] = [[], [], [], [], []];
  const missing: PassiveGap[] = [];
  for (const [index, rank] of values.entries()) {
    for (const [parameterIndex, param] of row.DescParams.entries()) {
      const text = param.ArrayString[index];
      if (text === undefined) {
        // Preserve parameter positions after a gap (Solar Flame, patch 4.0).
        missing.push({
          id,
          rank: index + 1,
          parameterIndex,
          remaining: row.DescParams.slice(parameterIndex + 1).map(
            (p) => p.ArrayString[index]
          ),
        });
        break;
      }
      if (!parameter.test(text) || param.ArrayString.length > 5) {
        return yield* new WeaponError({
          id,
          message: `Invalid passive parameter ${parameterIndex} at rank ${index + 1}: ${text}`,
        });
      }
      // Two passives keep the sign in the text instead: "{5}% of the target's DEF".
      const unit =
        text.endsWith("%") || description.includes(`{${parameterIndex}}%`)
          ? "pct"
          : "number";
      const value: PassiveValue = { unit, value: Number.parseFloat(text) };
      rank.push(value);
    }
  }
  return { values, missing };
});

export const normalizeWeapons = Effect.fnUntraced(function* (
  raw: WeaponTables,
  texts: ReadonlyMap<string, string>
) {
  const weapons: Weapon[] = [];
  const skipped: number[] = [];
  const missingIcons: number[] = [];
  const incomplete: PassiveGap[] = [];
  for (const row of raw["weapon/weaponconf"]) {
    const id = row.ItemId;
    if (!row.IsShow) {
      skipped.push(id);
      continue;
    }
    const name = texts.get(row.WeaponName)?.trim();
    const description = texts.get(row.Desc);
    const weaponType = types.get(row.WeaponType);
    if (!(name && description && weaponType)) {
      return yield* new WeaponError({
        id,
        message: `Missing text ${row.WeaponName} or ${row.Desc}, or unknown type ${row.WeaponType}`,
      });
    }
    const entity = catalogEntity("weapon", id, name, row.Icon);
    if (!entity.assetKeys.length) {
      missingIcons.push(id);
    }
    const levels = yield* levelsFor(row, raw);
    const { values, missing } = yield* ranksFor(
      row,
      description,
      raw["weapon/weaponreson"]
    );
    incomplete.push(...missing);
    weapons.push({
      id,
      entity,
      weaponType,
      rarityStars: row.QualityId,
      levels,
      passiveValuesByRank: values,
    });
  }
  return { weapons, skipped, missingIcons, incomplete };
});
