import { Effect } from "effect";
import { expect, test } from "vitest";
import rows from "../samples/resonators/rows.json";
import { normalizeResonators, ResonatorError } from "./resonators";

const names = new Map([
  ["RoleInfo_1306_Name", "Augusta"],
  ["RoleInfo_1204_Name", "Mortefi"],
  ["RoleInfo_1503_Name", "Verina"],
]);
const { resonators, diagnostics } = Effect.runSync(
  normalizeResonators(rows, names)
);
const augusta = resonators.find((r) => r.id === 1306);

test("preserves growth across ascension and orders both node encodings by column", () => {
  expect(diagnostics).toEqual([]);
  expect(
    augusta?.levels.filter((l) => l.level === 20).map((l) => l.ascension)
  ).toEqual([0, 1]);
  const max = augusta?.levels.find((l) => l.level === 90);
  expect(max).toMatchObject({
    baseHpPoints: 10_300,
    baseAtkPoints: 462.5,
    baseDefPoints: 1112.2202,
    critRatePct: 5,
    critDmgPct: 150,
    energyRegenPct: 100,
  });
  expect(max?.baseDefPoints.toFixed(1)).toBe("1112.2");
  expect(augusta?.minorNodes.map((n) => [n.key, n.value])).toEqual([
    ["crit_rate", 1.2],
    ["crit_rate", 2.8],
    ["atk_pct", 1.8],
    ["atk_pct", 4.2],
    ["atk_pct", 1.8],
    ["atk_pct", 4.2],
    ["crit_rate", 1.2],
    ["crit_rate", 2.8],
  ]);
});
test("Warrior's Blade has three independent records and Liberation scales as heavy", () => {
  const blade = augusta?.hits.filter((h) => h.forte === "skill");
  expect(blade).toHaveLength(3);
  for (const hit of blade ?? []) {
    expect(hit.levels).toHaveLength(10);
    expect(hit.levels[0]).toEqual({ multiplierPct: 110, flatPoints: 0 });
    expect(hit.levels[9]?.multiplierPct).toBe(218.7);
  }
  expect(
    augusta?.hits.filter((h) => h.forte === "liberation").map((h) => h.kind)
  ).toEqual(
    new Array(15).fill({
      kind: "damage",
      element: "electro",
      category: "heavy",
    })
  );
});

// Level-one page totals and per-action record reuse. See samples/resonators/README.md.
const actions: [string, number, number, ...number[]][] = [
  ["Basic 1", 1306, 28.9, 1_306_001_001],
  ["Basic 2", 1306, 67.4, 1_306_002_001, 1_306_002_002],
  ["Basic 3", 1306, 99, 1_306_003_001, 1_306_003_002, 1_306_003_003],
  ["Basic 4", 1306, 97.53, 1_306_004_001, 1_306_004_002, 1_306_004_003],
  ["Steelclash", 1306, 70.02, 1_306_050_001, 1_306_050_001, 1_306_050_001],
  ["Mid-air", 1306, 60, 1_306_200_001, 1_306_200_002],
  ["Counter", 1306, 67.4, 1_306_700_001, 1_306_700_002],
  ["Air counter", 1306, 60, 1_306_730_001, 1_306_730_002],
  ["Backstep", 1306, 27, 1_306_210_101],
  ["Spinslash", 1306, 213.84, 1_306_211_101, 1_306_211_102, 1_306_211_102],
  ["Uppercut", 1306, 180, 1_306_311_101, 1_306_311_102],
  [
    "Counter Steelclash",
    1306,
    70.02,
    1_306_710_001,
    1_306_710_001,
    1_306_710_001,
  ],
  ["Counter Backstep", 1306, 27, 1_306_720_001],
  ["Blade", 1306, 330, 1_306_301_001, 1_306_301_002, 1_306_301_003],
  ["Strike", 1306, 140, 1_306_410_001, 1_306_410_002],
  ["Leap", 1306, 140, 1_306_411_001, 1_306_411_002, 1_306_411_003],
  ["Plunge", 1306, 435.5, 1_306_420_101, 1_306_420_102, 1_306_420_103],
  ["Air counter Strike", 1306, 140, 1_306_740_001, 1_306_740_002],
  [
    "Eternal Oath",
    1306,
    553,
    1_306_640_001,
    1_306_640_001,
    1_306_640_002,
    1_306_640_002,
    1_306_640_002,
    1_306_640_001,
    1_306_640_001,
    1_306_640_004,
  ],
  ["Sunborne 1", 1306, 60, 1_306_610_101],
  ["Sunborne 2", 1306, 60, 1_306_620_101],
  ["Sunborne 3", 1306, 60, 1_306_630_101],
  [
    "Everbright",
    1306,
    600,
    1_306_690_101,
    ...new Array(10).fill(1_306_690_102),
    1_306_690_103,
  ],
  ["Intro", 1306, 100, 1_306_800_001, 1_306_800_001],
  ["Basic 1", 1204, 24.29, 1_204_001_001],
  ["Basic 2", 1204, 41.02, 1_204_002_001, 1_204_002_002],
  ["Basic 3", 1204, 53.97, 1_204_003_001],
  [
    "Basic 4",
    1204,
    106.12,
    1_204_004_001,
    1_204_004_002,
    1_204_004_003,
    1_204_004_004,
    1_204_004_005,
  ],
  ["Aim", 1204, 49.14, 1_204_008_023],
  ["Charged", 1204, 84, 1_204_008_024],
  ["Air 1", 1204, 11.69, 1_204_005_001],
  ["Air 2", 1204, 11.69, 1_204_005_002],
  ["Counter", 1204, 98.07, 1_204_003_002],
  ["Skill", 1204, 105, 1_204_006_010],
  ["Liberation", 1204, 80, 1_204_030_015],
  ["Marcato", 1204, 16, 1_204_020_010],
  ["Intro", 1204, 85, 1_204_010_001],
  ["Fury", 1204, 164, 1_204_006_020],
  ["Basic 1", 1503, 19.04, 1_503_001_002],
  ["Basic 2", 1503, 25.73, 1_503_002_002],
  ["Basic 3", 1503, 25.74, 1_503_003_002, 1_503_003_002],
  ["Basic 4", 1503, 33.86, 1_503_004_002],
  ["Basic 5", 1503, 36.03, 1_503_005_002],
  ["Heavy", 1503, 50, 1_503_608_011],
  ["Air 1", 1503, 28.35, 1_503_011_101],
  ["Air 2", 1503, 26.75, 1_503_012_101],
  ["Air 3", 1503, 38.37, 1_503_013_101, 1_503_013_101, 1_503_013_101],
  ["Air heavy", 1503, 31, 1_503_103_001],
  ["Counter", 1503, 65, 1_503_007_002],
  [
    "Skill",
    1503,
    90,
    1_503_021_002,
    1_503_021_002,
    1_503_021_002,
    1_503_021_003,
  ],
  ["Liberation", 1503, 100, 1_503_031_101],
  ["Coordinated", 1503, 5, 1_503_031_013],
  ["Intro", 1503, 50, 1_503_401_011],
  ["Starflower heavy", 1503, 81.67, 1_503_608_014, 1_503_608_015],
  ["Starflower air 1", 1503, 34.02, 1_503_011_111],
  ["Starflower air 2", 1503, 32.1, 1_503_012_111],
  [
    "Starflower air 3",
    1503,
    46.02,
    1_503_013_111,
    1_503_013_111,
    1_503_013_111,
  ],
];
test.each(actions)("%s for %i totals %f%%", (_label, id, total, ...ids) => {
  const role = resonators.find((r) => r.id === id);
  let sum = 0;
  for (const hitId of ids) {
    const hit = role?.hits.find((h) => h.id === hitId);
    expect(hit?.kind.kind).toBe("damage");
    sum += hit?.levels[0]?.multiplierPct ?? Number.NaN;
  }
  expect(sum).toBeCloseTo(total, 6);
});
test("only coordinated attacks carry the coordinated mark", () => {
  const marked = resonators.flatMap((r) =>
    r.hits.filter((h) => h.coordinated).map((h) => h.id)
  );
  expect(marked.sort()).toEqual([1_204_020_010, 1_503_031_013]);
});
test.each([
  [1_503_031_014, 500, 11.33, 0.01],
  [1_503_031_004, 225, 5.1, 0],
  [1_503_608_003, 625, 14.17, 0],
])("Verina %i heals separately", (id, flatPoints, page, delta) => {
  const hit = resonators
    .find((r) => r.id === 1503)
    ?.hits.find((h) => h.id === id);
  expect(hit?.kind).toEqual({ kind: "healing" });
  expect(hit?.levels[0]?.flatPoints).toBe(flatPoints);
  expect(hit?.levels[0]?.multiplierPct).toBeCloseTo(page + delta, 6);
});
test.each(["Type", "CalculateType", "RelatedProperty", "FormulaType"])(
  "unknown %s fails with a typed error",
  (field) => {
    const source = structuredClone(rows);
    Object.assign(source["damage/damage"][0] ?? {}, { [field]: 99 });
    expect(() => Effect.runSync(normalizeResonators(source, names))).toThrow(
      ResonatorError
    );
  }
);
test("retains wide IDs and reports missing records against their skill", () => {
  const source = structuredClone(rows);
  const skill = source["skill/skill"].find((s) =>
    s.DamageList.includes(1_306_301_001)
  );
  const damage = source["damage/damage"].find((r) => r.Id === 1_306_301_001);
  if (!(skill && damage)) {
    throw new Error("Missing Blade sample");
  }
  damage.Id = 1_208_016_019_601;
  skill.DamageList[0] = damage.Id;
  skill.DamageList.push(120_800_800_101);
  const result = Effect.runSync(normalizeResonators(source, names));
  expect(
    result.resonators
      .find((r) => r.id === 1306)
      ?.hits.some((h) => h.id === damage.Id)
  ).toBe(true);
  expect(result.diagnostics).toEqual([
    {
      resonatorId: 1306,
      skillId: skill.Id,
      damageId: 120_800_800_101,
      reason: "missing",
    },
  ]);
  skill.DamageList.push(Number.MAX_SAFE_INTEGER + 1);
  expect(() => Effect.runSync(normalizeResonators(source, names))).toThrow(
    "unsafe ID"
  );
});

test.each([
  [1, "resourceScaling", true],
  [3, "customFormula", false],
])("FormulaType %i is reported as %s", (FormulaType, reason, emitted) => {
  const source = structuredClone(rows);
  const damage = source["damage/damage"].find((r) => r.Id === 1_306_301_001);
  Object.assign(damage ?? {}, { FormulaType });
  const result = Effect.runSync(normalizeResonators(source, names));
  expect(result.diagnostics).toMatchObject([
    { damageId: 1_306_301_001, reason },
  ]);
  expect(
    result.resonators.some((r) => r.hits.some((h) => h.id === 1_306_301_001))
  ).toBe(emitted);
});

test("keeps both Rovers and excludes trials and finishing attacks", () => {
  const role = rows["role/roleinfo"].find((r) => r.Id === 1306);
  if (!role) {
    throw new Error("Missing role sample");
  }
  const source = {
    ...rows,
    "role/roleinfo": [
      { ...role, Id: 1501 },
      { ...role, Id: 1502 },
      { ...role, IsTrial: true },
      { ...role, RoleType: 3 },
    ],
  };
  const result = Effect.runSync(
    normalizeResonators(source, new Map([[role.Name, "Rover: Spectro"]]))
  );
  expect(result.resonators.map((r) => r.entity.slug)).toEqual([
    "rover-spectro-1501",
    "rover-spectro-1502",
  ]);
});
