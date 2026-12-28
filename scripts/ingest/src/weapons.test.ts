import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import sample from "../samples/weapons/4.0.json";
import { normalizeWeapons } from "./weapons";

const texts = new Map(Object.entries(sample.names));
const curveRow = Schema.decodeUnknownSync(
  Schema.Tuple([Schema.Finite, Schema.Finite, Schema.Finite, Schema.Finite])
);
const raw = {
  "weapon/weaponconf": sample.config,
  "weapon/weaponreson": sample.reson,
  "weapon/weaponbreach": sample.breach,
  "property/weaponpropertygrowth": sample.curve
    .map((row) => curveRow(row))
    .flatMap(([level, ascension, atk, stat], i) =>
      [atk, stat].map((CurveValue, j) => ({
        Id: i * 2 + j,
        CurveId: j + 1,
        Level: level,
        BreachLevel: ascension,
        CurveValue,
      }))
    ),
};
const result = Effect.runSync(normalizeWeapons(raw, texts));

// Patch 4.0 table values. The owner confirmed Thunderflare Dominion at 1 and 90 and Lumingloss
// at 90 in game on 2026-12-26. The game shows 12.15% as 12.1%, 36.45% as 36.4% and 387.5 as 387.
// Novaburst confirmed both sides of 20: 85.8 shows as 85, 107.8 as 107 and 11.999% as 11.9%.
test.each([
  {
    id: 21_020_074,
    name: "Lumingloss",
    rarity: 4,
    key: "atk_pct",
    expected: [
      [31, 8.1],
      [80.6341, 14.399_37],
      [101.2987, 14.399_37],
      [387.5, 36.45],
    ] as const,
  },
  {
    id: 21_010_046,
    name: "Thunderflare Dominion",
    rarity: 5,
    key: "crit_rate",
    expected: [
      [54, 2.7],
      [140.4594, 4.799_79],
      [176.4558, 4.799_79],
      [675, 12.15],
    ] as const,
  },
])(
  "$name at 1, both sides of 20, and 90",
  ({ id, name, rarity, key, expected }) => {
    const w = result.weapons.find((x) => x.id === id);
    expect(w).toMatchObject({
      rarityStars: rarity,
      entity: { names: { en: name }, assetKeys: [`weapon/${id}.webp`] },
    });
    expect(w?.levels).toHaveLength(96);
    const levels = w?.levels.filter((l) => [1, 20, 90].includes(l.level));
    expect(levels?.map((l) => [l.level, l.ascension])).toEqual([
      [1, 0],
      [20, 0],
      [20, 1],
      [90, 6],
    ]);
    expect(levels).toEqual(
      expected.map(([atk, stat]) =>
        expect.objectContaining({
          baseAtkPoints: atk,
          secondaryStat: { key, value: expect.closeTo(stat, 12) },
        })
      )
    );
  }
);

test("Thunderflare keeps percent and plain values in description order", () => {
  const ranks = result.weapons.find(
    (w) => w.id === 21_010_046
  )?.passiveValuesByRank;
  expect(ranks?.map((r) => r[0])).toEqual(
    [12, 15, 18, 21, 24].map((value) => ({ unit: "pct", value }))
  );
  expect(ranks?.[0].slice(2, 4)).toEqual([
    { unit: "number", value: 15 },
    { unit: "pct", value: 7.2 },
  ]);
  expect(result.incomplete).toEqual([]);
});

test("reports hidden weapons and incomplete ranks without shifting the remaining parameters", () => {
  const [first, second] = sample.config;
  if (!(first && second)) {
    throw new Error("Missing sample");
  }
  const config = [
    { ...first, IsShow: false },
    {
      ...second,
      Icon: "",
      DescParams: [
        { ArrayString: ["4", "4", "4", "4"] },
        { ArrayString: ["1", "1", "1", "1", "1"] },
      ],
    },
  ];
  const output = Effect.runSync(
    normalizeWeapons({ ...raw, "weapon/weaponconf": config }, texts)
  );
  expect(output.skipped).toEqual([first.ItemId]);
  expect(output.weapons[0]?.entity.assetKeys).toEqual([]);
  expect(output.incomplete).toEqual([
    { id: second.ItemId, rank: 5, parameterIndex: 0, remaining: ["1"] },
  ]);
  expect(output.weapons[0]?.passiveValuesByRank[4]).toEqual([]);
});

test("rejects unknown secondary properties", () => {
  const config = sample.config.map((row) => ({
    ...row,
    SecondPropId: { ...row.SecondPropId, Id: 999 },
  }));
  expect(
    Effect.runSync(
      Effect.flip(
        normalizeWeapons({ ...raw, "weapon/weaponconf": config }, texts)
      )
    )
  ).toMatchObject({
    _tag: "WeaponError",
    message: expect.stringContaining("999"),
  });
});

test("takes the percent unit from the text when the value has no sign", () => {
  const config = sample.config.map((row) => ({
    ...row,
    Desc: "defense",
    DescParams: [
      { ArrayString: ["6", "6", "6", "6", "6"] },
      { ArrayString: ["10", "12.5", "15", "17.5", "20"] },
    ],
  }));
  const { weapons } = Effect.runSync(
    normalizeWeapons(
      { ...raw, "weapon/weaponconf": config },
      new Map([
        ...texts,
        ["defense", "For {0}s, ignores {1}% of the target's DEF."],
      ])
    )
  );
  expect(weapons[0]?.passiveValuesByRank[1]).toEqual([
    { unit: "number", value: 6 },
    { unit: "pct", value: 12.5 },
  ]);
});
