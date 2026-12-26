import { Effect } from "effect";
import { expect, test } from "vitest";
import sample from "../samples/equipment/4.0.json";
import { decisions, differs, normalizeEquipmentEffects } from "./equipment";
import { normalizeWeapons } from "./weapons";

const { rows } = sample;
const texts = new Map(Object.entries(sample.texts));
const echoHits = [
  {
    id: 6_000_121,
    hitsByRarity: {
      5: [
        {
          id: 28_003_102,
          scalingStat: "atk" as const,
          kind: {
            kind: "damage" as const,
            element: "electro" as const,
            category: "echo" as const,
          },
          levels: [{ multiplierPct: 405, flatPoints: 0 }],
        },
      ],
    },
  },
];
const catalog = Effect.runSync(
  normalizeEquipmentEffects(echoHits, rows, texts)
);
const configs = rows["weapon/weaponconf"];
// Only the passive vectors are under test. Two levels suffice for the weapon normalizer.
const { weapons } = Effect.runSync(
  normalizeWeapons(
    {
      "weapon/weaponconf": configs,
      "weapon/weaponreson": configs.flatMap(({ ResonId }) =>
        [1, 2, 3, 4, 5].map((Level) => ({
          Id: Level,
          ResonId,
          Level,
          Name: "",
          Effect: [],
        }))
      ),
      "weapon/weaponbreach": configs.map(({ BreachId }) => ({
        Id: BreachId,
        BreachId,
        Level: 0,
        LevelLimit: 2,
        Consume: [],
        GoldConsume: 0,
      })),
      "property/weaponpropertygrowth": [1, 2].flatMap((CurveId) =>
        [1, 2].map((Level) => ({
          Id: CurveId * 10 + Level,
          CurveId,
          Level,
          BreachLevel: 0,
          CurveValue: 10_000,
        }))
      ),
    },
    texts
  )
);

test.each([
  [21_010_046, [12, 20, 7.2], [24, 40, 12]],
  [21_030_084, [10], [20]],
  [21_050_066, [12, 32, 32, 8], [24, 64, 64, 16]],
] as const)(
  "rank 1 and 5 percentages follow English passive slots for %i",
  (id, first, last) => {
    const weapon = weapons.find((w) => w.id === id);
    const effects = catalog.weapons.get(id) ?? [];
    const resolved = (rank: number) =>
      effects.flatMap(({ effect }) => {
        const stat = "amount" in effect ? effect.amount : undefined;
        const amount = "amountPct" in effect ? effect.amountPct : stat;
        if (typeof amount !== "object" || amount.kind !== "passive") {
          return [];
        }
        return [weapon?.passiveValuesByRank[rank - 1]?.[amount.index]];
      });
    expect(resolved(1)).toEqual(first.map((value) => ({ unit: "pct", value })));
    expect(resolved(5)).toEqual(last.map((value) => ({ unit: "pct", value })));
  }
);

test("shield stacks ignore DEF only on Heavy Attacks, amplification is separate", () => {
  expect(catalog.weapons.get(21_010_046)?.[2]).toMatchObject({
    maxStacks: 5,
    activation: {
      kind: "conditional",
      defaultStacks: 0,
      condition: expect.stringContaining("7s"),
    },
    effect: {
      kind: "def_ignore",
      scope: { kind: "category", category: "heavy" },
    },
  });
  expect(catalog.weapons.get(21_050_066)?.[2]?.effect).toMatchObject({
    kind: "deepen",
    scope: { kind: "category", category: "echo" },
  });
  expect(catalog.weapons.get(21_050_024)?.[0]?.effect).toMatchObject({
    kind: "unsupported",
    text: expect.stringContaining("Concerto Energy"),
  });
  expect(catalog.weapons.get(21_030_084)?.[1]?.effect.kind).toBe("unsupported");
});

test("every differing Sonata has a decision and Havoc Eclipse uses its text", () => {
  const differences = rows["phantom/phantomfetter"]
    .filter((r) =>
      differs(texts.get(r.EffectDescription) ?? "", r.EffectDescriptionParam)
    )
    .map((r) => r.Id);
  expect(differences).toEqual([
    2, 4, 6, 8, 10, 12, 18, 213, 265, 305, 321, 405,
  ]);
  expect(Object.keys(decisions).map(Number)).toEqual(differences);
  expect(catalog.sonatas.get(6)?.[1]).toMatchObject({
    maxStacks: 4,
    effect: { stat: "havoc_dmg", amount: { value: 7.5 } },
  });
  expect(catalog.sonatas.get(3)?.[0]?.effect).toMatchObject({
    stat: "electro_dmg",
    amount: { value: 10 },
  });
  expect(catalog.sonatas.get(20)?.map((e) => e.maxStacks)).toEqual([5, 5]);
  expect(catalog.sonatas.get(7)?.[1]?.target).toBe("team");
  expect(catalog.sonatas.get(8)?.[1]?.target).toBe("incoming");
  expect(catalog.sonatas.get(25)?.[1]).toMatchObject({
    maxStacks: 125,
    target: "team",
    effect: { stat: "atk_pct", amount: { value: 0.2 } },
  });
});

test("Hecate and Empyrean Anthem affect coordinated hits, Anthem buffs the active recipient", () => {
  for (const [entry, value] of [
    [catalog.echoes.get(6_000_085)?.[0], 40],
    [catalog.sonatas.get(13)?.[1], 80],
  ] as const) {
    expect(entry).toMatchObject({
      target: "self",
      activation: { kind: "always" },
      effect: {
        kind: "damage_bonus",
        scope: { kind: "coordinated" },
        amountPct: { value },
      },
    });
  }
  expect(catalog.sonatas.get(13)?.[2]).toMatchObject({
    target: "active",
    effect: { stat: "atk_pct", amount: { value: 20 } },
  });
});
test("main-slot bonuses include pinned literal percentages in Fallacy's text", () => {
  expect(catalog.echoes.get(6_000_121)?.map((e) => e.effect)).toMatchObject([
    { stat: "electro_dmg", amount: { value: 12 } },
    { stat: "heavy_dmg", amount: { value: 12 } },
    { kind: "extra_hits", hitId: 28_003_102, count: 1 },
  ]);
  expect(catalog.echoes.get(6_000_060)).toMatchObject([
    { target: "self", effect: { stat: "energy_regen", amount: { value: 10 } } },
    { target: "team", effect: { stat: "atk_pct", amount: { value: 10 } } },
  ]);
});
test("changes to late ranks, rarity bonuses or English text require review", () => {
  const modified = structuredClone(rows);
  const rank = modified["weapon/weaponconf"][0]?.DescParams[0];
  if (rank) {
    rank.ArrayString[4] = "25%";
  }
  expect(() =>
    Effect.runSync(normalizeEquipmentEffects(echoHits, modified, texts))
  ).toThrow("weapon-21010046");
  const changed = structuredClone(rows);
  const skill = changed["phantom/phantomskill"][0]?.LevelDescStrArray[4];
  if (skill) {
    skill.ArrayString[1] = "13%";
  }
  expect(() =>
    Effect.runSync(normalizeEquipmentEffects(echoHits, changed, texts))
  ).toThrow("main_slot-6000121");
  const translated = new Map(texts);
  translated.set(
    rows["phantom/phantomfetter"][0]?.EffectDescription ?? "",
    "Changed"
  );
  expect(() =>
    Effect.runSync(normalizeEquipmentEffects(echoHits, rows, translated))
  ).toThrow("sonata-1:");
});
