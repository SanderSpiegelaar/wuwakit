import { Data } from "effect";
import type { Echo } from "../../../packages/shared-types/src/generated/Echo";
import type { EchoCosts } from "../../../packages/shared-types/src/generated/EchoCosts";
import type { EchoTables } from "../../../packages/shared-types/src/generated/EchoTables";
import type { MainStats } from "../../../packages/shared-types/src/generated/MainStats";
import type { StatKey } from "../../../packages/shared-types/src/generated/StatKey";
import type { StatRoll } from "../../../packages/shared-types/src/generated/StatRoll";
import type { tables } from "./tables";

type Source = typeof tables;
export type EchoRows = {
  [K in Extract<
    keyof Source,
    | `phantom/phantom${"item" | "skill" | "quality" | "level" | "growth" | "mainpropitem" | "mainproperty" | "fettergroup" | "rarity"}`
    | "damage/damage"
  >]: readonly Source[K]["Type"][];
};
export type Item = EchoRows["phantom/phantomitem"][number];

export class EchoError extends Data.TaggedError("EchoError")<{
  message: string;
}> {}

export function required<T>(value: T | undefined, field: string): T {
  if (value === undefined) {
    throw new EchoError({ message: `Missing or unmapped ${field}` });
  }
  return value;
}

export function check(valid: boolean, message: string): asserts valid {
  if (!valid) {
    throw new EchoError({ message });
  }
}

const stats = new Map<string, StatKey>([
  ["10002:1", "hp_flat"],
  ["10007:1", "atk_flat"],
  ["10002:2", "hp_pct"],
  ["10007:2", "atk_pct"],
  ["10010:2", "def_pct"],
  ["8:1", "crit_rate"],
  ["9:1", "crit_dmg"],
  ["11:1", "energy_regen"],
  ["35:1", "healing_bonus"],
  ["22:1", "glacio_dmg"],
  ["23:1", "fusion_dmg"],
  ["24:1", "electro_dmg"],
  ["25:1", "aero_dmg"],
  ["26:1", "spectro_dmg"],
  ["27:1", "havoc_dmg"],
]);

export const tunerItemId = (rarityStars: number) => 36_000_009 + rarityStars;

function costsFor(
  rows: EchoRows,
  rarityStars: number,
  group: number
): EchoCosts {
  const quality = required(
    rows["phantom/phantomquality"].find((q) => q.Quality === rarityStars),
    `Quality ${rarityStars}`
  );
  const { LevelLimit, SlotUnlockLevel, IdentifyCost, IdentifyCoin } = quality;
  const levels = rows["phantom/phantomlevel"]
    .filter((l) => l.GroupId === group && l.Level !== 0)
    .sort((a, b) => a.Level - b.Level);
  check(
    Number.isInteger(rarityStars) &&
      rarityStars >= 2 &&
      rarityStars <= 5 &&
      LevelLimit === rarityStars * 5 &&
      levels.length === LevelLimit &&
      levels.every(
        (l, i) => l.Level === i + 1 && Number.isSafeInteger(l.Exp) && l.Exp > 0
      ),
    `Invalid EXP group ${group} for quality ${rarityStars}`
  );
  check(
    SlotUnlockLevel.length === (rarityStars === 2 ? 0 : rarityStars) &&
      SlotUnlockLevel.every((l, i) => l === (i + 1) * 5),
    `Invalid slots for quality ${rarityStars}`
  );
  const tuner = required(IdentifyCost[0], `IdentifyCost ${rarityStars}`);
  check(
    IdentifyCost.length === 1 &&
      tuner.Key === tunerItemId(rarityStars) &&
      Number.isInteger(tuner.Value) &&
      tuner.Value > 0 &&
      Number.isInteger(IdentifyCoin) &&
      IdentifyCoin >= 0,
    `Invalid tuning cost for quality ${rarityStars}`
  );
  return {
    rarityStars,
    expPerLevel: levels.map((l) => l.Exp),
    slotUnlockLevels: [...SlotUnlockLevel],
    tunersPerTune: tuner.Value,
    shellCreditsPerTune: IdentifyCoin,
  };
}

function curve(
  rows: EchoRows,
  cost: Echo["cost"],
  rarityStars: number,
  group: number,
  cap: number
): MainStats[] {
  const pairs = rows["phantom/phantommainproperty"].filter(
    (p) => p.RandGroupId === group
  );
  const fixedId = required(
    pairs[0]?.PropGroup[1],
    `fixed stat for group ${group}`
  );
  check(
    pairs.every((p) => p.PropGroup.length === 2 && p.PropGroup[1] === fixedId),
    `Inconsistent fixed stat for group ${group}`
  );
  const roll = (id: number, level: number): StatRoll => {
    const prop = required(
      rows["phantom/phantommainpropitem"].find((p) => p.Id === id),
      `main property ${id}`
    );
    const code = `${prop.PropId}:${prop.AddType}`;
    const key = required(stats.get(code), `PropId:AddType ${code}`);
    const growth = required(
      rows["phantom/phantomgrowth"].find(
        (g) => g.GrowthId === prop.GrowthId && g.Level === level
      ),
      `growth ${prop.GrowthId} level ${level}`
    );
    // Keep exact points. The Echo screen truncates percentages to one decimal.
    const value =
      (prop.StandardProperty * growth.Value) /
      (key.endsWith("_flat") ? 10_000 : 1_000_000);
    check(
      Number.isFinite(value) && value > 0,
      `Invalid stat ${id} at level ${level}`
    );
    return { key, value };
  };
  return Array.from({ length: cap + 1 }, (_, level) => {
    const fixed = roll(fixedId, level);
    const variable = pairs.map((p) =>
      roll(required(p.PropGroup[0], "variable stat"), level)
    );
    check(
      fixed.key === (cost === 1 ? "hp_flat" : "atk_flat") &&
        new Set(variable.map((v) => v.key)).size === variable.length,
      `Invalid main stats for group ${group}`
    );
    return { cost, rarityStars, level, fixed, variable };
  });
}

export function echoTables(
  rows: EchoRows,
  items: readonly Item[],
  costOf: (item: Item) => Echo["cost"]
): EchoTables {
  const groups = new Map<number, number>();
  const curves = new Map<string, number>();
  const costs: EchoCosts[] = [];
  const mainStats: MainStats[] = [];
  for (const item of items) {
    const { QualityId: stars, LevelUpGroupId: group, MainProp } = item;
    const cost = costOf(item);
    const key = `${cost}/${stars}`;
    if (!groups.has(stars)) {
      groups.set(stars, group);
      costs.push(costsFor(rows, stars, group));
    }
    if (!curves.has(key)) {
      curves.set(key, MainProp.RandGroupId);
      mainStats.push(
        ...curve(rows, cost, stars, MainProp.RandGroupId, stars * 5)
      );
    }
    check(
      groups.get(stars) === group && curves.get(key) === MainProp.RandGroupId,
      `Conflicting groups for ItemId ${item.ItemId}`
    );
  }
  return { costs, mainStats, substats: [] };
}
