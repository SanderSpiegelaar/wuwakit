import { Effect } from "effect";
import { expect, test } from "vitest";
import roles from "../samples/resonators/rows.json";
import sample from "../samples/upgrade-costs/4.0.json";
import weapons from "../samples/weapons/4.0.json";
import { decodeFreeMaterials, normalizeItems } from "./items";
import type { UpgradeTables } from "./upgrade-costs";
import { normalizeUpgradeCosts } from "./upgrade-costs";

function pairs(rows: number[][] = []) {
  return rows.map(([Key = 0, Value = 0]) => ({ Key, Value }));
}

// Patch 4.0.8 has identical costs across Augusta's five Fortes and four minor columns.
const skills = [
  ...roles["skill/skill"].filter((s) => s.SkillGroupId === 1306),
  ...sample.skills,
];
const raw: UpgradeTables = {
  "role/roleinfo": roles["role/roleinfo"].filter((r) => r.Id === 1306),
  "role_level/rolebreach": sample.ascensions
    .map((rows, i) => ({
      Id: i,
      BreachGroupId: 1306,
      BreachLevel: i,
      MaxLevel: [20, 40, 50, 60, 70, 80, 90].at(i) ?? 0,
      BreachConsume: pairs(rows),
    }))
    .reverse(),
  "role_level/rolelevelconsume": sample.roleExp.flatMap((ExpCount, i) => [
    { Id: i, ConsumeGroupId: 10_001, Level: i + 1, ExpCount: 1 },
    { Id: 100 + i, ConsumeGroupId: 10_002, Level: i + 1, ExpCount },
  ]),
  "skill/skill": skills,
  "skill/skilllevel": skills.flatMap((s) =>
    (s.SkillType === 4
      ? [sample.inherent.at(s.Id - 1_003_904)]
      : sample.forte
    ).map((rows, i) => ({
      Id: i,
      SkillLevelGroupId: s.SkillLevelGroupId,
      SkillId: i + 1,
      Consume: pairs(rows),
    }))
  ),
  "skillTree/skilltree": [
    ...sample.tree,
    ...roles["skillTree/skilltree"]
      .filter((n) => n.NodeGroup === 1306)
      .map((n) => ({
        ...n,
        Consume:
          n.NodeType === 4 ? pairs(sample.minor.at(n.Coordinate - 1)) : [],
      })),
  ].reverse(),
  "weapon/weaponconf": weapons.config.filter((w) => w.LevelId === 4),
  "weapon/weaponbreach": weapons.breach,
  "weapon/weaponlevel": sample.weaponExp.flatMap((Exp, i) => [
    { Id: i, LevelId: 5, Level: i + 1, Exp: 1 },
    { Id: 100 + i, LevelId: 4, Level: i + 1, Exp },
  ]),
  "role/roleexpitem": [{ Id: 43_010_001, BasicExp: 1000 }],
  "weapon/weaponexpitem": [{ Id: 43_020_001, BasicExp: 1000, Cost: 400 }],
  "phantom/phantomexpitem": [{ ItemId: 36_000_001, Exp: 500 }],
  "compose/synthesisformula": [weapons.recipe],
};
const { steps, expItems, synthesis } = Effect.runSync(
  normalizeUpgradeCosts(raw)
);
function totals(costs: typeof steps) {
  const result: Record<number, number> = {};
  for (const step of costs) {
    for (const { itemId, quantity } of step.materials) {
      result[itemId] = (result[itemId] ?? 0) + quantity;
    }
  }
  return result;
}

test("Augusta's six ascensions and Resonance Skill 1 to 10", () => {
  const breaches = steps.filter((s) => s.target.kind === "resonator_ascension");
  expect(breaches).toHaveLength(6);
  expect(totals(breaches)).toMatchObject({ 41400234: 46, 42601300: 60 });
  const skill = steps.filter(
    (s) => s.target.kind === "forte" && s.target.forte === "skill"
  );
  expect(skill).toHaveLength(9);
  expect(totals(skill)).toEqual({
    43020041: 5,
    43020042: 5,
    43020043: 8,
    43020044: 11,
    41100051: 5,
    41100052: 5,
    41100053: 5,
    41100054: 9,
    41400204: 4,
  });
  expect(skill.reduce((sum, s) => sum + s.shellCredits, 0)).toBe(280_000);
});

test("node costs follow the account order and inherent unlocks use skill levels", () => {
  expect(
    steps
      .filter((s) => s.target.kind === "minor_node")
      .map((s) => s.shellCredits)
  ).toEqual([
    50_000, 100_000, 50_000, 100_000, 50_000, 100_000, 50_000, 100_000,
  ]);
  expect(steps.filter((s) => s.target.kind === "inherent_skill")).toMatchObject(
    [
      { target: { skillIndex: 1 }, shellCredits: 20_000 },
      { target: { skillIndex: 0 }, shellCredits: 10_000 },
    ]
  );
});

test("selects each curve and charges at the right side of the level boundary", () => {
  for (const kind of ["resonator_level", "weapon_level"] as const) {
    const levels = steps.filter((s) => s.target.kind === kind);
    expect(levels).toHaveLength(89);
    expect(levels.at(0)).toMatchObject({ target: { toLevel: 2 }, exp: 400 });
    expect(levels.at(-1)).toMatchObject({
      target: { toLevel: 90 },
      exp: kind === "weapon_level" ? 148_400 : 86_900,
    });
  }
  expect(steps.find((s) => s.target.kind === "weapon_ascension")).toMatchObject(
    { target: { toAscension: 1 }, shellCredits: 8000 }
  );
  expect(expItems).toEqual([
    {
      kind: "resonator",
      itemId: 43_010_001,
      expPerItem: 1000,
      shellCreditsPerItem: 350,
    },
    {
      kind: "weapon",
      itemId: 43_020_001,
      expPerItem: 1000,
      shellCreditsPerItem: 400,
    },
    {
      kind: "echo",
      itemId: 36_000_001,
      expPerItem: 500,
      shellCreditsPerItem: 50,
    },
  ]);
});

test("reports the role and broken tree", () => {
  const error = Effect.runSync(
    Effect.flip(normalizeUpgradeCosts({ ...raw, "skillTree/skilltree": [] }))
  );
  expect(error.message).toContain("Role 1306: Expected eight minor nodes");
});

test("accepts a tier upgrade and rejects its reverse forming a cycle", () => {
  expect(synthesis).toEqual([
    {
      inputItemId: 43_020_053,
      outputItemId: 43_020_054,
      inputCountPerOutput: 3,
    },
  ]);
  const reverse = {
    ...weapons.recipe,
    ItemId: 43_020_053,
    ConsumeItems: [{ ItemId: 43_020_054, Count: 3 }],
  };
  const error = Effect.runSync(
    Effect.flip(
      normalizeUpgradeCosts({
        ...raw,
        "compose/synthesisformula": [weapons.recipe, reverse],
      })
    )
  );
  expect(error.message).toContain("Synthesis cycle");
});

test("free reasons are strict and every other item awaits a yield", () => {
  const row = { itemId: 1, reason: "Gather" };
  for (const rows of [
    [row, row],
    [{ ...row, reason: " " }],
    [{ ...row, extra: 1 }],
  ]) {
    expect(Effect.runSync(Effect.flip(decodeFreeMaterials(rows)))._tag).toBe(
      "SchemaError"
    );
  }
  const [item] = weapons.items;
  if (!item) {
    throw new Error("Missing sample item");
  }
  const texts = new Map([
    ["flower", "Luminous Calendula"],
    ["coin", "Shell Credit"],
  ]);
  const result = Effect.runSync(
    normalizeItems(
      new Set([42_601_300, 2]),
      [
        { ...item, Id: 42_601_300, Name: "flower" },
        { ...item, Id: 2, Name: "coin" },
      ],
      texts
    )
  );
  expect(result.items.map((i) => i.acquisition)).toEqual([
    { kind: "free", reason: expect.stringContaining("Luminous Calendula") },
    { kind: "waveplates" },
  ]);
  expect(result.awaitingYield).toEqual([2]);
});

test("rejects EXP prices the solver cannot read", () => {
  for (const Cost of [-1, 0.5, 4_294_967_296]) {
    expect(() =>
      Effect.runSync(
        normalizeUpgradeCosts({
          ...raw,
          "weapon/weaponexpitem": [{ Id: 43_020_001, BasicExp: 1000, Cost }],
        })
      )
    ).toThrow("invalid EXP item");
  }
});
