import { Effect } from "effect";
import { expect, test } from "vitest";
import rows from "../samples/combat-constants/rows.json";
import { combatConstants } from "./combat-constants";

const abnormal = "AbnormalDamage/abnormaldamageconfig";
const properties = "property/baseproperty";

test("Electro Drake matches Encore season 43 instance 20013 on curve 0", () => {
  const { enemies } = Effect.runSync(combatConstants(rows)).combatConstants;
  expect(enemies).toEqual([
    {
      id: "310000560",
      level: 70,
      enemyBaseDef: 800,
      resistancesPct: {
        glacio: 20,
        fusion: 20,
        electro: 60,
        aero: 20,
        spectro: 20,
        havoc: 20,
      },
    },
  ]);
  const matches = rows["property/monsterpropertygrowth"].filter((curve) =>
    rows[properties].some(
      (base) =>
        curve.Level === enemies[0]?.level &&
        Math.floor((base.LifeMax * curve.LifeMaxRatio) / 10_000) === 63_330 &&
        Math.floor((base.Atk * curve.AtkRatio) / 10_000) === 2872 &&
        (base.Def * curve.DefRatio) / 10_000 === 1352
    )
  );
  expect(matches.map((r) => r.CurveId)).toEqual([0]);
});

test.each([0, 1600])("preserves base DEF %i", (Def) => {
  const input = {
    ...rows,
    [properties]: rows[properties].map((row) => ({ ...row, Def })),
  };
  expect(
    Effect.runSync(combatConstants(input)).combatConstants.enemies[0]
      ?.enemyBaseDef
  ).toBe(Def);
});

test("shared level constants, percent per stack and sparse Tune Break levels", () => {
  const { combatConstants: result, unsupportedColumns } = Effect.runSync(
    combatConstants(rows)
  );
  expect(unsupportedColumns).toHaveLength(6);
  expect(result.tuneBreakMultipliers).toEqual({
    common: 1,
    elite: 3,
    overlord: 14,
    calamity: 14,
  });
  const [tune, ...statuses] = result.tables;
  expect(tune?.damageByLevel[90]).toBe(716.22);
  expect(tune?.damageByLevel[89]).toBeUndefined();
  expect(tune?.multiplierPctByStacks).toEqual({});
  for (const status of statuses) {
    expect(status.damageByLevel[90]).toBe(3674);
  }
  expect(
    Object.fromEntries(
      statuses.map((t) => [
        t.mechanic,
        t.multiplierPctByStacks[2] ?? t.multiplierPctByStacks,
      ])
    )
  ).toEqual({
    fusion_burst: 152.29,
    glacio_chafe: 44.42,
    spectro_frazzle: 54.39,
    aero_erosion: 112.5,
    electro_flare: 90.65,
    glacio_bite: {},
  });
});

test("a divergent column cannot identify any status", () => {
  const input = {
    ...rows,
    [abnormal]: rows[abnormal].map((row) => ({ ...row, Abnormal1006: 0 })),
  };
  const result = Effect.runSync(combatConstants(input));
  expect(result.unsupportedColumns).toContain("Abnormal1006");
  expect(result.combatConstants.tables.map((t) => t.mechanic)).toEqual([
    "tune_break",
  ]);
});

test("rejects missing enemy properties and duplicate levels", () => {
  expect(() =>
    Effect.runSync(combatConstants({ ...rows, [properties]: [] }))
  ).toThrow("700080366");
  expect(() =>
    Effect.runSync(
      combatConstants({
        ...rows,
        [abnormal]: rows[abnormal].concat(rows[abnormal]),
      })
    )
  ).toThrow("duplicate");
});
