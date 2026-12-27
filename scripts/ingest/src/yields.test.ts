import { Effect } from "effect";
import { expect, test } from "vitest";
import type { GameDataBundle } from "../../../packages/shared-types/src/generated/GameDataBundle";
import golden from "../../../tests/golden/bundle/valid.json";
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
        sol3Phase: 8,
        drops: [{ ...sample.drops[0], source: "kuro" }],
      },
    ],
    unsourced: { 40: [1], 90: [3] },
  });
});

test.each([
  { sampleSize: 399 },
  { patch: "0.0" },
  { claim: "double" },
  { source: "data_gathering" },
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
