// Adapted 2026-12-26 from Wuthering Tools by Ryan Benson and contributors (GPL-3.0).
// ryanbenson/wuthering-waves-optimizer@3f0ba84fa68385f545011fa40c25f399db400dae
// packages/formulas/src/index.ts: extracted level, class and stack data without lookup fallbacks.
import { Data, Effect } from "effect";
import type { CombatConstants } from "../../../packages/shared-types/src/generated/CombatConstants";
import type { CombatTable } from "../../../packages/shared-types/src/generated/CombatTable";
import type { EnemyClass } from "../../../packages/shared-types/src/generated/EnemyClass";
import type { tables } from "./tables";

type Inputs = {
  [K in
    | "property/baseproperty"
    | "monster_Info/monsterinfo"
    | "AbnormalDamage/abnormaldamageconfig"]: readonly (typeof tables)[K]["Type"][];
};

class CombatDataError extends Data.TaggedError("CombatDataError")<{
  message: string;
}> {}

// Encore ToA season 43, Resonant Tower floor 1, instance 20013: Electro Drake.
// Curve 0 alone matches HP 63330, ATK 2872 and DEF 1352 together at level 70.
// Add a monster/property pair only after matching those stats and all six resistances.
const fixtures = [{ monster: 310_000_560, property: 700_080_366, level: 70 }];

// Named examples: Crownless and Feilian Beringal are 3, Jué and Dreamless are 4.
const classes: Record<number, EnemyClass> = {
  1: "common",
  2: "elite",
  3: "overlord",
  4: "calamity",
};

// No individual ID is identifiable. All six columns agree at every level in 4.0.
// WT getNegativeStatusLevelConstant is shared by the six mechanics below and
// matches all nine published checkpoints (including 70 = 1005 and 90 = 3674).
const columns = [
  "Abnormal1001",
  "Abnormal1002",
  "Abnormal1003",
  "Abnormal1004",
  "Abnormal1005",
  "Abnormal1006",
] as const;
const checkpoints: Record<number, number> = {
  1: 11,
  20: 24,
  40: 85,
  50: 229,
  60: 380,
  70: 1005,
  80: 2005,
  90: 3674,
  100: 4082,
};

// WT get*MotionValueByStacks, starting at one stack. Glacio Bite uses its Forte MV.
const stacks = {
  fusion_burst: [
    8400, 15_229, 22_058, 28_888, 35_717, 42_546, 49_375, 56_204, 63_034,
    69_863, 93_150, 116_438, 139_726,
  ],
  glacio_chafe: [
    2450, 4442, 6434, 8426, 10_417, 12_409, 14_401, 16_393, 18_385, 20_377,
    27_169, 33_961, 40_753,
  ],
  spectro_frazzle: [
    3000, 5439, 7878, 10_317, 12_756, 15_195, 17_634, 20_073, 22_512, 24_951,
    33_268, 41_585, 49_902,
  ],
  aero_erosion: [
    4500, 11_250, 22_500, 33_750, 45_000, 56_250, 67_500, 78_750, 90_000,
    101_250, 112_500, 123_750,
  ],
  electro_flare: [
    5000, 9065, 13_130, 17_195, 21_260, 25_325, 29_390, 33_455, 37_520, 41_585,
    55_447, 69_308, 83_170, 97_032, 110_894, 124_756,
  ],
  glacio_bite: [],
};

export const combatConstants = Effect.fnUntraced(function* (input: Inputs) {
  const result: CombatConstants = {
    tuneBreakMultipliers: { common: 1, elite: 3, overlord: 14, calamity: 14 },
    tables: [
      {
        mechanic: "tune_break",
        damageByLevel: {
          1: 2.215,
          20: 5.932,
          40: 29.357,
          50: 60.934,
          60: 130.868,
          70: 249.715,
          80: 437.085,
          90: 716.22,
        },
        multiplierPctByStacks: {},
      },
    ],
    enemies: [],
  };
  for (const { monster, property, level } of fixtures) {
    const info = input["monster_Info/monsterinfo"].find(
      (r) => r.Id === monster
    );
    const base = input["property/baseproperty"].find((r) => r.Id === property);
    if (!(info && base)) {
      return yield* new CombatDataError({
        message: `Missing monster ${monster} or base property ${property}`,
      });
    }
    const enemyClass = classes[info.RarityId];
    if (!enemyClass) {
      return yield* new CombatDataError({
        message: `Monster ${monster}: unknown RarityId ${info.RarityId}`,
      });
    }
    result.enemies.push({
      class: enemyClass,
      id: String(info.Id),
      level,
      enemyBaseDef: base.Def,
      resistancesPct: {
        glacio: base.DamageResistanceElement1 / 100,
        fusion: base.DamageResistanceElement2 / 100,
        electro: base.DamageResistanceElement3 / 100,
        aero: base.DamageResistanceElement4 / 100,
        spectro: base.DamageResistanceElement5 / 100,
        havoc: base.DamageResistanceElement6 / 100,
      },
    });
  }
  // Without one shared, verified constant, no status table can be emitted.
  const dropped = {
    combatConstants: result,
    unsupportedColumns: columns,
    droppedMechanics: Object.keys(stacks),
  };
  const damageByLevel: CombatTable["damageByLevel"] = {};
  for (const row of input["AbnormalDamage/abnormaldamageconfig"]) {
    const level = row.Level;
    if (
      !Number.isInteger(level) ||
      level < 1 ||
      level > 255 ||
      Object.hasOwn(damageByLevel, level)
    ) {
      return yield* new CombatDataError({
        message: `Invalid or duplicate abnormal damage level ${level}`,
      });
    }
    if (columns.some((column) => row[column] !== row.Abnormal1001)) {
      return dropped;
    }
    damageByLevel[level] = row.Abnormal1001;
  }
  if (
    Object.entries(checkpoints).some(
      ([level, value]) => damageByLevel[Number(level)] !== value
    )
  ) {
    return dropped;
  }
  for (const mechanic of Object.keys(stacks) as (keyof typeof stacks)[]) {
    result.tables.push({
      mechanic,
      damageByLevel,
      multiplierPctByStacks: Object.fromEntries(
        stacks[mechanic].map((raw, i) => [i + 1, raw / 100])
      ),
    });
  }
  return { ...dropped, droppedMechanics: [] as string[] };
});
