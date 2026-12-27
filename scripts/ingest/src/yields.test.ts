import { Effect } from "effect";
import { expect, test } from "vitest";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import golden from "../../../tests/golden/bundle/valid.json";
import content from "../content/yields.json";
import patch from "../patch.json";
import { normalizeYields, yieldCoverage } from "./yields";

const rows = {
  "exchangereward/exchangereward": [40, 60, 90].map((cost, index) => ({
    Id: index + 1,
    Cost: [{ Key: 5, Value: cost }],
    RewardId: [{ Key: 1, Value: 10 }],
  })),
  "drop/droppackage": [
    {
      Id: 10,
      DropPreview: [
        { Key: 2, Value: 100 },
        { Key: 3, Value: 0 },
      ],
    },
  ],
};
const sample = {
  activityId: 2,
  rewardLevel: 1,
  sol3Phase: 8,
  patch: patch.patch,
  claim: "ordinary_single",
  sampleSize: 400,
  source: "kuro",
  drops: [{ itemId: 3, expectedQuantityPerRun: 1.5 }],
};

test("neither zero nor positive previews supply a yield", () => {
  expect(Effect.runSync(normalizeYields(rows, []))).toEqual({
    yields: [],
    unsourced: { 40: [1], 60: [2], 90: [3] },
  });
});

test("uses the highest sampled phase and the price of this exchange", () => {
  expect(
    Effect.runSync(normalizeYields(rows, [sample, { ...sample, sol3Phase: 7 }]))
  ).toEqual({
    yields: [
      {
        activityId: 2,
        waveplatesPerRun: 60,
        patch: sample.patch,
        sampleSize: 400,
        sol3Phase: 8,
        drops: [{ ...sample.drops[0], source: "kuro" }],
      },
    ],
    unsourced: { 40: [1], 90: [3] },
  });
});

test("the historical Forgery rates match the pooled claim totals", () => {
  const sums = [1, 2, 3, 4, 5, 6].map((column) =>
    content.forgeryTotals.reduce((sum, row) => sum + Number(row[column]), 0)
  );
  expect(sums).toEqual([550, 2_200_000, 113, 934, 4400, 3522]);
  const { yields } = Effect.runSync(
    normalizeYields({
      "exchangereward/exchangereward": content.samples.map(
        ({ activityId }) => ({
          Id: activityId,
          Cost: [{ Key: 5, Value: 40 }],
          RewardId: [{ Key: 1, Value: activityId }],
        })
      ),
      "drop/droppackage": content.samples.map(({ activityId, drops }) => ({
        Id: activityId,
        DropPreview: drops.map(({ itemId }) => ({ Key: itemId, Value: 0 })),
      })),
    })
  );
  expect(yields).toHaveLength(5);
  for (const activity of yields) {
    expect(activity).toMatchObject({
      patch: "2.1-2.5",
      sampleSize: 550,
      sol3Phase: 7,
      drops: sums.slice(1).map((count) => ({
        source: "data_gathering",
        expectedQuantityPerRun: count / 550,
      })),
    });
  }
});

test.each([
  { sampleSize: 399 },
  { patch: "0.0" },
  { claim: "double" },
  { source: "wiki" },
  { source: "" },
  { sol3Phase: 0 },
  { rewardLevel: 2 },
  { drops: [{ itemId: 4, expectedQuantityPerRun: 1 }] },
])("rejects unqualified evidence %j", (override) => {
  expect(() =>
    Effect.runSync(normalizeYields(rows, [{ ...sample, ...override }]))
  ).toThrow();
});

test("rejects a duplicate phase in any order", () => {
  const lower = { ...sample, sol3Phase: 7 };
  for (const input of [
    [sample, lower, lower],
    [lower, lower, sample],
  ]) {
    expect(() => Effect.runSync(normalizeYields(rows, input))).toThrow(
      "Duplicate yield"
    );
  }
});

test("coverage separates sourced materials from missing EXP and credits", () => {
  const value: unknown = structuredClone(golden);
  const bundle = value as GameDataBundle;
  bundle.upgradeCosts.steps = [
    {
      target: { kind: "resonator_level", resonatorId: 1306, toLevel: 2 },
      materials: [],
      exp: 100,
      shellCredits: 0,
    },
    ...[0, 100].map((shellCredits) => ({
      target: {
        kind: "resonator_ascension" as const,
        resonatorId: 1306,
        toAscension: 1,
      },
      materials: [{ itemId: 7, quantity: 1 }],
      exp: 0,
      shellCredits,
    })),
  ];
  expect(
    yieldCoverage(bundle).upgrades.find((role) => role.name === "Augusta")
      ?.steps
  ).toMatchObject({
    resonator_level: { rankable: 0, total: 1 },
    resonator_ascension: { rankable: 1, total: 2 },
  });
});
