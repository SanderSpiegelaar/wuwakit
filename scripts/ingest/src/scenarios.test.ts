import { Effect } from "effect";
import { expect, test } from "vitest";
import type { Hit } from "../../../packages/shared-types/src/generated/Hit";
import defaults from "../content/defaults.json";
import content from "../content/scenarios/augusta-mortefi-verina.json";
import recordings from "../content/scenarios/augusta-mortefi-verina.recordings.json";
import damage from "../samples/effects/rows.json";
import english from "../samples/effects/texts.json";
import equipment from "../samples/equipment/4.0.json";
import rows from "../samples/resonators/rows.json";
import { normalizeKits } from "./effects";
import { normalizeEquipmentEffects } from "./equipment";
import { normalizeResonators } from "./resonators";
import type { References } from "./scenarios";
import { normalizeScenarios } from "./scenarios";

const echoHit = (
  id: number,
  multiplierPct: number,
  element: "electro" | "havoc" | "spectro"
): Hit => ({
  id,
  scalingStat: element === "spectro" ? "hp" : "atk",
  kind: { kind: "damage", element, category: "echo" },
  levels: [{ multiplierPct, flatPoints: 0 }],
});
// Main slots of the owner's builds, 5-star values.
const echoes = new Map([
  [
    1306,
    {
      id: 6_000_121,
      hitsByRarity: {
        5: [
          echoHit(28_003_101, 55.35, "electro"),
          echoHit(28_003_102, 405, "electro"),
        ],
      },
    },
  ],
  [
    1204,
    {
      id: 6_000_085,
      hitsByRarity: { 5: [echoHit(28_001_601, 45.59, "havoc")] },
    },
  ],
  [
    1503,
    {
      id: 6_000_060,
      hitsByRarity: { 5: [echoHit(280_013_010, 15.85, "spectro")] },
    },
  ],
]);
const names = new Map([
  ["RoleInfo_1306_Name", "Augusta"],
  ["RoleInfo_1204_Name", "Mortefi"],
  ["RoleInfo_1503_Name", "Verina"],
]);
const { resonators } = Effect.runSync(normalizeResonators(rows, names));
const kits = Effect.runSync(
  normalizeKits(resonators, damage, new Map(Object.entries(english)))
);
const gear = Effect.runSync(
  normalizeEquipmentEffects(
    [...echoes.values()],
    equipment.rows,
    new Map(Object.entries(equipment.texts))
  )
);
const refs: References = {
  resonators: kits,
  equipment: [
    ...gear.weapons.values(),
    ...gear.sonatas.values(),
    ...gear.echoes.values(),
  ].flat(),
  echoes: [...echoes.values()],
  enemyIds: ["310000560"],
  sonataIds: [...gear.sonatas.keys()],
};
const run = (input: unknown = content, floors: unknown = defaults) =>
  Effect.runSync(normalizeScenarios(refs, [input], floors));
const { scenarios, resonatorDefaults, timelines } = run();
const [scenario] = scenarios;
const [timeline] = timelines;
if (!(scenario && timeline)) {
  throw new Error("Missing scenario");
}

const all = [...kits.flatMap((r) => r.entity.effects), ...refs.equipment];
const effect = (id: string) => all.find((e) => e.id === id);
const s0 = (id: string) => effect(id)?.source.kind !== "resonance_chain";
const hitRow = (resonatorId: number, id: number) =>
  [
    ...(kits.find((r) => r.id === resonatorId)?.hits ?? []),
    ...(echoes.get(resonatorId)?.hitsByRarity[5] ?? []),
  ].find((h) => h.id === id);

function totals(hits = scenario?.hits ?? []) {
  const sums: Record<string, number> = {};
  const add = (resonatorId: number, row: Hit | undefined, count: number) => {
    if (row?.kind.kind !== "damage") {
      throw new Error("Missing hit");
    }
    const key = `${resonatorId} ${row.kind.category}${row.coordinated ? " coordinated" : ""}`;
    sums[key] =
      (sums[key] ?? 0) + (row.levels[0]?.multiplierPct ?? Number.NaN) * count;
  };
  for (const { resonatorId, hit, count, activeBuffs } of hits) {
    if (
      hit.kind === "main_echo" &&
      hit.echoId !== echoes.get(resonatorId)?.id
    ) {
      throw new Error(`Wrong main Echo ${hit.echoId} for ${resonatorId}`);
    }
    add(
      resonatorId,
      hit.kind === "main_echo"
        ? echoes.get(resonatorId)?.hitsByRarity[5]?.[hit.index]
        : hitRow(resonatorId, hit.hitId),
      count
    );
    for (const { effectId, providerResonatorId, stacks } of activeBuffs) {
      const extra = effect(effectId)?.effect;
      if (extra?.kind === "extra_hits" && s0(effectId)) {
        add(
          providerResonatorId,
          hitRow(providerResonatorId, extra.hitId),
          stacks * extra.count
        );
      }
    }
  }
  return sums;
}

// Hand sums of the Forte level 1 skill page for one loop at S0.
const byHand = {
  "1306 intro": 50 * 2,
  // Backstep, Spinslash, Steelclash, Uppercut, Eternal Oath, Plunge, nine Sunborne, Everbright
  "1306 heavy": 27 + 213.84 + 70.02 + 180 + 553 + 435.5 + 9 * 60 + 600,
  // Blade, Strike, Leap
  "1306 skill": 330 + 140 + 140,
  // Four spins and the summon on Intro
  "1306 echo": 4 * 55.35 + 405,
  "1204 intro": 85,
  // Passionate Variation, two Fury Fugues
  "1204 skill": 105 + 2 * 164,
  "1204 liberation": 80,
  "1204 basic": 24.29 + 41.02 + 53.97 + 106.12,
  "1204 echo": 9 * 45.59,
  // Five Basic triggers with one Marcato, six Heavy triggers with two
  "1204 liberation coordinated": (5 * 1 + 8 * 2) * 16,
  "1503 intro": 50,
  "1503 skill": 90,
  "1503 liberation": 100,
  "1503 heavy": 81.67,
  "1503 basic": 34.02,
  "1503 echo": 15.85,
  // Eight triggers in 12s
  "1503 liberation coordinated": 8 * 5,
};
test("multipliers per category equal the hand calculation", () => {
  const actual = totals();
  expect(Object.keys(actual).sort()).toEqual(Object.keys(byHand).sort());
  for (const [key, value] of Object.entries(byHand)) {
    expect(actual[key], key).toBeCloseTo(value, 6);
  }
});

test("one loop takes 25 seconds of game time", () => {
  // Verina 98 + 65 + 44 + 48 + 21, Mortefi 90 + 46 + 67 + 0 + 187 + 67,
  // Augusta 73 + 34 + 67 + 43 + 45 + 46 + 106 + 48 + 66 + 80 + 0 + 55, then wait for the 25s cooldowns
  expect(scenario.durationSeconds).toBe(25);
});

test("hits are in landing order", () => {
  const frames = timeline.map((t) => t.frame);
  expect(frames).toEqual(frames.toSorted((a, b) => a - b));
});

test("triggers respect their cooldown and window", () => {
  const frames = (effectId: string) =>
    timeline
      .filter(({ hit }) => hit.activeBuffs.some((b) => b.effectId === effectId))
      .map((t) => t.frame);
  for (const [effectId, cooldown, from, until] of [
    ["mortefi-rhapsody", 21, 479, 479 + 600],
    ["mortefi-extension-marcato", 21, 479 + 600, 479 + 1020],
    ["verina-mark", 60, 163, 163 + 720],
  ] as const) {
    const at = frames(effectId);
    expect(at.length).toBeGreaterThan(0);
    for (const [i, frame] of at.entries()) {
      expect(frame).toBeGreaterThan(from);
      expect(frame).toBeLessThan(until);
      expect(frame - (at[i - 1] ?? 0)).toBeGreaterThanOrEqual(cooldown);
    }
  }
});

function buffs(hitId: number) {
  const entry = scenario?.hits.findLast(
    ({ hit }) => hit.kind === "resonator" && hit.hitId === hitId
  );
  return Object.fromEntries(
    entry?.activeBuffs.map((b) => [b.effectId, b.stacks]) ?? []
  );
}
test("buffs follow the timeline", () => {
  expect(buffs(1_306_690_103)).toEqual({
    "augusta-crown": 4,
    "augusta-crown-crit-dmg": 4,
    "augusta-crown-crit-rate": 4,
    "augusta-intro-atk": 1,
    "weapon-21010046-heavy_dmg": 1,
    "weapon-21010046-def_ignore-heavy": 5,
    "sonata-203-atk_pct": 5,
    "sonata-203-crit_dmg": 5,
    "mortefi-outro": 1,
    "mortefi-finale": 1,
    "verina-outro": 1,
    "verina-gift": 1,
    "verina-spectro": 1,
    "sonata-14-atk_pct": 1,
    "main_slot-6000060-atk_pct": 1,
  });
  // Verina's Intro has the 30s buffs of the last loop, not the 20s ones.
  expect(buffs(1_503_401_011)).toEqual({
    "augusta-outro": 1,
    "augusta-intro-atk": 1,
    "mortefi-finale": 1,
    "verina-outro": 1,
    "verina-spectro": 1,
    "sonata-14-atk_pct": 1,
  });
  // A Marcato on Augusta's hit brings Mortefi's own buffs and weapon rank.
  expect(
    scenario.hits.find(
      ({ hit }) => hit.kind === "resonator" && hit.hitId === 1_306_050_001
    )?.activeBuffs
  ).toContainEqual({
    effectId: "weapon-21030084-atk_pct",
    providerResonatorId: 1204,
    providerWeaponRank: 2,
    stacks: 1,
  });
});

test("without Glory's Favor only the Intro shield counts", () => {
  const shields = (hitId: number) =>
    scenario?.hits
      .find(({ hit }) => hit.kind === "resonator" && hit.hitId === hitId)
      ?.activeBuffs.flatMap((b) =>
        b.withoutInherentSkill
          ? [[b.effectId, b.stacks, b.withoutInherentSkill.stacks]]
          : []
      );
  // Warrior's Blade at 931: both shield effects still run.
  expect(shields(1_306_301_001)).toEqual([
    ["weapon-21010046-def_ignore-heavy", 4, 1],
    ["sonata-203-atk_pct", 4, 1],
    ["sonata-203-crit_dmg", 4, 1],
  ]);
  // Uppercut at 1001: 4s after the Intro only the weapon is left.
  expect(shields(1_306_311_101)).toEqual([
    ["weapon-21010046-def_ignore-heavy", 5, 1],
    ["sonata-203-atk_pct", 5, 0],
    ["sonata-203-crit_dmg", 5, 0],
  ]);
  // The first hit has one stack either way.
  expect(shields(1_306_800_001)).toEqual([]);
});

const [first, ...rest] = content.actions;
const withHit = (hit: object) => ({
  ...content,
  actions: [{ ...first, hits: [hit] }, ...rest],
});
test.each([
  ["a hit of another Resonator", withHit({ hitId: 1_306_800_001, at: [1] })],
  ["a healing row", withHit({ hitId: 1_503_031_014, at: [1] })],
  [
    "an Echo hit that the Echo lacks",
    withHit({ echoId: 6_000_060, mainEcho: 2, at: [1] }),
  ],
  ["an unknown Echo", withHit({ echoId: 1, mainEcho: 0, at: [1] })],
  [
    "an unknown trigger",
    withHit({ hitId: 1_503_401_011, at: [1], triggers: { typo: 1 } }),
  ],
  [
    "a trigger that covers two hits",
    withHit({
      hitId: 1_503_401_011,
      at: [1, 2],
      triggers: { "verina-mark": 1 },
    }),
  ],
  [
    "an unknown effect",
    { ...content, windows: [{ ...content.windows[0], effectId: "typo" }] },
  ],
  [
    "an effect of another Resonator",
    {
      ...content,
      windows: [{ ...content.windows[0], providerResonatorId: 1204 }],
    },
  ],
  ["a Resonator outside the team", { ...content, resonatorIds: [1306, 1503] }],
  ["an unknown enemy", { ...content, enemyId: "1" }],
  [
    "no duration",
    {
      ...content,
      waitFrames: 0,
      actions: content.actions.map((a) => ({ ...a, totalFrames: 0 })),
    },
  ],
])("refuses %s", (_label, input) => {
  expect(() => run(input)).toThrow();
});
test("refuses stack frames that do not increase", () => {
  const windows = content.windows.map((w) =>
    w.effectId === "augusta-crown"
      ? {
          ...w,
          stacksFrom: [
            [276, 1],
            [840, 4],
            [733, 2],
          ],
        }
      : w
  );
  expect(() => run({ ...content, windows })).toThrow("stack frames");
  const locked = content.windows.map((w) =>
    w.effectId === "weapon-21010046-def_ignore-heavy" && w.withoutInherentSkill
      ? {
          ...w,
          withoutInherentSkill: {
            ...w.withoutInherentSkill,
            stacksFrom: [
              [733, 1],
              [733, 2],
            ],
          },
        }
      : w
  );
  expect(() => run({ ...content, windows: locked })).toThrow("stack frames");
});

test.each([1_306_210_201, 1_306_311_202, 1_306_420_203, 1_306_690_201])(
  "refuses Augusta's stronger row %i",
  (hitId) => {
    const actions = content.actions.map((a) =>
      a.timing === "StrideofGoldenflareDMG"
        ? { ...a, hits: [{ hitId, at: [1] }] }
        : a
    );
    expect(() => run({ ...content, actions })).toThrow("chain node 3");
  }
);

test("defaults keep values and drop the reasons", () => {
  expect(resonatorDefaults).toEqual([
    {
      resonatorId: 1306,
      scenarioId: scenario.id,
      energyRegenFloorPct: 125,
      critRateFloorPct: 60,
      score: { kind: "own_dps" },
    },
    {
      resonatorId: 1204,
      scenarioId: scenario.id,
      energyRegenFloorPct: 120,
      critRateFloorPct: 45,
      score: { kind: "own_dps" },
    },
    {
      resonatorId: 1503,
      scenarioId: scenario.id,
      energyRegenFloorPct: 200,
      critRateFloorPct: 0,
      score: {
        kind: "stat_weights",
        weights: { healing_bonus: 1, atk_flat: 0.035 },
      },
      requiredSonataId: 7,
    },
  ]);
  const [one, ...others] = defaults.defaults;
  for (const wrong of [{ scenarioId: "typo" }, { resonatorId: 1503 }]) {
    expect(() =>
      run(content, {
        ...defaults,
        defaults: [{ ...one, ...wrong }, ...others],
      })
    ).toThrow("wrong reference");
  }
});

test("the recording list covers every category", () => {
  const listed = recordings.hits.map(
    ({ resonatorId, category, hitId, mainEcho }) => {
      const row =
        hitId === undefined
          ? echoes.get(resonatorId)?.hitsByRarity[5]?.[mainEcho ?? -1]
          : hitRow(resonatorId, hitId);
      expect(row?.kind).toMatchObject({ kind: "damage", category });
      return `${resonatorId} ${category}${row?.coordinated ? " coordinated" : ""}`;
    }
  );
  expect([...new Set(listed)].sort()).toEqual(Object.keys(byHand).sort());
});
